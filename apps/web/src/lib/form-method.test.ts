import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const root = "apps/web/src";

/** The opening tag at `start`, past any `>` inside braces. */
function openingTag(source: string, start: number): string {
  let depth = 0;
  for (let end = start; end < source.length; end += 1) {
    if (source[end] === "{") depth += 1;
    else if (source[end] === "}") depth -= 1;
    else if (source[end] === ">" && depth === 0) {
      return source.slice(start, end);
    }
  }
  return source.slice(start);
}

// REL-041: a form sent before its script is ready is sent by the browser. As a
// GET that puts a password, or what was written about someone, into the
// address, the history and every log; as a POST it goes nowhere.
it("no form can put what was typed into the address", () => {
  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(astro|tsx)$/.test(path) && !path.includes(".test"));
  const forms = files.flatMap((path) => {
    const source = readFileSync(join(root, path), "utf8");
    return [...source.matchAll(/<form\b/g)].map(({ index }) => ({
      path,
      posts: /\smethod="post"/.test(openingTag(source, index)),
    }));
  });
  expect(forms.length).toBeGreaterThan(10);
  expect(forms.filter(({ posts }) => !posts)).toEqual([]);
});
