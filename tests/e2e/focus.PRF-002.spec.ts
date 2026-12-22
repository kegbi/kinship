import type { Page } from "@playwright/test";
import { createPerson, post, registerVerified } from "./support/api.ts";
import { openPerson } from "./support/profile.ts";
import { signIn } from "./support/sign-in.ts";
import { expect, test } from "./support/test.ts";

/** Where the Tab key stopped, and what keeps one from seeing that it did. */
interface Stop {
  readonly faults: readonly string[];
  readonly name: string;
}

/**
 * What has the focus, unless the page has run out of it: a line around it, or
 * a field's darker edge, that is wide enough to see, cut off by nothing, and
 * neither it nor what it goes around lies under the header or a phone's bar.
 */
function stop(): Stop | null {
  const focused = document.activeElement as HTMLElement | null;
  if (!focused || focused === document.body) return null;
  const name = focused.getAttribute("aria-label") ??
    (focused.textContent?.trim() || focused.getAttribute("name")) ??
    focused.tagName;
  // It is on a part of a date the browser itself draws.
  if (!focused.matches(":focus")) return { faults: [], name };

  const transparent = (colour: string) =>
    /^rgba\(.*, 0\)$|^transparent$/.test(colour);
  /** How far the line reaches past `element`, if there is one. */
  const line = (element: Element, pseudo?: string): number | undefined => {
    const style = getComputedStyle(element, pseudo);
    const width = Number.parseFloat(style.outlineWidth);
    if (
      style.outlineStyle !== "none" && width >= 2 &&
      !transparent(style.outlineColor)
    ) return width + Number.parseFloat(style.outlineOffset);
    return style.boxShadow !== "none" && !pseudo &&
        Number.parseFloat(style.borderTopWidth) >= 1 &&
        !transparent(style.borderTopColor)
      ? 0
      : undefined;
  };
  // What is around a small control may wear its line for it.
  const wearer = [
    focused,
    focused.parentElement!,
    focused.parentElement!.parentElement!,
  ].map((element) => ({
    element,
    reach: line(element) ?? line(element, "::after"),
  })).find(({ reach }) => reach !== undefined);
  if (!wearer) return { faults: ["shows no focus"], name };

  const faults: string[] = [];
  const box = wearer.element.getBoundingClientRect();
  const reach = wearer.reach!;
  for (
    let around = wearer.element.parentElement;
    around && around !== document.body;
    around = around.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(around);
    if (overflowX === "visible" && overflowY === "visible") continue;
    const port = around.getBoundingClientRect();
    const missing = Math.max(
      port.left - box.left,
      box.right - port.right,
      port.top - box.top,
      box.bottom - port.bottom,
    ) + reach;
    if (missing > 0.5) {
      faults.push(`is cut off by ${around.className || around.tagName}`);
    }
  }

  const inset = 3;
  const corners = [
    [box.left + inset, box.top + inset],
    [box.right - inset, box.top + inset],
    [box.left + inset, box.bottom - inset],
    [box.right - inset, box.bottom - inset],
  ] as const;
  for (const [x, y] of corners) {
    if (y < 0 || y > innerHeight || x < 0 || x > innerWidth) {
      faults.push("is out of the window");
      break;
    }
    const top = document.elementFromPoint(x, y);
    const over = top?.closest<HTMLElement>("header, nav, aside, [role=region]");
    if (
      over && !over.contains(focused) &&
      ["fixed", "sticky"].includes(getComputedStyle(over).position)
    ) {
      faults.push(`lies under ${over.className || over.tagName}`);
      break;
    }
  }
  return { faults, name };
}

/** Presses `key` from one end of the page to the other. */
async function walk(page: Page, key: "Shift+Tab" | "Tab"): Promise<string[]> {
  const faults: string[] = [];
  // The page puts right in the next frame where WebKit leaves the focus.
  const waits = page.context().browser()?.browserType().name() === "webkit";
  let stops = 0;
  for (; stops < 250; stops += 1) {
    await page.keyboard.press(key);
    if (waits) await page.evaluate(() => new Promise(requestAnimationFrame));
    const at = await page.evaluate(stop);
    if (!at) break;
    faults.push(
      ...at.faults.map((fault) => `${key}: ${at.name.slice(0, 60)} ${fault}`),
    );
  }
  expect(stops, "controls the keyboard reached").toBeGreaterThan(10);
  return faults;
}

test(
  "[PEOPLE-002] [PRF-002] the keyboard always shows where it is",
  {
    annotation: [{ type: "flow", description: "PEOPLE-002" }, {
      type: "leaf",
      description: "PRF-002",
    }],
  },
  async ({ browserName, page, request }) => {
    test.setTimeout(180_000);
    const email = `focus-${browserName}-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Focus",
      lastName: "Reviewer",
      workspaceName: "Focus circle",
    });
    await signIn(page, email);
    const api = page.request;
    const ada = await createPerson(api, {
      familyName: "Focus",
      givenName: "Ada",
    });
    for (let person = 1; person <= 12; person += 1) {
      await createPerson(api, {
        familyName: String.fromCodePoint(65 + person * 2),
        givenName: "Someone",
      });
    }
    await post(api, `/people/${ada}/dates`, {
      day: 4,
      isAgeBased: false,
      isYearApproximate: false,
      kind: "birthday",
      month: 3,
      precision: "month_day",
    });
    for (let day = 1; day <= 6; day += 1) {
      const requestId = crypto.randomUUID();
      await post(api, "/tasks", {
        personId: ada,
        requestId,
        title: `Task ${day}`,
      });
      await post(api, "/interactions", {
        body: `Note ${day}`,
        isFavorited: false,
        kind: "note",
        personId: ada,
        requestId,
      });
      await post(api, "/journal/posts", {
        body: `Entry ${day}`,
        occurredAt: new Date(Date.now() - day * 86_400_000).toISOString(),
        requestId,
      });
    }

    const pages = [
      "/app",
      "/app/people",
      `/app/people/${ada}`,
      "/app/tasks",
      "/app/journal",
      "/app/settings/preferences",
    ];
    const visit = async (path: string) => {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      // WebKit's Tab passes over links unless they ask for it.
      if (browserName === "webkit") {
        await page.locator("a[href]").evaluateAll((links) => {
          for (const link of links) (link as HTMLElement).tabIndex = 0;
        });
      }
    };
    const check = async (paths: readonly string[], how: string) => {
      for (const path of paths) {
        await test.step(`${path} ${how}`, async () => {
          await visit(path);
          const faults = [
            ...await walk(page, "Tab"),
            ...await walk(page, "Shift+Tab"),
          ];
          expect.soft(faults, `${path} ${how}`).toEqual([]);
        });
      }
    };
    await check(pages, "on a desktop");
    // Safari has no such mode, and WebKit's stand-in for it paints no lines.
    if (browserName !== "webkit") {
      await page.emulateMedia({ forcedColors: "active" });
      await check([pages[2]!, pages[5]!], "in forced colours");
      await page.emulateMedia({ forcedColors: "none" });
    }
    await page.setViewportSize({ height: 844, width: 390 });
    await check(pages, "on a phone");

    // Two ways past what every page repeats: to its content, or to a section.
    await visit("/app/tasks");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" }))
      .toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();
    await expect(page.getByRole("heading", { level: 1 }))
      .toHaveCSS("text-decoration-line", "underline");
    await openPerson(page, ada, "important-dates");
    const dates = page.getByRole("heading", { name: "Dates" });
    await expect(dates).toBeFocused();
    await expect(dates).toHaveCSS("text-decoration-line", "underline");
  },
);
