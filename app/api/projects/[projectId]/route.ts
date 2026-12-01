import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

function parseProjectId(rawId: string): number | null {
  const parsed = Number(rawId);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { projectId: rawId } = await params;
    const projectId = parseProjectId(rawId);
    if (!projectId) {
      return NextResponse.json({ error: "Invalid projectId" }, { status: 400 });
    }

    const body = (await request.json().catch(() => ({}))) as { name?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!name) {
      return NextResponse.json(
        { error: "Project name is required" },
        { status: 400 },
      );
    }
    if (name.length > 100) {
      return NextResponse.json(
        { error: "Project name must be 100 characters or fewer" },
        { status: 400 },
      );
    }

    const { data, error } = await auth.supabase
      .from("projects")
      .update({ name })
      .eq("id", projectId)
      .select("id, user_id, name, created_at")
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to update project: ${error.message}`);
    }
    if (!data) {
      return NextResponse.json(
        { error: "Project not found or access denied" },
        { status: 404 },
      );
    }

    return NextResponse.json({ project: data });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to update project";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { projectId: rawId } = await params;
    const projectId = parseProjectId(rawId);
    if (!projectId) {
      return NextResponse.json({ error: "Invalid projectId" }, { status: 400 });
    }

    // Explicitly verify ownership before deleting associated chunks & project.
    const { data: existing, error: fetchError } = await auth.supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();

    if (fetchError) {
      throw new Error(`Failed to inspect project: ${fetchError.message}`);
    }
    if (!existing) {
      return NextResponse.json(
        { error: "Project not found or access denied" },
        { status: 404 },
      );
    }

    const { error: chunkDeleteError } = await auth.supabase
      .from("document_chunks")
      .delete()
      .eq("project_id", projectId);

    if (chunkDeleteError) {
      throw new Error(
        `Failed to delete project documents: ${chunkDeleteError.message}`,
      );
    }

    const { error: deleteError } = await auth.supabase
      .from("projects")
      .delete()
      .eq("id", projectId);

    if (deleteError) {
      throw new Error(`Failed to delete project: ${deleteError.message}`);
    }

    return NextResponse.json({ deleted: true, projectId });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to delete project";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
