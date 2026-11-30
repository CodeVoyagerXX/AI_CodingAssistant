import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export interface CodeVersionRecord {
  id: number;
  user_id: string;
  file_name: string | null;
  content: string;
  version_number: number;
  created_at: string;
}

export async function GET(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const fileName = searchParams.get("fileName")?.trim() || null;
    const rawBeforeVersion = searchParams.get("beforeVersion");

    let query = auth.supabase
      .from("code_versions")
      .select("id, user_id, file_name, content, version_number, created_at")
      .order("version_number", { ascending: false })
      .order("id", { ascending: false });

    if (fileName) {
      query = query.eq("file_name", fileName);
    }

    if (rawBeforeVersion !== null) {
      const beforeVersion = Number(rawBeforeVersion);
      if (!Number.isInteger(beforeVersion) || beforeVersion <= 1) {
        return NextResponse.json({ version: null, versions: [] });
      }
      query = query.lt("version_number", beforeVersion).limit(1);
    } else {
      query = query.limit(20);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to fetch code versions: ${error.message}`);
    }

    const versions = (data ?? []) as CodeVersionRecord[];
    return NextResponse.json({
      version: versions[0] ?? null,
      versions,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to load code versions";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const body = (await request.json()) as {
      fileName?: unknown;
      content?: unknown;
      baseContent?: unknown;
    };

    const fileName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : "snippet.ts";
    const content = typeof body.content === "string" ? body.content : "";
    const baseContent =
      typeof body.baseContent === "string" ? body.baseContent : undefined;

    if (!content) {
      return NextResponse.json(
        { error: "content is required" },
        { status: 400 },
      );
    }

    const { data: latestRow, error: latestError } = await auth.supabase
      .from("code_versions")
      .select("version_number")
      .eq("file_name", fileName)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestError) {
      throw new Error(
        `Failed to check existing versions: ${latestError.message}`,
      );
    }

    let nextVersionNumber =
      ((latestRow as { version_number: number } | null)?.version_number ?? 0) +
      1;

    // Seed v1 with the original code on first save so Undo can revert to it from DB.
    if (
      nextVersionNumber === 1 &&
      baseContent !== undefined &&
      baseContent !== content
    ) {
      const { error: seedError } = await auth.supabase
        .from("code_versions")
        .insert({
          user_id: auth.user.id,
          file_name: fileName,
          content: baseContent,
          version_number: 1,
        });
      if (seedError) {
        throw new Error(
          `Failed to save initial version: ${seedError.message}`,
        );
      }
      nextVersionNumber = 2;
    }

    const { data: inserted, error: insertError } = await auth.supabase
      .from("code_versions")
      .insert({
        user_id: auth.user.id,
        file_name: fileName,
        content,
        version_number: nextVersionNumber,
      })
      .select("id, user_id, file_name, content, version_number, created_at")
      .single();

    if (insertError || !inserted) {
      throw new Error(insertError?.message ?? "Failed to save version");
    }

    return NextResponse.json(
      { version: inserted as CodeVersionRecord },
      { status: 201 },
    );
  } catch (error: unknown) {
    console.error("POST /api/editor/versions error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to save code version";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
