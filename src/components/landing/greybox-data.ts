export type RoomId = "confirmed" | "unclear" | "missing";

export interface GreyboxRoom {
  id: RoomId;
  label: "Confirmed" | "Unclear" | "Missing";
  title: string;
  quote: string | null; // Missing rooms strictly have NO quote
  question: string | null;
  appearance: string;
}

export const GREYBOX_ROOMS: GreyboxRoom[] = [
  {
    id: "confirmed",
    label: "Confirmed",
    title: "Workshop site with online registration",
    quote: "Build a site for our workshops with online registration.",
    question: null,
    appearance: "Solid paper room",
  },
  {
    id: "unclear",
    label: "Unclear",
    title: "Launch date is vague",
    quote: "We need it soon.",
    question: "What exact date must the site go live?",
    appearance: "Foggy translucent room",
  },
  {
    id: "missing",
    label: "Missing",
    title: "Seat confirmation rule not stated",
    quote: null,
    question:
      "Should submitting the form reserve a seat immediately or wait for staff approval?",
    appearance: "Empty wireframe room",
  },
];

export interface StoryScene {
  index: number;
  range: [number, number];
  kicker: string;
  title: string;
  body: string;
  exampleNote: string;
}

export const STORY_SCENES: StoryScene[] = [
  {
    index: 0,
    range: [0, 0.16],
    kicker: "Scene 1 · Folded note",
    title: "Every project starts as a short chat or email.",
    body: "Freelancers and small teams often receive requests where pages, dates, or decisions are left out. ScopeTrace starts with that single pasted message.",
    exampleNote: "Example desk: round desk with folded note and paper tools (greybox).",
  },
  {
    index: 1,
    range: [0.16, 0.34],
    kicker: "Scene 2 · Note opens",
    title: "Read the original words before drafting anything.",
    body: "ScopeTrace keeps the client's exact wording visible alongside the review and never presents guesses as facts.",
    exampleNote:
      'Example: "Build a site for our workshops with online registration. We\'ll send the photos. No payments. We need it soon."',
  },
  {
    index: 2,
    range: [0.34, 0.58],
    kicker: "Scene 3 · Paper house pops up",
    title: "Confirmed, Unclear, and Missing rooms.",
    body: "Click any room on the greybox house to inspect its label. Confirmed and Unclear rooms cite the exact source quote. A Missing room shows its question with no quote.",
    exampleNote: "Try clicking the solid, foggy, or empty room.",
  },
  {
    index: 3,
    range: [0.58, 0.78],
    kicker: "Scene 4 · New request adds a floor",
    title: "A two-word edit can add a whole floor.",
    body: "When a later message changes who acts or when it happens, ScopeTrace compares old and new quotes side by side and previews the possible impact while the approved brief stays intact.",
    exampleNote:
      "Example change: \"Can we just change 'Request received' to 'Seat confirmed'?\"",
  },
  {
    index: 4,
    range: [0.78, 0.92],
    kicker: "Scene 5 · Folds into a neat brief",
    title: "Editable brief, checklist, and client questions.",
    body: "Copy only confirmed deliverables into the checklist, keep unresolved items marked 'To be confirmed', and protect older edits with version history that blocks stale replies.",
    exampleNote: "Weights in the readiness score are labeled as examples only.",
  },
  {
    index: 5,
    range: [0.92, 1.0],
    kicker: "Scene 6 · Ready to review",
    title: "Keep agreed scope clear before work begins.",
    body: "Open the 2D app to paste a request, review quotes, copy prioritised questions, and check follow-up changes across five focused pages.",
    exampleNote: "3D loads on this landing page only. App pages stay fast 2D.",
  },
];
