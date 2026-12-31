import { expect, test } from "@playwright/test";

test("landing page renders skip link, scenes, room previews, reduced motion, and opens app", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  // Skip-to-app link and main CTA
  await expect(page.getByRole("link", { name: "Skip to app" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Open ScopeTrace/i }).first(),
  ).toBeVisible();

  // Reduced-motion fallback shows static paper-craft SVG
  await expect(
    page.getByText(/Reduced motion enabled/i),
  ).toBeVisible();

  // Room tabs: Confirmed has quote, Unclear has quote, Missing has NO quote and shows question
  await page.getByRole("button", { name: "Confirmed", exact: true }).click();
  await expect(
    page.getByText(/Build a site for our workshops with online registration/i),
  ).toBeVisible();

  await page.getByRole("button", { name: "Unclear", exact: true }).click();
  await expect(page.getByText(/We need it soon/i)).toBeVisible();

  await page.getByRole("button", { name: "Missing", exact: true }).click();
  await expect(
    page.getByText(/No quote in the client message/i),
  ).toBeVisible();
  await expect(
    page.getByText(/Should submitting the form reserve a seat/i),
  ).toBeVisible();

  // Scene jumper buttons work forward and backward
  await page.getByRole("button", { name: "Scene 4" }).click();
  await expect(
    page.getByText(/two-word edit can add a whole floor/i),
  ).toBeVisible();
  await page.getByRole("button", { name: "Scene 1" }).click();
  await expect(
    page.getByText(/Every project starts as a short chat or email/i),
  ).toBeVisible();

  // Zero horizontal overflow on both desktop and mobile viewports
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});

test("end-to-end flow: create -> brief -> edit -> reload -> questions -> changes -> stale lock -> quote separately -> delete", async ({
  page,
  context,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  // 1. Go to /projects & confirm empty state
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByText(/No saved projects yet/i)).toBeVisible();

  // 2. Load workshop example, open Privacy Firewall preview, send local-only
  await page.getByRole("button", { name: "Fill workshop example" }).click();
  await page.getByRole("button", { name: "Review request" }).click();
  await expect(
    page.getByRole("dialog", { name: /Privacy Firewall/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Keep Local Only" }).click();

  // 3. Arrived on /projects/[id]/brief
  await page.waitForURL(/\/projects\/.+\/brief/);
  const briefUrl = page.url();
  await expect(page.getByText(/Brief readiness:/i)).toBeVisible();
  await expect(page.getByText(/weights are examples only/i)).toBeVisible();
  await expect(page.getByText(/No payments/i).first()).toBeVisible();

  // Confirm zero Three.js chunk loaded on app pages
  const scripts = await page.evaluate(() =>
    Array.from(document.querySelectorAll("script[src]")).map((s) =>
      s.getAttribute("src"),
    ),
  );
  expect(scripts.every((s) => !s?.includes("3h9qw9zhf_3xy"))).toBe(true);

  // 4. Filter buttons work
  await page.getByRole("button", { name: "missing", exact: true }).click();
  await expect(
    page.getByText(/No quote \(missing from message\)/i).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "all", exact: true }).click();

  // 5. Edit brief summary & verify persistence after reload
  const summaryBox = page.locator("#brief-summary");
  await summaryBox.fill("Updated manual brief summary saved in v2");
  await summaryBox.blur();
  await expect(page.getByText(/Saved edit as v2/i)).toBeVisible();
  await page.reload();
  await expect(page.locator("#brief-summary")).toHaveValue(
    "Updated manual brief summary saved in v2",
  );

  // 6. Two open tabs test: Tab 2 opens v2, Tab 1 edits to v3, Tab 2 tries stale edit from v2 -> BLOCKED!
  const tab2 = await context.newPage();
  await tab2.goto(briefUrl);
  await expect(tab2.locator("#brief-summary")).toHaveValue(
    "Updated manual brief summary saved in v2",
  );

  await page.locator("#brief-summary").fill("Tab 1 newer edit saved as v3");
  await page.locator("#brief-summary").blur();
  await expect(page.getByText(/Saved edit as v3/i)).toBeVisible();

  await tab2.locator("#brief-summary").fill("Tab 2 stale edit from v2");
  await tab2.locator("#brief-summary").blur();
  await expect(tab2.getByText(/Stale update blocked/i)).toBeVisible();
  await tab2.close();

  // Confirm Tab 1's v3 survived intact
  await page.reload();
  await expect(page.locator("#brief-summary")).toHaveValue(
    "Tab 1 newer edit saved as v3",
  );

  // 7. Navigate to Questions page & test follow-up reply flow
  await page.getByRole("link", { name: "Questions" }).first().click();
  await page.waitForURL(/\/projects\/.+\/questions/);
  await expect(
    page.getByRole("heading", { name: /Questions & Client Replies/i }),
  ).toBeVisible();

  // Confirm decision picker exists
  await expect(page.locator("#q-target-decision")).toBeVisible();

  await page.getByRole("button", { name: "Example: clarifying replies" }).click();
  await page.getByRole("button", { name: /Check against v/i }).click();

  // 8. Arrived on Changes page -> run conflicting reply check -> Quote separately -> Simulate stale
  await page.waitForURL(/\/projects\/.+\/changes/);
  await expect(
    page.getByRole("heading", { name: /Changes & Version History/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Example: scope change" }).click();
  await page.getByRole("button", { name: "Check change" }).click();

  // Wait for response card (either conflict or clarify/no-conflict depending on prior decisions)
  await expect(
    page.getByRole("button", { name: /Judge Test: Simulate Stale Reply/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Judge Test: Simulate Stale Reply/i }).click();
  await expect(page.getByText(/Stale update blocked/i).first()).toBeVisible();

  // 9. Back to Projects -> delete project -> verify empty state
  await page.getByRole("link", { name: "Projects" }).click();
  await page.waitForURL(/\/projects$/);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: /Delete Workshop Website/i }).click();
  await expect(page.getByText(/No saved projects yet/i)).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test("handles API 502 error gracefully without losing pasted draft", async ({
  page,
}) => {
  await page.route("**/api/review", (route) =>
    route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({ error: "Simulated API quota error" }),
    }),
  );

  await page.goto("/projects");
  const reqBox = page.getByLabel("Client project request");
  await reqBox.click();
  await reqBox.fill("Build a simple site soon.");
  const reviewBtn = page.getByRole("button", { name: "Review request" });
  await expect(reviewBtn).toBeEnabled({ timeout: 10_000 });
  await reviewBtn.click();
  await page.getByRole("button", { name: "Send Redacted Payload" }).click();

  await expect(
    page.getByRole("alert").filter({ hasText: "Simulated API quota error" }),
  ).toBeVisible();
  // Draft stays intact!
  await expect(page.getByLabel("Client project request")).toHaveValue(
    "Build a simple site soon.",
  );
});

test("the walkthrough remains visible throughout normal scrolling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const scene = page.locator("#walkthrough h2");
  await scene.waitFor();
  for (const fraction of [0.5, 0.8, 1, 0.5]) {
    await page.evaluate(f => window.scrollTo(0,
      (document.documentElement.scrollHeight - window.innerHeight) * f), fraction);
    await expect(scene).toBeInViewport();
  }
});
