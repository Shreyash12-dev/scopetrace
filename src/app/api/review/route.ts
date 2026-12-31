import { handleReview } from "../../../lib/server/review-handler";

// Cache Components uses the default Node.js runtime.
export async function POST(request: Request): Promise<Response> {
  return handleReview(request);
}
