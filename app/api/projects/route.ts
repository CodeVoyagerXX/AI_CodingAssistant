import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

export interface ProjectRecord {
  id: number;
  user_id: string;
  name: string;
  created_at: string;
}

export async function GET() {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const { data, error } = await auth.supabase
      .from("projects")
      .select("id, user_id, name, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list projects: ${error.message}`);
    }

    return NextResponse.json({ projects: (data ?? []) as ProjectRecord[] });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to list projects";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const body = (await request.json()) as { name?: unknown };
    const name = typeof body.name === "string" ? body.name.trim() : "";

    if (!name) {
      return NextResponse.json(
        { error: "Project name is required" },
        { status: 400 },
      );
    }

    const { data, error } = await auth.supabase
      .from("projects")
      .insert({
        user_id: auth.user.id,
        name,
      })
      .select("id, user_id, name, created_at")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to create project");
    }

    return NextResponse.json(
      { project: data as ProjectRecord },
      { status: 201 },
    );
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to create project";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
