import { describe, expect, it } from "vitest";
import {
  DANGER_ZONE,
  groupAccess,
  groups,
  requires,
} from "./settings-destinations.ts";

describe("who may open which settings", () => {
  it("leaves members their own pages, and the end of a workspace to owners", () => {
    const pages = groups.flatMap(({ destinations }) => destinations);
    const open = (access: string) =>
      [...pages, DANGER_ZONE].filter((page) => page.access === access)
        .map(({ id }) => id);
    expect(open("member")).toEqual([
      "settings.profile",
      "settings.preferences",
      "settings.security",
    ]);
    expect(open("owner")).toEqual([DANGER_ZONE.id]);
  });

  it("marks what a role may not see, and a group only when all of it is", () => {
    expect(requires("member")).toEqual({});
    expect(requires("admin")).toEqual({
      "data-requires-workspace-admin": "true",
    });
    expect(requires("owner")).toEqual({
      "data-requires-workspace-owner": "true",
    });
    expect(groups.map((group) => [group.id, groupAccess(group)])).toEqual([
      ["you", "member"],
      ["workspace", "admin"],
      ["data", "admin"],
      ["developers", "admin"],
    ]);
  });
});
