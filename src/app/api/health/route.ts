import { NextResponse } from "next/server";
import { checkSidecarHealth } from "@/lib/server/ml-client";

export async function GET() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const defaultModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
  const sidecar = await checkSidecarHealth();

  return NextResponse.json(
    {
      status: "ok",
      gemini: {
        configured: geminiConfigured,
        model: defaultModel,
        baselineModel: "gemini-3.5-flash-lite",
      },
      mlSidecar: {
        online: sidecar.online,
        models: sidecar.models ?? [],
      },
      localFallback: "available",
      timestamp: new Date().toISOString(),
    },
    { status: 200 },
  );
}
