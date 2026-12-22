import { describe, expect, it } from "vitest";
import type { AuditEvent } from "../../../../../packages/contracts/generated/auth-client.ts";
import { ids } from "../../testing/fixtures.ts";
import { kindGroups, type MemberNames, tell } from "./sentences.ts";

const MEMBER = "00000000-0000-4000-8000-000000000021";
const JOHN = { id: "00000000-0000-4000-8000-000000000031", name: "John Doe" };
const JANE = { id: "00000000-0000-4000-8000-000000000032", name: "Jane Doe" };
const DELETED = "00000000-0000-4000-8000-000000000033";

const placeholder = (id: string) => ({ id, name: `Workspace member ${id}` });

/** An event; its details as loose as the server's. */
function event(
  fields: Omit<Partial<AuditEvent>, "details"> & {
    readonly details?: Readonly<Record<string, unknown>>;
  },
): AuditEvent {
  return {
    action: "people.person-created",
    actor: placeholder(ids.member),
    details: {},
    id: "00000000-0000-4000-8000-000000000901",
    occurredAt: "2026-08-17T12:30:00.000Z",
    redacted: false,
    subject: {},
    ...fields,
  } as AuditEvent;
}

function said(
  fields: Parameters<typeof event>[0],
  names: MemberNames = { self: ids.member },
): string {
  return tell(event(fields), names).line
    .map((piece) => typeof piece === "string" ? piece : `[${piece.name}]`)
    .join("");
}

describe("what the history says", () => {
  it("names the second person as what they are to the first", () => {
    const relationship = {
      action: "relationships.relationship-changed",
      details: { action: "create", fromPersonId: JOHN.id, toPersonId: JANE.id },
      people: [JOHN, JANE],
    };
    expect(said({ ...relationship, relationshipType: "Partner" }))
      .toBe("You added [Jane Doe] as [John Doe]’s partner");
    expect(said({ ...relationship, relationshipType: "BFF" }))
      .toContain("’s BFF");
    expect(said(relationship))
      .toBe("You added a relationship between [John Doe] and [Jane Doe]");
  });

  it("names everyone a contact was with, and counts who was deleted", () => {
    expect(said({
      action: "interactions.interaction-or-note-created",
      details: {
        kind: "activity",
        participantIds: [JOHN.id, JANE.id, DELETED],
      },
      people: [JOHN, JANE],
    })).toBe("You logged a meeting with [John Doe], [Jane Doe], and someone");
  });

  it("calls whoever did it by name, once the members are known", () => {
    const starred = {
      action: "people.person-starred",
      actor: placeholder(MEMBER),
      person: JOHN,
    };
    const self = ids.member;
    expect(said(starred)).toBe("Someone starred [John Doe]");
    expect(said(starred, { all: new Map([[MEMBER, "Mary Major"]]), self }))
      .toBe("Mary Major starred [John Doe]");
    expect(said(starred, { all: new Map(), self }))
      .toBe("A former member starred [John Doe]");
    expect(said({ ...starred, actor: { name: "System" } }))
      .toBe("Kinship starred [John Doe]");
    expect(said({ ...starred, actor: { name: "Erika Mustermann" } }))
      .toBe("Erika Mustermann starred [John Doe]");
  });

  it("says what was done to a gift or a debt", () => {
    const done = (kind: string, action: string) =>
      said({
        action: `gifts.${kind}-created-or-state-changed`,
        actor: action === "charged" ? { name: "System" } : placeholder(MEMBER),
        details: { action },
        person: JOHN,
      }, { all: new Map([[MEMBER, "Mary Major"]]), self: ids.member });
    expect(done("gift", "created"))
      .toBe("Mary Major added a gift for [John Doe]");
    expect(done("debt", "deleted"))
      .toBe("Mary Major deleted a debt with [John Doe]");
    expect(done("recurring-debt", "changed"))
      .toBe("Mary Major changed a repeating debt with [John Doe]");
    expect(done("debt", "charged"))
      .toBe("Kinship added a debt with [John Doe]");
  });

  it("lets what came from Monica keep its own words", () => {
    expect(said({
      action: "contact_created",
      actor: { name: "Erika Mustermann" },
      person: JOHN,
    })).toBe("Contact created: [John Doe] (Erika Mustermann)");
  });

  it("never shows an identifier, whatever is missing", () => {
    const kinds = kindGroups(false).flatMap((group) => group.kinds);
    expect(kinds.length).toBeGreaterThan(50);
    for (const { action } of kinds) {
      for (const change of [undefined, "create", "update", "delete"]) {
        const line = said({
          action,
          actor: placeholder(MEMBER),
          details: {
            ...(change ? { action: change } : {}),
            fromPersonId: DELETED,
            participantIds: [DELETED],
            toPersonId: DELETED,
          },
          person: { id: DELETED, name: "Deleted person" },
          subject: { id: MEMBER },
        });
        expect(line).not.toMatch(
          /[0-9a-f]{8}-|undefined|null|Deleted person|\[/u,
        );
      }
    }
  });

  it("opens only what the line does not already say", () => {
    const changed = (details: Readonly<Record<string, unknown>>) =>
      tell(
        event({ action: "people.person-date-updated", details, person: JOHN }),
        { self: ids.member },
      ).changes.map((line) => line.join(""));
    const year = { isYearApproximate: true, precision: "year" };
    const full = { isYearApproximate: false, precision: "full" };
    expect(changed({ action: "update", from: year, to: full })).toEqual([
      "Before: only the year, roughly",
      "Now: day, month, and year",
    ]);
    expect(changed({ action: "update", from: full, to: full })).toEqual([]);
    expect(changed({ action: "create", from: null, to: full })).toEqual([]);
  });
});
