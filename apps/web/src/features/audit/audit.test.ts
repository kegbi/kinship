import { describe, expect, it } from "vitest";
import type { AuditEvent } from "../../../../../packages/contracts/generated/auth-client.ts";
import { ids } from "../../testing/fixtures.ts";
import {
  type Filters,
  historyDays,
  historyInput,
  NO_FILTERS,
} from "./audit.ts";

const member = { effectiveTimezone: "America/New_York", locale: "en-GB" };
const input = (filters: Partial<Filters>) =>
  historyInput({ ...NO_FILTERS, ...filters }, member, "2026-08-17");

describe("what the history asks for", () => {
  it("counts days in the member's own time zone", () => {
    expect(input({ span: "today" }))
      .toEqual({ from: "2026-08-17T04:00:00.000Z", limit: 20 });
    expect(input({ span: "week" }).from).toBe("2026-08-11T04:00:00.000Z");
    expect(input({ span: "year" }).from).toBe("2026-01-01T05:00:00.000Z");
  });

  it("includes both days it is asked to look between", () => {
    expect(input({ from: "2026-03-07", span: "between", to: "2026-03-08" }))
      .toEqual({
        from: "2026-03-07T05:00:00.000Z",
        limit: 20,
        // The clocks change on the 8th, so the next midnight comes an hour early.
        to: "2026-03-09T04:00:00.000Z",
      });
    expect(input({ span: "between" })).toEqual({ limit: 20 });
  });

  it("names the person, the member, and the kind of event", () => {
    expect(input({
      action: "people.person-created",
      by: { id: ids.member, name: "You" },
      person: { id: ids.person, name: "Ada" },
    })).toEqual({
      action: "people.person-created",
      actorMemberId: ids.member,
      limit: 20,
      personId: ids.person,
    });
  });
});

it("puts events under the day they happened for the member", () => {
  const events = [
    "2026-08-17T12:00:00.000Z",
    // Still the 16th in New York.
    "2026-08-17T03:59:00.000Z",
    "2026-08-10T12:00:00.000Z",
    "2025-08-10T12:00:00.000Z",
  ].map((occurredAt) => ({ occurredAt }) as AuditEvent);
  expect(
    historyDays(events, member, "2026-08-17").map(({ head, note }) =>
      `${head}, ${note}`
    ),
  ).toEqual([
    "Today, 17 Aug",
    "Yesterday, 16 Aug",
    "10 Aug, Monday",
    "10 Aug 2025, Sunday",
  ]);
});
