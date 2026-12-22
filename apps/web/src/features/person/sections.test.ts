import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { personProfileSectionId } from "../../../../../packages/contracts/schemas/people.ts";
import { PERSON_SECTIONS } from "./sections.ts";

/** The `sections:` list the page catalog declares for `people.profile`. */
function catalogSections(): string[] {
  const catalog = readFileSync(
    resolve("docs/product/page-catalog.yaml"),
    "utf8",
  );
  const page = catalog.slice(catalog.indexOf("- id: people.profile"));
  const list = page.slice(page.indexOf("    sections:\n") + 14);
  const block = list.slice(0, list.search(/\n {4}\S/));
  return [...block.matchAll(/^ {6}- ([a-z-]+)$/gm)].map(([, id]) => id!);
}

it("answers every section id the page catalog promises, in its order", () => {
  expect(PERSON_SECTIONS.map(({ id }) => id)).toEqual(catalogSections());
});

it("turns a section off only by the module of the same name", () => {
  const modules = new Set<string>(personProfileSectionId.options);
  for (const { id, visibilityKey } of PERSON_SECTIONS) {
    if (visibilityKey === null) continue;
    expect(modules.has(visibilityKey)).toBe(true);
    expect(visibilityKey).toBe(id);
  }
});
