import { createAndDispatchAlert } from "@/lib/alerts/alerts-service";
import { generateFeedbackSummary } from "@/lib/alerts/feedback-summary";
import { getAuthenticatedSupabase } from "@/lib/supabase/auth-api";
import { NextResponse } from "next/server";

interface ReportRequestBody {
  question?: unknown;
  answer?: unknown;
  reason?: unknown;
  chatId?: unknown;
  messageId?: unknown;
}

export async function POST(request: Request) {
  try {
    const auth = await getAuthenticatedSupabase();
    if (!auth.ok) return auth.response;

    const body = (await request.json()) as ReportRequestBody;
    const question =
      typeof body.question === "string" ? body.question.trim() : "";
    const answer = typeof body.answer === "string" ? body.answer.trim() : "";
    const reason =
      typeof body.reason === "string" ? body.reason.trim() : undefined;
    const chatId =
      typeof body.chatId === "number" &&
      Number.isInteger(body.chatId) &&
      body.chatId > 0
        ? body.chatId
        : undefined;
    const messageId =
      typeof body.messageId === "number" &&
      Number.isInteger(body.messageId) &&
      body.messageId > 0
        ? body.messageId
        : undefined;

    if (!question || !answer) {
      return NextResponse.json(
        { error: "Both question and answer are required to report an issue" },
        { status: 400 },
      );
    }

    const summary = await generateFeedbackSummary({
      question,
      answer,
      reason,
    });

    const origin = new URL(request.url).origin;
    const chatUrl =
      chatId !== undefined ? `${origin}/chat?chatId=${chatId}` : undefined;

    const result = await createAndDispatchAlert({
      supabase: auth.supabase,
      userId: auth.user.id,
      type: "feedback",
      severity: summary.severity,
      summary: {
        ...summary,
        ...(reason ? { reporter_note: reason } : {}),
        ...(chatId !== undefined ? { chatId } : {}),
        ...(messageId !== undefined ? { messageId } : {}),
        ...(chatUrl ? { chatUrl } : {}),
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    console.error("POST /api/alerts/report error:", error);
    const message =
      error instanceof Error ? error.message : "Failed to report answer";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
