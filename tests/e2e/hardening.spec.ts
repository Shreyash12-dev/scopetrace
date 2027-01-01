import { expect, test } from "@playwright/test";

test("health endpoint sets Cache-Control: no-store and /demo has updated benchmark copy", async ({ page, request }) => {
  const health = await request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(health.headers()["cache-control"]).toBe("no-store");

  await page.goto("/demo");
  await expect(page.getByText("Gemini comparison has not been run.")).toHaveCount(0);
  await expect(page.getByText(/Live Gemini comparison results/i)).toBeVisible();
});

test("opening intro dialog dismisses cleanly with Escape", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Welcome to ScopeTrace" });
  if (await dialog.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("projects page offers Retry-After hint and one-click Retry with local rules on 429", async ({ page }) => {
  await page.route("**/api/review", async (route) => {
    await route.fulfill({
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "42" },
      body: JSON.stringify({ error: "Too many review requests right now.", code: "RATE_LIMITED" }),
    });
  });

  await page.goto("/projects", { waitUntil: "networkidle" });
  const titleInput = page.getByLabel("Project name");
  await titleInput.click();
  await titleInput.fill("Hardening Test Project");
  await expect(titleInput).toHaveValue("Hardening Test Project");
  await page.getByLabel("Client project request").fill("Build a workshop site. No payments. Launch soon.");
  await page.getByRole("button", { name: "Review request" }).click();
  await page.getByRole("button", { name: "Send Redacted Payload" }).click();

  const alert = page.getByRole("alert").filter({ hasText: /Too many review requests/i });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("42s");

  // Draft stays intact and one-click local fallback succeeds
  await expect(page.getByLabel("Client project request")).toHaveValue(
    "Build a workshop site. No payments. Launch soon.",
  );
  await page.getByRole("button", { name: "Retry with local rules" }).click();
  await page.waitForURL(/\/projects\/.+\/brief/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hardening Test Project");
});

test("projects search and sort persist in URL across reload", async ({ page }) => {
  await page.goto("/projects");
  for (const [name, text] of [
    ["Zebra Site", "Build a zebra website. No payments."],
    ["Alpha App", "Build an alpha booking form. Launch soon."],
  ]) {
    await page.getByLabel("Project name").fill(name);
    await page.getByLabel("Client project request").fill(text);
    await page.getByRole("button", { name: "Review request" }).click();
    await page.getByRole("button", { name: /Keep Local Only/i }).click();
    await page.waitForURL(/\/projects\/.+\/brief/);
    await page.goto("/projects");
  }

  await page.getByLabel("Search saved projects").fill("Alpha");
  await page.getByLabel("Sort projects").selectOption("name");
  await expect(page).toHaveURL(/q=Alpha/);
  await expect(page).toHaveURL(/sort=name/);

  await page.reload();
  await expect(page.getByLabel("Search saved projects")).toHaveValue("Alpha");
  await expect(page.getByLabel("Sort projects")).toHaveValue("name");
  await expect(page.getByRole("heading", { name: "Alpha App" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Zebra Site" })).toHaveCount(0);
});

test("Check all scans multiple confirmed decisions in local mode", async ({ page }) => {
  await page.goto("/projects");
  await page.getByLabel("Project name").fill("Multi Check Project");
  await page
    .getByLabel("Client project request")
    .fill("Build a workshop registration form. Staff approve each place. No online payments.");
  await page.getByRole("button", { name: "Review request" }).click();
  await page.getByRole("button", { name: /Keep Local Only/i }).click();
  await page.waitForURL(/\/projects\/.+\/brief/);

  await page.getByRole("link", { name: /^Changes$/i }).first().click();
  await page.waitForURL(/\/projects\/.+\/changes/);
  await page.getByLabel("New client message").fill("Confirm the place immediately when the form is submitted.");

  const checkAll = page.getByRole("button", { name: /Check all \(/i });
  await expect(checkAll).toBeVisible();
  await checkAll.click();

  await expect(page.getByText(/Scanned \d+ of \d+ confirmed decisions/i)).toBeVisible();
  await expect(page.getByText(/Possible conflict/i).first()).toBeVisible();
});
