import { expect, test } from "@playwright/test";

test("judge demo compares replies, preserves scope and exports the brief", async ({page}) => {
  await page.goto("/demo");
  await expect(page.getByText("Possible scope change")).toBeVisible();
  await expect(page.locator("details")).toHaveCount(12);
  await expect(page.getByText(/6\/6 conflicts detected/)).toBeVisible();
  await page.getByRole("button", {name:"Staff approval"}).click();
  await expect(page.getByText("No conflict detected")).toBeVisible();
  await page.getByRole("button", {name:"Instant booking"}).click();
  await expect(page.getByText("Possible scope change")).toBeVisible();
  await page.getByRole("button", {name:/Save demo/}).click();
  await page.getByRole("button", {name:/Quote separately/}).first().click();
  await expect(page.getByText("Separate quotes (1)")).toBeVisible();
  await page.getByRole("link", {name:"Brief",exact:true}).first().click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", {name:/Download brief/}).click();
  expect((await download).suggestedFilename()).toMatch(/-v1\.md$/);
});
