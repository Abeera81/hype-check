import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const example = JSON.parse(readFileSync("fixtures/demo/coffee.json", "utf8"));
const SCREENS = "test-results/screens";

type Step = { event: unknown; delay?: number; pause?: boolean };

async function mockStream(page: Page, steps: Step[]) {
  await page.addInitScript((scripted: Step[]) => {
    const original = window.fetch.bind(window);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    (window as unknown as { __release: () => void }).__release = release;
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
      if (!url.includes("/api/analyze")) return original(input, init);
      const recorded = ((window as unknown as { __bodies?: string[] }).__bodies ??= []);
      recorded.push(String(init?.body ?? ""));
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        async start(controller) {
          for (const step of scripted) {
            if (step.pause) await gate;
            if (step.delay) await new Promise((resolve) => setTimeout(resolve, step.delay));
            controller.enqueue(encoder.encode(`${JSON.stringify(step.event)}\n`));
          }
          controller.close();
        },
      });
      return Promise.resolve(
        new Response(body, { status: 200, headers: { "Content-Type": "application/x-ndjson" } }),
      );
    };
  }, steps);
}

const stage = (name: string, status: string, ms?: number) => ({ type: "stage", stage: name, status, ms });

const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 900 },
];

for (const viewport of viewports) {
  test.describe(`${viewport.name} viewport`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("home renders the input form and example link", async ({ page }) => {
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await expect(
        page.getByRole("heading", { level: 1, name: "See where the headline outruns the science." }),
      ).toBeVisible();
      await expect(page.getByText("One headline. One study. Every claim checked.")).toBeVisible();
      await expect(page.getByRole("img", { name: "Evidence, not verdicts" })).toBeVisible();
      await expect(page.getByTestId("home-preview")).toBeVisible();
      await expect(page.getByTestId("home-preview")).toContainText("Example result card");
      await expect(page.getByTestId("home-preview")).not.toContainText("synthetic");
      await expect(page.getByTestId("home-preview")).not.toContainText("real result card");
      const tabs = page.getByRole("link", { name: /^0[0-9] · / });
      await expect(tabs.first()).toContainText("Social media and depression in pre-teens");
      await expect(tabs.last()).toContainText("Coffee and tea and living longer · synthetic");
      await expect(tabs.first()).not.toContainText("synthetic");
      await expect(page.getByTestId("home-preview").getByTestId("claim-card")).toBeVisible();
      await expect(page.getByText("Paste a science news article.", { exact: false })).toBeVisible();
      await expect(page.getByRole("tab", { name: "Article link" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: "Paste article text" })).toBeVisible();
      await expect(page.getByText("I know which study it is")).toBeVisible();
      await expect(page.getByRole("button", { name: "Analyze" })).toBeDisabled();
      await expect(page.getByRole("link", { name: /Coffee and tea/ })).toHaveAttribute("href", /\/examples\/coffee/);
      await expect(page.getByText("Uses Google's free Gemini API; only paste public content.")).toBeVisible();

      await page.getByLabel("Link to the news article").fill("https://example.com/story");
      await expect(page.getByRole("button", { name: "Analyze" })).toBeEnabled();

      await page.getByRole("tab", { name: "Article link" }).focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("tab", { name: "Paste article text" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("textbox", { name: "Article text" })).toBeVisible();

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${SCREENS}/home-${viewport.name}.png`, fullPage: true });
    });

    test("progress view follows the stream and then shows results", async ({ page }) => {
      await mockStream(page, [
        { event: stage("ingestArticle", "start") },
        { event: stage("ingestArticle", "done", 800), delay: 50 },
        { event: stage("resolvePaper", "start") },
        { event: stage("resolvePaper", "done", 2100), delay: 50 },
        { event: stage("profileStudy", "start") },
        { event: stage("extractClaims", "start") },
        { event: stage("extractClaims", "done", 1900), delay: 50 },
        { event: stage("profileStudy", "error", 400), delay: 50 },
        { event: stage("pairEvidence", "start") },
        { event: stage("pairEvidence", "done", 1000), delay: 50, pause: true },
        { event: { type: "result", data: example.result }, delay: 50 },
      ]);
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Link to the news article").fill("https://example.com/story");
      await page.getByRole("button", { name: "Analyze" }).click();

      const row = (name: string) => page.locator(`[data-stage="${name}"]`);
      await expect(page.getByText("Checking:")).toBeVisible();
      await expect(page.getByText("Checking:").locator("..")).toContainText("https://example.com/story");
      await expect(row("ingestArticle")).toHaveAttribute("data-status", "done");
      await expect(row("ingestArticle")).toContainText("0.8 s");
      await expect(row("resolvePaper")).toHaveAttribute("data-status", "done");
      await expect(row("extractClaims")).toHaveAttribute("data-status", "done");
      await expect(row("profileStudy")).toHaveAttribute("data-status", "error");
      await expect(row("pairEvidence")).toHaveAttribute("data-status", "running");
      await expect(row("calibrate")).toHaveAttribute("data-status", "pending");
      await expect(page.getByRole("list", { name: "Progress" })).toHaveAttribute("aria-live", "polite");
      await page.screenshot({ path: `${SCREENS}/progress-${viewport.name}.png`, fullPage: true });

      await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
      await expect(page.getByTestId("summary-line")).toBeVisible();
      await expect(page.getByTestId("claim-card").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy summary" })).toBeVisible();
    });

    test("a possible paywall only warns and still shows every result", async ({ page }) => {
      const warned = {
        ...example.result,
        article: { ...example.result.article, charsRead: 812, partialSignals: ["paywall_text"] },
      };
      await mockStream(page, [{ event: { type: "result", data: warned }, delay: 20 }]);
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Link to the news article").fill("https://example.com/story");
      await page.getByRole("button", { name: "Analyze" }).click();
      await expect(page.getByTestId("partial-read-notice")).toContainText(
        "We may have read only part of this article (812 characters read).",
      );
      await expect(page.getByTestId("claim-card").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Copy summary" })).toBeVisible();
    });

    test("wrong study: pick another candidate by title or enter a DOI, and the analysis re-runs", async ({ page }) => {
      const STEFFEN = "10.1073/pnas.1810141115";
      const RAIN = "10.1073/pnas.1807377115";
      const withCandidates = {
        ...example.result,
        candidates: [
          { kind: "doi", value: STEFFEN, source: "link", title: "Trajectories of the Earth System in the Anthropocene" },
          { kind: "doi", value: RAIN, source: "link", title: "Increased rainfall weakens the forest soil methane sink" },
        ],
        chosenCandidate: { kind: "doi", value: STEFFEN, source: "link", title: null },
      };
      await mockStream(page, [{ event: { type: "result", data: withCandidates }, delay: 10 }]);
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Link to the news article").fill("https://example.com/story");
      await page.getByRole("button", { name: "Analyze" }).click();
      const picker = page.getByTestId("study-picker");
      await expect(picker).toBeVisible();
      const option = picker.getByRole("option", { name: /Increased rainfall weakens the forest soil methane sink/ });
      await expect(option).toHaveCount(1);
      await expect(picker.getByRole("option", { name: /Trajectories of the Earth System/ })).toHaveCount(0);
      await page.screenshot({ path: `${SCREENS}/wrong-study-${viewport.name}.png`, fullPage: false });

      await picker.getByRole("combobox").selectOption({ label: await option.innerText() });
      await expect(page.getByTestId("claim-card").first()).toBeVisible();
      await picker.getByLabel("Use a different study: a DOI or a link").fill("not a doi, just words");
      await picker.getByRole("button", { name: "Use this study" }).click();
      await expect(picker.getByRole("alert")).toHaveText("Enter a DOI or a link to the study.");
      await picker.getByLabel("Use a different study: a DOI or a link").fill("https://doi.org/10.1000/other");
      await picker.getByRole("button", { name: "Use this study" }).click();
      await expect(page.getByTestId("claim-card").first()).toBeVisible();

      const bodies = await page.evaluate(() => (window as unknown as { __bodies: string[] }).__bodies.map((body) => JSON.parse(body)));
      expect(bodies).toHaveLength(3);
      expect(bodies[1]).toMatchObject({ articleUrl: "https://example.com/story", paperId: RAIN, stream: true });
      expect(bodies[2]).toMatchObject({ articleUrl: "https://example.com/story", paperId: "https://doi.org/10.1000/other" });
    });

    test("fetch_blocked switches to the paste tab with a friendly message", async ({ page }) => {
      await mockStream(page, [
        { event: stage("ingestArticle", "start") },
        { event: stage("ingestArticle", "error", 100), delay: 20 },
        {
          event: {
            type: "error",
            code: "fetch_blocked",
            message: "We could not read that page: the site refused the request or took too long to answer. Open the article in your browser, select the article text, copy it and paste it into the box below. A pasted article has no study link, so also fill in the study field with the paper's DOI or link.",
          },
          delay: 20,
        },
      ]);
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Link to the news article").fill("https://blocked.example.com/story");
      await page.getByRole("button", { name: "Analyze" }).click();
      await expect(page.getByTestId("notice")).toContainText("We could not read that page");
      await expect(page.getByTestId("notice")).toContainText("study field");
      await expect(page.getByText("A DOI, an arXiv, PubMed or PMC link, or the pasted abstract")).toBeVisible();
      await expect(page.getByRole("tab", { name: "Paste article text" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("textbox", { name: "Article text" })).toBeVisible();
    });

    test("quota_exhausted shows the message and the example link", async ({ page }) => {
      await mockStream(page, [
        {
          event: {
            type: "error",
            code: "quota_exhausted",
            message: "The AI quota is used up for now. Try again later, or open one of the demo examples, which work without it.",
          },
        },
      ]);
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Link to the news article").fill("https://example.com/story");
      await page.getByRole("button", { name: "Analyze" }).click();
      await expect(page.getByTestId("notice")).toContainText("quota is used up");
      await expect(page.getByTestId("notice").getByRole("link", { name: /open an example/i })).toHaveAttribute(
        "href",
        "/examples/social-media-depression",
      );
    });

    test("examples page renders every section from the fixture with no API call", async ({ page }) => {
      const apiCalls: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/")) apiCalls.push(request.url());
      });
      await page.goto("/examples/coffee");

      await expect(page.getByTestId("synthetic-banner")).toHaveText(
        "Sample article written for testing. The study is real (BMC Medicine, open access); the news article is not.",
      );
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Coffee and tea together slash your risk");
      await expect(page.getByRole("link", { name: /Consumption of coffee and tea/ })).toHaveAttribute(
        "href",
        "https://doi.org/10.1186/s12916-022-02636-2",
      );
      await expect(page.getByText("Source: Europe PMC")).toBeVisible();
      await expect(page.getByTestId("summary-line")).toContainText("claims checked");
      await expect(page.getByRole("heading", { name: "The headline, calibrated" })).toBeVisible();
      await expect(page.getByTestId("calibrated-headline")).toBeVisible();
      await expect(page.getByRole("heading", { name: "About the study" })).toBeVisible();
      await expect(page.locator("dd", { hasText: "Observational study" }).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: "Claim by claim" })).toBeVisible();
      expect(await page.getByTestId("claim-card").count()).toBeGreaterThanOrEqual(3);
      await expect(page.getByTestId("claim-card").first()).toHaveAttribute("data-label", "exaggerates");
      await expect(page.getByTestId("claim-card").first().getByText("The article said")).toBeVisible();
      if (viewport.name === "mobile") {
        await expect(page.getByTestId("claim-card").first().getByText("The paper found")).toBeHidden();
        await page.getByTestId("claim-card").first().getByRole("button", { name: "Paper" }).click();
      }
      await expect(page.getByTestId("claim-card").first().getByText("The paper found")).toBeVisible();
      await expect(page.getByTestId("claim-card").first().locator("mark:visible").first()).toBeVisible();
      await expect(page.getByTestId("claim-card").first().getByTestId("hype-gap-meter")).toBeVisible();
      await expect(page.getByTestId("claim-card").first().getByRole("img")).toHaveAttribute(
        "aria-label",
        /Article says .*Paper supports .*gap of/,
      );
      await expect(page.getByTestId("advice-section")).toContainText("The study doesn't make this recommendation.");
      await expect(page.getByTestId("unpaired-section")).toContainText("We couldn't find where the paper reports this");
      await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
      await expect(page.getByText("Built for SLAY HACKS 2026")).toBeVisible();
      await expect(page.getByTestId("masthead-quote")).toContainText("Drinking coffee and tea every day protects you");
      await expect(page.getByTestId("counter-row")).toContainText("Overstates");
      await expect(page.getByText("0.583 against 0.363")).toBeVisible();
      await expect(page.getByRole("link", { name: "See the full results" })).toHaveAttribute(
        "href",
        /eval\/RESULTS\.md/,
      );

      const flag = page.locator('[data-flag~="causal_from_observational"]').first();
      await expect(flag).toContainText("Causal wording, caution dropped");
      await flag.getByText("Show the evidence").click();
      await expect(flag.locator("q").first()).toBeVisible();

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(apiCalls).toEqual([]);
      await page.screenshot({ path: `${SCREENS}/results-${viewport.name}.png`, fullPage: true });
    });

    test("claim deck navigates by buttons, picker and arrow keys, and offers an all-claims list", async ({ page }) => {
      await page.goto("/examples/coffee");
      await page.waitForLoadState("networkidle");
      const deck = page.getByTestId("claim-deck");
      await expect(deck).toHaveAttribute("data-mode", "deck");
      const visibleCards = () => deck.locator('.claim-slot:not([hidden]) [data-testid="claim-card"]');
      await expect(visibleCards()).toHaveCount(1);
      await expect(visibleCards().first()).toContainText("Claim 01 / 04");

      await deck.getByRole("button", { name: "Next claim" }).click();
      await expect(visibleCards().first()).toContainText("Claim 02 / 04");
      await expect(deck.getByRole("button", { name: "Claim 2 of 4" })).toHaveAttribute("aria-current", "true");

      await deck.getByRole("button", { name: "Claim 4 of 4" }).click();
      await expect(visibleCards().first()).toContainText("Claim 04 / 04");
      await expect(deck.getByRole("button", { name: "Next claim" })).toBeDisabled();

      await deck.getByRole("button", { name: "Previous claim" }).focus();
      await page.keyboard.press("ArrowLeft");
      await expect(visibleCards().first()).toContainText("Claim 03 / 04");
      await page.keyboard.press("ArrowRight");
      await expect(visibleCards().first()).toContainText("Claim 04 / 04");
      await page.screenshot({ path: `${SCREENS}/deck-${viewport.name}.png`, fullPage: false });

      await deck.getByRole("button", { name: "All claims" }).click();
      await expect(deck).toHaveAttribute("data-mode", "list");
      await expect(deck.locator('[data-testid="claim-card"]:visible')).toHaveCount(4);
      await expect(deck.getByRole("button", { name: "Next claim" })).toHaveCount(0);
      await deck.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SCREENS}/list-${viewport.name}.png`, fullPage: false });
    });

    test("the real Hothouse Earth example renders with no banner and no API call", async ({ page }) => {
      const apiCalls: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/")) apiCalls.push(request.url());
      });
      await page.goto("/examples/hothouse-earth");
      await expect(page.getByTestId("synthetic-banner")).toHaveCount(0);
      await expect(page.getByTestId("example-note")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Hothouse Earth could soon be unavoidable");
      await expect(page.getByRole("link", { name: /Trajectories of the Earth System/ })).toHaveAttribute(
        "href",
        "https://doi.org/10.1073/pnas.1810141115",
      );
      await expect(page.getByText("Source: Europe PMC")).toBeVisible();
      await expect(page.getByText("Field: Environmental Science, 2018")).toBeVisible();
      await expect(page.getByTestId("study-metadata")).toContainText("Simulation or model");
      await expect(page.getByTestId("masthead-quote")).toContainText("Hothouse Earth could soon be unavoidable");
      await expect(page.getByTestId("masthead-quote")).toContainText("Original headline");
      expect(await page.getByTestId("claim-card").count()).toBe(8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      expect(apiCalls).toEqual([]);
      await page.screenshot({ path: `${SCREENS}/example-hothouse-${viewport.name}.png`, fullPage: true });
    });

    test("the pasted-text Social media example shows the note, the triples quote, the size flag and one weak match last", async ({ page }) => {
      const apiCalls: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/")) apiCalls.push(request.url());
      });
      await page.goto("/examples/social-media-depression");
      await expect(page.getByTestId("synthetic-banner")).toHaveCount(0);
      await expect(page.getByTestId("example-note")).toContainText("pasted");
      await expect(page.getByTestId("masthead-quote")).toContainText("triples depression symptoms");
      await expect(page.getByTestId("study-metadata")).toContainText("11,876");
      expect(await page.getByTestId("claim-card").count()).toBe(6);
      expect(await page.getByTestId("weak-match-note").count()).toBe(1);
      await expect(page.getByTestId("claim-card").first()).toContainText("triples depression symptoms");
      await expect(page.getByTestId("claim-card").nth(4)).toContainText("no evidence that depression led to more social media use");
      await expect(page.getByTestId("claim-card").nth(5)).toContainText("Weak match");
      await expect(page.locator('[data-flag~="size_not_found"]')).toHaveCount(1);
      await expect(page.locator('[data-flag~="size_not_found"]')).toContainText("The article says 'triples'");
      await expect(page.getByTestId("weak-match-note").first()).toContainText("Weak match");
      expect(apiCalls).toEqual([]);
      await page.screenshot({ path: `${SCREENS}/example-social-media-${viewport.name}.png`, fullPage: true });
    });

    test("reduced motion starts in the all-claims list", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/examples/coffee");
      await expect(page.getByTestId("claim-deck")).toHaveAttribute("data-mode", "list");
      await expect(page.getByTestId("claim-deck").locator('[data-testid="claim-card"]:visible')).toHaveCount(4);
    });
  });
}

test.describe("narrow screens", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the article and paper toggle shows one column at a time", async ({ page }) => {
    await page.goto("/examples/coffee");
    await page.waitForLoadState("networkidle");
    const card = page.getByTestId("claim-card").first();
    const article = card.getByRole("region", { name: "The article said" });
    const paper = card.getByRole("region", { name: "The paper found" });
    await expect(article).toBeVisible();
    await expect(paper).toBeHidden();
    await card.getByRole("button", { name: "Paper" }).click();
    await expect(paper).toBeVisible();
    await expect(article).toBeHidden();
    await expect(card.getByRole("button", { name: "Paper" })).toHaveAttribute("aria-pressed", "true");
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SCREENS}/toggle-mobile.png`, fullPage: false });
  });
});

test.describe("wide screens", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("both columns are visible side by side and the toggle is hidden", async ({ page }) => {
    await page.goto("/examples/coffee");
    const card = page.getByTestId("claim-card").first();
    await expect(card.getByRole("region", { name: "The article said" })).toBeVisible();
    await expect(card.getByRole("region", { name: "The paper found" })).toBeVisible();
    await expect(card.getByRole("group", { name: "Choose which side to read" })).toBeHidden();
  });
});

test("responses carry the security headers and hide the framework", async ({ request }) => {
  for (const url of ["/", "/examples/coffee"]) {
    const response = await request.get(url);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["x-powered-by"]).toBeUndefined();
  }
  const api = await request.post("/api/analyze", { data: { articleUrl: "javascript:alert(1)" } });
  expect(api.status()).toBe(400);
  expect(api.headers()["x-content-type-options"]).toBe("nosniff");
  expect(api.headers()["cache-control"]).toBe("no-store");
});

test("unknown example slugs return 404", async ({ page }) => {
  const response = await page.goto("/examples/does-not-exist");
  expect(response?.status()).toBe(404);
});
