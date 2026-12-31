const faults = {
  INVALID_JSON: [400, "Send valid UTF-8 JSON."],
  INVALID_REQUEST: [400, "Check the review request fields."],
  INVALID_PRIOR: [400, "The selected evidence must match the original message exactly."],
  TOO_LARGE: [413, "Shorten the request to 64 KiB and each message to 6,000 UTF-16 units."],
  UNSUPPORTED_MEDIA_TYPE: [415, "Send application/json."],
  RATE_LIMITED: [429, "Too many reviews. Wait before retrying."],
  PROVIDER_QUOTA: [429, "Provider quota reached. Wait before retrying."],
  INVALID_OUTPUT: [502, "The review could not be verified. Please retry."],
  PROVIDER_FAILED: [502, "The review provider failed. Please retry later."],
  NOT_CONFIGURED: [503, "The review service is not configured."],
  TIMEOUT: [504, "The review timed out. Please retry."],
  INTERNAL: [500, "Could not complete the review."],
} as const;

export class ReviewError extends Error {
  readonly status: number;
  constructor(
    readonly code: keyof typeof faults,
    readonly field?: string,
    readonly retryAfter?: number,
  ) {
    const [status, message] = faults[code];
    super(message);
    this.name = "ReviewError";
    this.status = status;
  }
}
