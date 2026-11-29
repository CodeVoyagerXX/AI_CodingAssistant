import { answerWithRag } from "@/lib/documents/rag";
import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

interface RagRequestBody {
  projectId?: string | number;
  question?: string;
  matchThreshold?: number;
  matchCount?: number;
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as RagRequestBody;
    const { projectId, question, matchThreshold, matchCount } = body;

    if (
      projectId === undefined ||
      projectId === null ||
      (typeof projectId === "string" && projectId.trim().length === 0)
    ) {
      return NextResponse.json(
        { error: "projectId is required" },
        { status: 400 },
      );
    }

    if (typeof question !== "string" || question.trim().length === 0) {
      return NextResponse.json(
        { error: "question is required" },
        { status: 400 },
      );
    }

    const safeThreshold =
      typeof matchThreshold === "number" &&
      Number.isFinite(matchThreshold) &&
      matchThreshold >= 0 &&
      matchThreshold <= 1
        ? matchThreshold
        : undefined;

    const safeCount =
      typeof matchCount === "number" &&
      Number.isInteger(matchCount) &&
      matchCount >= 1 &&
      matchCount <= 20
        ? matchCount
        : undefined;

    const result = await answerWithRag({
      supabase,
      projectId,
      question,
      matchThreshold: safeThreshold,
      matchCount: safeCount,
    });

    return NextResponse.json({
      answer: result.answer,
      citations: result.citations,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to answer question";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
