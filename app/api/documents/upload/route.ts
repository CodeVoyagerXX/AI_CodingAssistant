import { extractDocumentFromBuffer, resolveDocumentType } from "@/lib/documents/extract-text";
import { chunkDocument } from "@/lib/documents/chunk-text";
import { storeDocumentChunks } from "@/lib/documents/store-chunks";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const formData = await request.formData();
    const rawProjectId = formData.get("projectId");
    const fileEntry = formData.get("file");

    const projectId = Number(rawProjectId);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      return NextResponse.json(
        { error: "Valid projectId is required" },
        { status: 400 },
      );
    }

    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: "A PDF or Markdown file is required" },
        { status: 400 },
      );
    }

    if (fileEntry.size === 0) {
      return NextResponse.json(
        { error: "Uploaded file is empty" },
        { status: 400 },
      );
    }

    if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 10 MB limit" },
        { status: 400 },
      );
    }

    // Validate supported file extension/MIME type before indexing.
    try {
      resolveDocumentType(fileEntry.name, fileEntry.type);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Unsupported file format";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    // Confirm the project exists and is accessible to the user under RLS.
    const { data: project, error: projectError } = await auth.supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();

    if (projectError) {
      throw new Error(`Failed to verify project: ${projectError.message}`);
    }
    if (!project) {
      return NextResponse.json(
        { error: "Project not found or access denied" },
        { status: 404 },
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    let extracted;
    try {
      extracted = await extractDocumentFromBuffer({
        buffer,
        documentName: fileEntry.name,
        mimeType: fileEntry.type,
      });
    } catch (parseError: unknown) {
      const msg =
        parseError instanceof Error
          ? parseError.message
          : "Failed to parse uploaded file";
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    const chunks = chunkDocument(extracted);
    if (chunks.length === 0) {
      return NextResponse.json(
        { error: "No extractable text was found in this document" },
        { status: 400 },
      );
    }

    // Replace existing chunks for this filename in this project to avoid duplicates on re-upload.
    const { error: cleanupError } = await auth.supabase
      .from("document_chunks")
      .delete()
      .eq("project_id", projectId)
      .eq("document_name", fileEntry.name);

    if (cleanupError) {
      throw new Error(
        `Failed to replace previous document chunks: ${cleanupError.message}`,
      );
    }

    const { insertedCount } = await storeDocumentChunks({
      supabase: auth.supabase,
      projectId,
      chunks,
    });

    return NextResponse.json(
      {
        documentName: fileEntry.name,
        chunkCount: chunks.length,
        insertedCount,
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error("POST /api/documents/upload error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to upload document";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
