import { expect, test, type Page } from "@playwright/test";

async function openComparison(page: Page) {
  await page.goto("/projects");
  await expect(page.getByText(/No saved projects yet/i)).toBeVisible();
  await page.locator("#proj-title").fill("Observatory open evening");
  await page.locator("#proj-request").fill(
    "Build a visitor form for an astronomy club. Staff approve each place. No payments.",
  );
  await page.getByRole("button", { name: "Review request" }).click();
  await page.getByRole("button", { name: "Keep Local Only" }).click();
  await page.waitForURL(/\/brief$/);
  const briefUrl = page.url();
  await page.getByRole("link", { name: "Changes", exact: true }).first().click();
  await page.waitForURL(/\/changes$/);
  return briefUrl;
}

async function compare(page: Page) {
  // Exercise the real route and storage without spending provider quota.
  await page.route("**/api/review", (route) => route.continue({
    postData: JSON.stringify({ ...route.request().postDataJSON(), engineMode: "local_only" }),
  }), { times: 1 });
  await page.locator("#followup-input").fill("Confirm every visitor immediately on submission.");
  await page.getByRole("button", { name: "Check change" }).click();
  await expect(page.getByRole("button", { name: /Decline \(keep/ }).first()).toBeVisible();
}

for (const action of ["Decline", "Quote separately", "Accept into"]) {
  test(action + " in a stale tab preserves the newer edit", async ({ page, context }) => {
    const briefUrl = await openComparison(page);
    await compare(page);
    const other = await context.newPage();
    await other.goto(briefUrl);
    const summary = other.locator("#brief-summary");
    await summary.fill("New terms saved in tab B");
    await summary.blur();
    await expect(other.getByText(/Saved edit as v2/i)).toBeVisible();
    await page.getByRole("button", { name: new RegExp("^" + action) }).first().click();
    await expect(page.getByText(/Stale update blocked/i).first()).toBeVisible();
    await other.reload();
    await expect(summary).toHaveValue("New terms saved in tab B");
    await expect(other.getByText(/Version\s*v2/i)).toBeVisible();
  });
}

test("same-version activity in two tabs keeps both the quote and decline", async ({ page, context }) => {
  await openComparison(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await compare(page);
  await compare(other);
  await page.getByRole("button", { name: /^Quote separately/ }).first().click();
  await expect(page.getByText(/Saved separate quote/i)).toBeVisible();
  await other.getByRole("button", { name: /^Decline/ }).first().click();
  await expect(other.getByText(/Declined change.*v1 unchanged/i)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Queued separate quote:/).first()).toBeVisible();
  await expect(page.getByText(/Declined change; kept v1 intact/).first()).toBeVisible();
});
