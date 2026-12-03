import { assertEquals } from "../../../testing/assert.ts";
import {
  isRecentlyAuthenticated,
  isRememberedSession,
  MFA_CHALLENGE_MILLISECONDS,
  MFA_CHALLENGE_SECONDS,
  newSessionExpiry,
  RECENT_AUTHENTICATION_MILLISECONDS,
  recentlyAuthenticatedUntil,
  slidSessionExpiry,
} from "./session_rules.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const created = new Date("2026-12-01T08:00:00.000Z");
const at = (offset: number, from = created) =>
  new Date(from.getTime() + offset);

Deno.test("[REL-139] a proved password waits fifteen minutes for its second factor", () => {
  assertEquals(MFA_CHALLENGE_MILLISECONDS, 15 * 60_000);
  assertEquals(MFA_CHALLENGE_SECONDS, 15 * 60);
});

Deno.test("[REL-136] a session lives twelve hours, or fourteen days when the device is remembered", () => {
  assertEquals(newSessionExpiry(created, false), at(12 * HOUR));
  assertEquals(newSessionExpiry(created, true), at(14 * DAY));
});

Deno.test("[REL-136] a session is remembered exactly when its row outlives twelve hours", () => {
  for (const remember of [false, true]) {
    const expiresAt = newSessionExpiry(created, remember);
    assertEquals(
      isRememberedSession({ createdAt: created, expiresAt }),
      remember,
    );
  }
  // The rule survives every slide, because a slide only ever moves a
  // remembered session's expiry later.
  assertEquals(
    isRememberedSession({ createdAt: created, expiresAt: at(30 * DAY) }),
    true,
  );
  assertEquals(
    isRememberedSession({ createdAt: created, expiresAt: at(12 * HOUR + 1) }),
    true,
  );
});

Deno.test("[REL-136] a remembered session slides to fourteen days from now, capped at thirty days from creation", () => {
  const expiresAt = newSessionExpiry(created, true);
  // Two days in: the new horizon is two days further out.
  const later = at(2 * DAY);
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: later }),
    at(16 * DAY),
  );
  // Twenty days in: fourteen more days would pass the cap, so the cap wins.
  assertEquals(
    slidSessionExpiry({
      createdAt: created,
      expiresAt: at(28 * DAY),
      now: at(20 * DAY),
    }),
    at(30 * DAY),
  );
});

Deno.test("[REL-136] a slide is written at most about once an hour", () => {
  const expiresAt = newSessionExpiry(created, true);
  // Half an hour later the horizon would only move by half an hour.
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: at(30 * 60_000) }),
    undefined,
  );
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: at(HOUR) }),
    at(HOUR + 14 * DAY),
  );
});

Deno.test("[REL-136] a session already at its thirty-day cap does not slide", () => {
  assertEquals(
    slidSessionExpiry({
      createdAt: created,
      expiresAt: at(30 * DAY),
      now: at(29 * DAY),
    }),
    undefined,
  );
});

Deno.test("[REL-136] a session that was not remembered never slides", () => {
  const expiresAt = newSessionExpiry(created, false);
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: at(6 * HOUR) }),
    undefined,
  );
});

Deno.test("[REL-136] an expired session stays expired", () => {
  const expiresAt = newSessionExpiry(created, true);
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: expiresAt }),
    undefined,
  );
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: at(15 * DAY) }),
    undefined,
  );
});

Deno.test("[REL-137] a session has just authenticated for three hours after it was created", () => {
  assertEquals(RECENT_AUTHENTICATION_MILLISECONDS, 3 * HOUR);
  assertEquals(recentlyAuthenticatedUntil(created), at(3 * HOUR));
  assertEquals(isRecentlyAuthenticated(created, at(0)), true);
  assertEquals(isRecentlyAuthenticated(created, at(3 * HOUR - 1)), true);
  assertEquals(isRecentlyAuthenticated(created, at(3 * HOUR)), false);
  assertEquals(isRecentlyAuthenticated(created, at(2 * DAY)), false);
});

Deno.test("[REL-137] sliding never extends the grace: it counts from creation, not from use", () => {
  const expiresAt = newSessionExpiry(created, true);
  const later = at(5 * HOUR);
  assertEquals(
    slidSessionExpiry({ createdAt: created, expiresAt, now: later }) !==
      undefined,
    true,
  );
  assertEquals(isRecentlyAuthenticated(created, later), false);
});
