import { describe, expect, it } from "vitest";
import {
  isReauthenticationRequired,
  REAUTHENTICATION_REQUIRED,
  sessionNeedsPassword,
} from "./reauthentication.ts";

describe("REL-137 step-up password", () => {
  const now = Date.parse("2026-12-03T12:00:00.000Z");

  it("needs a password only once the session stops counting as just authenticated", () => {
    const until = (iso: string) => ({
      session: { recentlyAuthenticatedUntil: iso },
    });
    expect(sessionNeedsPassword(until("2026-12-03T12:00:01.000Z"), now))
      .toBe(false);
    expect(sessionNeedsPassword(until("2026-12-03T12:00:00.000Z"), now))
      .toBe(true);
    expect(sessionNeedsPassword(until("2026-12-01T09:00:00.000Z"), now))
      .toBe(true);
  });

  it("does not ask up front when the session says nothing, and lets the server decide", () => {
    expect(sessionNeedsPassword({}, now)).toBe(false);
    expect(sessionNeedsPassword({ session: {} }, now)).toBe(false);
    expect(sessionNeedsPassword(undefined, now)).toBe(false);
    expect(
      sessionNeedsPassword(
        { session: { recentlyAuthenticatedUntil: "not a date" } },
        now,
      ),
    ).toBe(false);
  });

  it("recognises the server's stable ask, and nothing that merely resembles it", () => {
    expect(REAUTHENTICATION_REQUIRED).toBe("reauthentication_required");
    expect(isReauthenticationRequired({ code: "reauthentication_required" }))
      .toBe(true);
    for (
      const problem of [
        { code: "session_invalid" },
        { code: "authentication_rate_limited" },
        { code: undefined },
        undefined,
      ]
    ) expect(isReauthenticationRequired(problem)).toBe(false);
  });
});
