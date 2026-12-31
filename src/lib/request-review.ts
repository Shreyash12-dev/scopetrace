import { ReviewRequestSchema } from "./contracts";
import { runLocalHeuristicReview } from "./nlp/heuristic";

export async function requestReview(options: RequestInit & { body: string }) {
  const request = JSON.parse(options.body);
  if (request.engineMode !== "local_only") return fetch("/api/review", options);
  options.signal?.throwIfAborted();
  const parsed = ReviewRequestSchema.safeParse(request);
  if (!parsed.success) {
    return Response.json({ error: "Check the message length and project history." }, { status: 400 });
  }
  return Response.json(runLocalHeuristicReview(parsed.data));
}
