import { expect, test, type Page } from "@playwright/test";

const SCREENS = "test-results/screens";

async function noHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

async function focusRing(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element || element === document.body) return null;
    const style = getComputedStyle(element);
    return { outlineStyle: style.outlineStyle, outlineWidth: Number.parseFloat(style.outlineWidth), tag: element.tagName };
  });
}

for (const width of [768, 1024]) {
  test.describe(`${width}px wide`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, path] of [
      ["home", "/"],
      ["social-media", "/examples/social-media-depression"],
      ["guardian-abstract-only", "/examples/hothouse-earth-guardian"],
    ] as const) {
      test(`${name} has no horizontal scroll`, async ({ page }) => {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        expect(await noHorizontalScroll(page)).toBe(true);
        await page.screenshot({ path: `${SCREENS}/width-${width}-${name}.png`, fullPage: true });
      });
    }
  });
}

test.describe("print", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("print emulation shows every claim and hides the controls, and renders a PDF", async ({ page }) => {
    await page.goto("/examples/social-media-depression");
    await page.waitForLoadState("networkidle");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator('[data-testid="claim-card"]:visible')).toHaveCount(6);
    await expect(page.getByRole("button", { name: "All claims" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Next claim" })).toBeHidden();
    await expect(page.getByTestId("example-note")).toBeVisible();
    await page.screenshot({ path: `${SCREENS}/print-emulation.png`, fullPage: true });
    await page.pdf({ path: `${SCREENS}/results-print.pdf`, format: "A4", printBackground: true });
  });
});

test.describe("error pages", () => {
  test("an unknown page returns a styled 404", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("That page is not in the archive.");
    await expect(page.getByRole("link", { name: "Check an article" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open an example" })).toHaveAttribute("href", "/examples/social-media-depression");
    await page.screenshot({ path: `${SCREENS}/not-found-desktop.png`, fullPage: true });
  });

  test("an unknown example slug is the same styled 404", async ({ page }) => {
    const response = await page.goto("/examples/no-such-example");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("That page is not in the archive.");
  });
});

test.describe("abstract-only example", () => {
  test("says only the abstract was used and still shows the claims", async ({ page }) => {
    await page.goto("/examples/hothouse-earth-guardian");
    await expect(page.getByText("Only the abstract was available")).toBeVisible();
    await expect(page.getByTestId("masthead-quote")).toContainText("Original headline");
    expect(await page.getByTestId("claim-card").count()).toBe(4);
    await page.screenshot({ path: `${SCREENS}/example-guardian-desktop.png`, fullPage: true });
  });
});

test.describe("keyboard only", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("home: skip link, tab order, tabs, study field and visible focus", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    expect((await focusRing(page))?.outlineWidth).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();

    const visited: string[] = [];
    for (let step = 0; step < 9; step += 1) {
      await page.keyboard.press("Tab");
      const ring = await focusRing(page);
      expect(ring, `focus ring on step ${step}`).not.toBeNull();
      expect(ring?.outlineStyle).not.toBe("none");
      visited.push(
        await page.evaluate(() => {
          const element = document.activeElement as HTMLElement;
          return element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 40) ?? element.tagName;
        }),
      );
    }
    expect(visited.join(" | ")).toContain("Article link");

    await page.getByRole("tab", { name: "Article link" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Paste article text" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "Paste article text" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Article link" })).toHaveAttribute("aria-selected", "true");

    await page.getByText("I know which study it is").focus();
    await page.keyboard.press("Enter");
    const studyField = page.getByLabel("A DOI, an arXiv, PubMed or PMC link, or the pasted abstract");
    await expect(studyField).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(studyField).toBeFocused();
    await page.keyboard.type("10.1073/pnas.1810141115");
    await expect(studyField).toHaveValue("10.1073/pnas.1810141115");
  });

  test("results: deck arrow keys, buttons and the all-claims toggle by keyboard", async ({ page }) => {
    await page.goto("/examples/social-media-depression");
    await page.waitForLoadState("networkidle");
    const deck = page.getByTestId("claim-deck");
    await expect(deck).toHaveAttribute("data-mode", "deck");
    await page.getByRole("button", { name: "Next claim" }).focus();
    expect((await focusRing(page))?.outlineWidth).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("button", { name: "Claim 2 of 6" })).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("button", { name: "Claim 2 of 6" })).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Claim 3 of 6" })).toHaveAttribute("aria-current", "true");
    await page.getByRole("button", { name: "All claims" }).focus();
    await page.keyboard.press("Enter");
    await expect(deck).toHaveAttribute("data-mode", "list");
    await expect(deck.locator('[data-testid="claim-card"]:visible')).toHaveCount(6);
  });
});
