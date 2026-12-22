/// <reference lib="dom" />
import { expect, test } from "./support/test.ts";
import { origin } from "./support/env.ts";
import { expectAccessible } from "./support/page-checks.ts";

/** Each public page, and the link that leads to it from every other one. */
const pages = [
  ["Main", "What it does", "/features", "public.features"],
  ["Main", "API", "/docs/api", "public.api-reference"],
  ["Main", "Privacy", "/privacy", "legal.privacy"],
  ["More", "Terms", "/terms", "legal.terms"],
  ["More", "Assistant guide", "/docs/mcp", "public.mcp-guide"],
] as const;

test("every public page is one link away, without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: origin,
    ignoreHTTPSErrors: true,
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  const body = page.locator("body");
  const titles = new Set<string>();
  try {
    await page.goto("/");
    await expect(body).toHaveAttribute("data-page-id", "public.home");
    titles.add(await page.title());
    for (const [navigation, name, path, id] of pages) {
      const link = page.getByRole("navigation", { name: navigation })
        .getByRole("link", { name, exact: true });
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${path}/?$`));
      await expect(body).toHaveAttribute("data-page-id", id);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(link).toHaveAttribute("aria-current", "page");
      titles.add(await page.title());
    }
    expect(titles.size).toBe(pages.length + 1);
    await page.getByRole("link", { name: "Kinship", exact: true }).click();
    await expect(body).toHaveAttribute("data-page-id", "public.home");
  } finally {
    await context.close();
  }
});

test("the home page leads to signing in and to a new account", async ({ page }) => {
  for (
    const [name, path, id] of [
      ["Sign in", "/auth/sign-in", "auth.sign-in"],
      ["Create account", "/auth/sign-up", "auth.sign-up"],
    ] as const
  ) {
    await page.goto("/");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator("body")).toHaveAttribute("data-page-id", id);
  }
});

test("the header is reached by keyboard in the order it is read", async ({ page }) => {
  await page.goto("/features");
  for (
    const name of [
      "Skip to main content",
      "Kinship",
      "What it does",
      "API",
      "Privacy",
      "Sign in",
    ]
  ) {
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toHaveAccessibleName(name);
  }

  await page.goto("/features");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main-content$/);
  await expect(page.getByRole("main")).toBeInViewport();
});

test("a phone shows the whole header on one line and never scrolls sideways", async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/features", "/auth/sign-in", "/auth/sign-up"]) {
      await page.goto(path);
      const middles = await page.getByRole("banner").getByRole("link")
        .evaluateAll((links) =>
          links.map((link) => {
            const { bottom, top } = link.getBoundingClientRect();
            return (top + bottom) / 2;
          })
        );
      expect(
        Math.max(...middles) - Math.min(...middles),
        `${path} at ${width}px`,
      ).toBeLessThan(10);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${path} at ${width}px`,
      ).toBeLessThanOrEqual(width);
    }
  }
});

test("public pages pass an accessibility scan, and a wrong address leads back", async ({ page }) => {
  for (const path of ["/", "/features"]) {
    await page.goto(path);
    await expectAccessible(page, { networkIdle: true });
  }

  const response = await page.goto("/a-route-that-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.locator("body")).not.toHaveAttribute("data-page-id", /.+/);
  await expect(page.getByRole("main").getByRole("link")).toHaveAttribute(
    "href",
    "/",
  );
  await expectAccessible(page, { networkIdle: true });
});
