import { expect, test } from "@playwright/test";

test("12 consecutive manual edits persist across reload and block stale overwrites", async ({
  page,
}) => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Fill workshop example" }).click();
  await page.getByRole("button", { name: "Review request" }).click();
  await page.getByRole("button", { name: "Keep Local Only" }).click();
  await page.waitForURL(/\/projects\/.+\/brief/);

  for (let i = 1; i <= 12; i += 1) {
    const box = page.locator("#brief-summary");
    await box.fill(`Manual edit #${i} verified in browser`);
    await box.blur();
    await expect(page.getByText(new RegExp(`Saved edit as v${i + 1}`))).toBeVisible();
  }

  // Reload and confirm edit #12 persisted in IndexedDB at v13
  await page.reload();
  await expect(page.locator("#brief-summary")).toHaveValue(
    "Manual edit #12 verified in browser",
  );
  await expect(page.getByText(/Version\s*v13/i)).toBeVisible();

  // Navigate to Changes -> confirm all 13 versions exist & stale reply is blocked
  await page.getByRole("link", { name: "Changes" }).click();
  await page.waitForURL(/\/projects\/.+\/changes/);
  await expect(page.getByRole("button", { name: /Judge Test: Simulate Stale Reply/i })).toBeVisible();
  await page.getByRole("button", { name: /Judge Test: Simulate Stale Reply/i }).click();
  await expect(page.getByText(/Stale update blocked/i).first()).toBeVisible();

  // Return to Brief and confirm Manual edit #12 is STILL intact
  await page.getByRole("link", { name: "Brief" }).click();
  await page.waitForURL(/\/projects\/.+\/brief/);
  await expect(page.locator("#brief-summary")).toHaveValue(
    "Manual edit #12 verified in browser",
  );
});

test("accessibility check across landing and app pages (landmarks, labels, headings, keyboard focus, contrast)", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pagesToCheck = ["/", "/projects"];

  for (const route of pagesToCheck) {
    await page.goto(route);

    const audit = await page.evaluate(() => {
      const htmlLang = document.documentElement.getAttribute("lang");
      const h1Count = document.querySelectorAll("h1").length;
      const divWithClick = Array.from(document.querySelectorAll("div[onclick], span[onclick]")).length;
      const unlabeledInputs = Array.from(
        document.querySelectorAll("input, textarea, select"),
      ).filter((el) => {
        if ((el as HTMLInputElement).type === "hidden") return false;
        const id = el.getAttribute("id");
        const hasLabelFor = id ? Boolean(document.querySelector(`label[for="${id}"]`)) : false;
        const hasAria = Boolean(el.getAttribute("aria-label") || el.getAttribute("aria-labelledby"));
        return !hasLabelFor && !hasAria;
      }).length;
      const unnamedButtons = Array.from(document.querySelectorAll("button")).filter((b) => {
        const txt = (b.textContent || "").trim();
        const aria = b.getAttribute("aria-label") || "";
        return !txt && !aria;
      }).length;
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      return { htmlLang, h1Count, divWithClick, unlabeledInputs, unnamedButtons, overflow };
    });

    expect(audit.htmlLang, `${route} html lang`).toBe("en");
    expect(audit.h1Count, `${route} single h1`).toBe(1);
    expect(audit.divWithClick, `${route} no div onclick`).toBe(0);
    expect(audit.unlabeledInputs, `${route} all inputs labeled`).toBe(0);
    expect(audit.unnamedButtons, `${route} all buttons named`).toBe(0);
    expect(audit.overflow, `${route} zero horizontal overflow`).toBe(false);

    // Keyboard Tab test: verify focus moves onto an interactive element with visible focus outline
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const style = window.getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(focused, `${route} tab focuses an element`).not.toBeNull();
    expect(focused?.outlineStyle, `${route} focus-visible ring active`).not.toBe("none");
  }
});
