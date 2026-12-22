import { describe, expect, it } from "vitest";
import { mayDo, SCOPE_PRESETS, scopeGroups } from "./api-access.ts";

const [reading, changing] = SCOPE_PRESETS;

describe("what a token may do", () => {
  it("is said by the widest ready-made choice it covers, and what goes beyond", () => {
    expect(mayDo(["people:read", "tasks:create"])).toBe(
      "Read people and create tasks",
    );
    expect(mayDo([...reading!.scopes, "people:write"])).toBe(
      "Read everything and edit people",
    );
    expect(mayDo([...changing!.scopes, "people:delete", "notes:archive"]))
      .toBe(
        "Read and change almost everything, delete people, and notes:archive",
      );
  });

  it("never comes ready-made with what cannot be undone or needs an admin", () => {
    for (const { scopes } of SCOPE_PRESETS) {
      expect(scopes).not.toContain("people:delete");
      expect(scopes).not.toContain("people:merge");
      expect(scopes).not.toContain("vocabularies:write");
    }
  });

  it("offers only what the server does, also what it cannot describe", () => {
    const groups = scopeGroups(["tasks:write", "notes:archive", "tasks:read"]);
    expect(
      groups.map(({ choices, id }) => [id, choices.map(({ scope }) => scope)]),
    ).toEqual([
      ["planning", ["tasks:read", "tasks:write"]],
      ["other", ["notes:archive"]],
    ]);
  });
});
