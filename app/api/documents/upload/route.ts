import { resolveDocumentType } from "@/lib/documents/extract-text";
import { indexDocument } from "@/lib/documents/store-chunks";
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
    const result = await indexDocument({
      supabase: auth.supabase,
      projectId,
      buffer,
      documentName: fileEntry.name,
      mimeType: fileEntry.type,
    });

    if (result.chunkCount === 0) {
      return NextResponse.json(
        { error: "No extractable text was found in this document" },
        { status: 400 },
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    console.error("POST /api/documents/upload error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to upload document";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
