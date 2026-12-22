import { describe, expect, it } from "vitest";
import type { ManagedMember } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { memberActions, type Role } from "./members.ts";

const member = (
  id: string,
  role: Role,
  status: ManagedMember["status"] = "active",
): ManagedMember => ({
  email: `${id}@example.test`,
  id,
  name: id,
  role,
  status,
});
const owner = member("owner", "owner");
const second = member("second owner", "owner");
const admin = member("admin", "admin");
const plain = member("member", "member");
const away = member("away", "member", "suspended");
const nothing = { restore: false, roles: [], suspend: false };

/** What `you` may do to `whom` among `all`. */
const may = (
  you: ManagedMember,
  whom: ManagedMember,
  all = [owner, admin, plain, away],
) => memberActions(whom, you, all);

describe("what one member may do to another", () => {
  it("lets an owner do everything to the others", () => {
    expect(may(owner, plain)).toEqual({
      restore: false,
      roles: ["owner", "admin"],
      suspend: true,
    });
    expect(may(owner, second, [owner, second])).toMatchObject({
      roles: ["admin", "member"],
      suspend: true,
    });
    expect(may(owner, away)).toEqual({
      restore: true,
      roles: [],
      suspend: false,
    });
  });

  it("keeps owners out of an admin's hands", () => {
    expect(may(admin, plain).roles).toEqual(["admin"]);
    expect(may(admin, second, [owner, second, admin])).toEqual(nothing);
    expect(may(admin, away).restore).toBe(true);
  });

  it("never takes a workspace's last active owner", () => {
    expect(may(owner, owner)).toEqual(nothing);
    const suspended = member("second owner", "owner", "suspended");
    expect(may(owner, owner, [owner, suspended])).toEqual(nothing);
    expect(may(owner, owner, [owner, second]).roles)
      .toEqual(["admin", "member"]);
  });

  it("lets nobody suspend themself, or a plain member change anyone", () => {
    expect(may(admin, admin)).toMatchObject({
      roles: ["member"],
      suspend: false,
    });
    expect(may(plain, plain)).toEqual(nothing);
    expect(may(plain, away)).toEqual(nothing);
  });
});
