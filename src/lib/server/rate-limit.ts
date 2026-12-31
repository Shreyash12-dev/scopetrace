import { ReviewError } from "./review-error";

// No trusted per-user identity at this boundary. One bounded sliding window per instance.
export function createReviewLimiter(limit = 10, windowMs = 60_000) {
  const calls: number[] = [];
  return (now = Date.now()) => {
    while (calls.length && calls[0] + windowMs <= now) calls.shift();
    if (calls.length >= limit) {
      throw new ReviewError("RATE_LIMITED", undefined, Math.ceil((calls[0] + windowMs - now) / 1000));
    }
    calls.push(now);
  };
}
