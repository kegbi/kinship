import { expect, it } from "vitest";
import { safeNext } from "./compliance.ts";

it("GOVERNANCE-001 goes on only to a page of the application, never to itself", () => {
  const next = (path: string) => safeNext(`?next=${encodeURIComponent(path)}`);
  expect(next("/app")).toBe("/app");
  expect(next("/app/people?tag=1")).toBe("/app/people?tag=1");
  for (
    const elsewhere of [
      "https://evil.example",
      "//evil.example",
      "/application",
      "/app/compliance",
      "/app/compliance/x",
    ]
  ) expect(next(elsewhere)).toBe("/app");
  expect(safeNext("")).toBe("/app");
});
