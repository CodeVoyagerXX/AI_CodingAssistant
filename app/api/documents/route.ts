import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export interface IndexedDocumentSummary {
  documentName: string;
  chunkCount: number;
  pageNumbers: number[];
  sections: string[];
  createdAt: string;
}

function parseProjectId(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const projectId = parseProjectId(searchParams.get("projectId"));
    if (!projectId) {
      return NextResponse.json(
        { error: "Valid projectId query parameter is required" },
        { status: 400 },
      );
    }

    const { data, error } = await auth.supabase
      .from("document_chunks")
      .select("document_name, page_number, section_name, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to fetch documents: ${error.message}`);
    }

    const byName = new Map<
      string,
      {
        chunkCount: number;
        pages: Set<number>;
        sections: Set<string>;
        createdAt: string;
      }
    >();

    for (const row of data ?? []) {
      const name = row.document_name as string;
      let entry = byName.get(name);
      if (!entry) {
        entry = {
          chunkCount: 0,
          pages: new Set<number>(),
          sections: new Set<string>(),
          createdAt: row.created_at as string,
        };
        byName.set(name, entry);
      }
      entry.chunkCount += 1;
      if (typeof row.page_number === "number") {
        entry.pages.add(row.page_number);
      }
      if (typeof row.section_name === "string" && row.section_name.trim()) {
        entry.sections.add(row.section_name);
      }
    }

    const documents: IndexedDocumentSummary[] = Array.from(
      byName.entries(),
    ).map(([documentName, info]) => ({
      documentName,
      chunkCount: info.chunkCount,
      pageNumbers: Array.from(info.pages).sort((a, b) => a - b),
      sections: Array.from(info.sections),
      createdAt: info.createdAt,
    }));

    return NextResponse.json({ documents });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to list documents";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const projectId = parseProjectId(searchParams.get("projectId"));
    const documentName = searchParams.get("documentName")?.trim();

    if (!projectId || !documentName) {
      return NextResponse.json(
        { error: "projectId and documentName are required" },
        { status: 400 },
      );
    }

    const { error } = await auth.supabase
      .from("document_chunks")
      .delete()
      .eq("project_id", projectId)
      .eq("document_name", documentName);

    if (error) {
      throw new Error(`Failed to delete document: ${error.message}`);
    }

    return NextResponse.json({ deleted: true });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to delete document";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
