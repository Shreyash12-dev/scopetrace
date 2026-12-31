import scopePairs from "../../../tests/fixtures/scope-pairs.json";
import type { ScopePairCase } from "../contracts";

export interface DemoScenario {
  id: string;
  title: string;
  domain: string;
  tag: string;
  initialRequest: string;
  compatibleFollowUp: string;
  conflictingFollowUp: string;
}

/**
 * Fictional demonstration scenarios drawn strictly from project planning docs
 * and scope-pairs.json. Clearly labeled as fictional demo inputs in the UI —
 * NEVER served as canned API responses.
 */
export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "workshop-classic",
    title: "Workshop Website (Round 1 Classic)",
    domain: "Workshop registration",
    tag: "Flagship",
    initialRequest:
      "Build a workshop site with registration. We'll send the photos. No payments. Launch soon.",
    compatibleFollowUp:
      "Staff will confirm each place. Email us the registration details. Launch on 15 March.",
    conflictingFollowUp:
      "Can we just change 'Request received' to 'Seat confirmed' immediately when the form is submitted?",
  },
  {
    id: "pair-1",
    title: "Workshop Registration (Seat Approval)",
    domain: "Workshop registration",
    tag: "Pair 1A / 1B",
    initialRequest: scopePairs[0].request,
    compatibleFollowUp: scopePairs[0].reply,
    conflictingFollowUp: scopePairs[1].reply,
  },
  {
    id: "pair-2",
    title: "Sales Dashboard (CSV vs Live Sync)",
    domain: "Sales dashboard",
    tag: "Pair 2A / 2B",
    initialRequest: scopePairs[2].request,
    compatibleFollowUp: scopePairs[2].reply,
    conflictingFollowUp: scopePairs[3].reply,
  },
  {
    id: "pair-3",
    title: "Exhibition Poster (PDF vs Editable File)",
    domain: "Design handover",
    tag: "Pair 3A / 3B",
    initialRequest: scopePairs[4].request,
    compatibleFollowUp: scopePairs[4].reply,
    conflictingFollowUp: scopePairs[5].reply,
  },
  {
    id: "pair-4",
    title: "Course Enrolment (In-Person vs Online Fee)",
    domain: "Course enrolment",
    tag: "Pair 4A / 4B",
    initialRequest: scopePairs[6].request,
    compatibleFollowUp: scopePairs[6].reply,
    conflictingFollowUp: scopePairs[7].reply,
  },
  {
    id: "pair-5",
    title: "Volunteer Portal (RBAC & Privacy)",
    domain: "Volunteer portal",
    tag: "Pair 5A / 5B",
    initialRequest: scopePairs[8].request,
    compatibleFollowUp: scopePairs[8].reply,
    conflictingFollowUp: scopePairs[9].reply,
  },
  {
    id: "pair-6",
    title: "Appointment Reminders (SMS Window)",
    domain: "Appointment reminders",
    tag: "Pair 6A / 6B",
    initialRequest: scopePairs[10].request,
    compatibleFollowUp: scopePairs[10].reply,
    conflictingFollowUp: scopePairs[11].reply,
  },
  {
    id: "pii-test",
    title: "Client Email with Sensitive PII (Firewall Demo)",
    domain: "Marketing site",
    tag: "Privacy Test",
    initialRequest:
      "Hey! Build a modern, simple booking website ASAP. Reach me at priya.sharma@example.com or +91 98765 43210. Budget around ₹45,000. Do not include online payments. Reference: https://example.org/brief.",
    compatibleFollowUp:
      "Let's keep payments offline and confirm the launch date by Friday.",
    conflictingFollowUp:
      "Actually add online payment checkout with Stripe right inside the booking form.",
  },
];

export const SCOPE_PAIR_CASES: ScopePairCase[] = scopePairs as ScopePairCase[];
