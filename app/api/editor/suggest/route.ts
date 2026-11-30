import { MAX_EDITOR_LINES } from "@/lib/editor/edits";
import {
  InvalidAIEditsError,
  generateStructuredEdits,
} from "@/lib/editor/structured-edits";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

interface SuggestEditsBody {
  code?: unknown;
  prompt?: unknown;
  language?: unknown;
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const body = (await request.json()) as SuggestEditsBody;
    const code = typeof body.code === "string" ? body.code : "";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const language =
      typeof body.language === "string" ? body.language : undefined;

    if (!code.trim()) {
      return NextResponse.json({ error: "code is required" }, { status: 400 });
    }

    if (!prompt) {
      return NextResponse.json(
        { error: "prompt is required" },
        { status: 400 },
      );
    }

    const lineCount = code.split(/\r?\n/).length;
    if (lineCount > MAX_EDITOR_LINES) {
      return NextResponse.json(
        {
          error: `File exceeds the ${MAX_EDITOR_LINES}-line limit (${lineCount} lines). Please select a smaller portion.`,
        },
        { status: 400 },
      );
    }

    const result = await generateStructuredEdits({ code, prompt, language });
    return NextResponse.json(result);
  } catch (error: unknown) {
    if (error instanceof InvalidAIEditsError) {
      return NextResponse.json(
        { error: error.message, details: error.details },
        { status: 422 },
      );
    }
    console.error("POST /api/editor/suggest error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate code edits";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
