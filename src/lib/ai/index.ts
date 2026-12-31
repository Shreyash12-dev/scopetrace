import { buildInitialPrompt } from "./initial";
import { buildFollowupPrompt } from "./followup";

// Replace this structural union with the shared ReviewRequest type when it lands.
// Keeping it derived from the builders preserves A1 and avoids a missing import.
type ReviewRequest =
  | Parameters<typeof buildInitialPrompt>[0]
  | Parameters<typeof buildFollowupPrompt>[0];

export function buildReviewPrompt(
  request: ReviewRequest,
): { systemInstruction: string; contents: string } {
  return request.mode === "initial"
    ? buildInitialPrompt(request)
    : buildFollowupPrompt(request);
}
