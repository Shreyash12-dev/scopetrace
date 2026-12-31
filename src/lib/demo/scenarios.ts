/**
 * Sample workshop request and follow-up replies from the Round 1 ScopeTrace deck.
 * Always labeled clearly as "Example" in the UI — never returned as canned API output.
 */
export const ROUND1_EXAMPLE = {
  title: "Workshop Website (Example)",
  domain: "Workshop registration",
  initialRequest:
    "Build a site for our workshops with online registration. We'll send the photos. No payments. We need it soon.",
  replies: [
    "Staff will confirm each place. Email us the registration details.",
    "Show 'Request received' as soon as the student submits the form.",
    "Launch on 15 March.",
  ],
  changeRequest:
    "Can we just change 'Request received' to 'Seat confirmed'?",
} as const;
