import { ReviewError } from "./review-error";

const maxBytes = 64 * 1024;

export async function readReviewBody(request: Request): Promise<unknown> {
  const media = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (media !== "application/json") throw new ReviewError("UNSUPPORTED_MEDIA_TYPE");
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new ReviewError("INVALID_REQUEST");
    if (Number(declared) > maxBytes) throw new ReviewError("TOO_LARGE");
  }
  if (!request.body) throw new ReviewError("INVALID_JSON");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new ReviewError("TOO_LARGE");
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof ReviewError) throw error;
    throw new ReviewError("INVALID_JSON");
  } finally {
    reader.releaseLock();
  }
}
