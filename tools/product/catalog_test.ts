/** The product catalogs and the module manifest name only what exists. */
import { parse } from "@std/yaml";
import { assertEquals } from "../../packages/backend/testing/assert.ts";

interface Entry {
  readonly id: string;
  readonly flowIds?: readonly string[];
  readonly pageIds?: readonly string[];
  readonly readModel?: string;
}

async function read(path: string): Promise<Record<string, readonly Entry[]>> {
  const text = await Deno.readTextFile(
    new URL(`../../${path}`, import.meta.url),
  );
  return parse(text) as Record<string, readonly Entry[]>;
}

const [{ pages = [], sharedSurfaces = [] }, { flows = [] }, boundaries] =
  await Promise.all([
    read("docs/product/page-catalog.yaml"),
    read("docs/product/user-flows.yaml"),
    read("docs/architecture/module-boundaries.yaml"),
  ]);

function repeated(entries: readonly Entry[]): string[] {
  const ids = entries.map((entry) => entry.id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
}

function unknown(
  entries: readonly Entry[],
  named: (entry: Entry) => readonly string[],
  known: readonly Entry[],
): string[] {
  const ids = new Set(known.map((entry) => entry.id));
  return entries.flatMap((entry) =>
    named(entry).filter((id) => !ids.has(id)).map((id) => `${entry.id}: ${id}`)
  );
}

Deno.test("pages, shared surfaces and flows name only entries that exist", () => {
  assertEquals(repeated([...pages, ...sharedSurfaces]), []);
  assertEquals(repeated(flows), []);
  const flowIds = (entry: Entry) => entry.flowIds ?? [];
  assertEquals(unknown([...pages, ...sharedSurfaces], flowIds, flows), []);
  assertEquals(unknown(flows, (flow) => flow.pageIds ?? [], pages), []);
  assertEquals(
    unknown(
      sharedSurfaces,
      (surface) => [surface.readModel ?? "(none)"],
      boundaries.readModels ?? [],
    ),
    [],
  );
});
