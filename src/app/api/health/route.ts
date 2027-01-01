import { NextResponse } from "next/server";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  return NextResponse.json(
    {
      status: "ok",
      gemini: {
        configured: geminiConfigured,
        model,
      },
      localFallback: "available",
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
