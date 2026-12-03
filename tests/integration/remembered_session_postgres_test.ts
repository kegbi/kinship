/**
 * REL-136: "Keep me signed in on this device", against PostgreSQL.
 *
 * - Signing in with `remember` creates a fourteen-day session and a cookie to
 *   match; without it the session stays the fixed twelve hours.
 * - A remembered session slides its expiry on a read, no more than once an
 *   hour, never past thirty days from creation, and the response re-issues the
 *   cookie. A session that was not remembered, and one that already expired,
 *   never move.
 * - The settings sessions list reports the moving expiry.
 */

import { assert } from "../../packages/backend/testing/assert.ts";
import { resetDatabase } from "../support/database.ts";
import { apiSupport, sessionCookie } from "../support/api.ts";
import {
  closeResources,
  configured,
  database,
  mail,
} from "./authentication.test-helper.ts";

const api = apiSupport(configured.app, mail, database);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface SessionRow {
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
}

async function liveSession(userId: string): Promise<SessionRow> {
  const [row] = await database<SessionRow[]>`
    select created_at as "createdAt", expires_at as "expiresAt",
      last_seen_at as "lastSeenAt"
    from crm.user_sessions
    where user_id = ${userId}::uuid and purpose = 'authenticated'
      and revoked_at is null
    order by created_at desc limit 1
  `;
  assert(row, "the user holds a live session");
  return row;
}

/** Ends every live session of the user but the newest, so one row is read. */
async function isolateNewest(userId: string): Promise<void> {
  await database`
    update crm.user_sessions set revoked_at = now()
    where user_id = ${userId}::uuid and purpose = 'authenticated'
      and revoked_at is null
      and id <> (
        select id from crm.user_sessions
        where user_id = ${userId}::uuid and purpose = 'authenticated'
          and revoked_at is null
        order by created_at desc limit 1
      )
  `;
}

/** Ages the session as if it had been created `ago` ms back, last seen too. */
async function age(
  userId: string,
  created: number,
  expires: number,
): Promise<void> {
  const now = Date.now();
  await database`
    update crm.user_sessions
    set created_at = ${new Date(now - created)},
      expires_at = ${new Date(now - created + expires)},
      last_seen_at = ${new Date(now - 10 * 60_000)}
    where user_id = ${userId}::uuid and purpose = 'authenticated'
      and revoked_at is null
  `;
}

const maxAge = (response: Response): number =>
  Number(
    /Max-Age=(\d+)/.exec(response.headers.getSetCookie()[0] ?? "")?.[1],
  );

const near = (actual: number, expected: number, slack: number): boolean =>
  Math.abs(actual - expected) <= slack;

Deno.test({
  name:
    "[REL-136] remember creates a fourteen-day session; the default stays twelve hours",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel136-create@example.test", "Create");

    const plain = await api.signIn("rel136-create@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.1.1" },
      remember: false,
    });
    assert(plain.status === 200, "a default sign-in succeeds");
    assert(
      near(maxAge(plain), 12 * 3_600, 5),
      `the default cookie lives 12 hours, not ${maxAge(plain)}s`,
    );
    const plainRow = await liveSession(owner.userId);
    assert(
      plainRow.expiresAt.getTime() - plainRow.createdAt.getTime() === 12 * HOUR,
      "and its row expires twelve hours after creation",
    );

    const kept = await api.signIn("rel136-create@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.1.2" },
      remember: true,
    });
    assert(kept.status === 200, "a remembered sign-in succeeds");
    assert(
      near(maxAge(kept), 14 * 86_400, 5),
      `the remembered cookie lives 14 days, not ${maxAge(kept)}s`,
    );
    const keptRow = await liveSession(owner.userId);
    assert(
      keptRow.expiresAt.getTime() - keptRow.createdAt.getTime() === 14 * DAY,
      "and its row expires fourteen days after creation",
    );
  },
});

Deno.test({
  name:
    "[REL-136] a remembered session slides with the presence write, re-issues its cookie, and honours the cap",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel136-slide@example.test", "Slide");
    const signed = await api.signIn("rel136-slide@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.2.1" },
      remember: true,
    });
    const cookie = sessionCookie(signed)!;
    await isolateNewest(owner.userId);
    const read = () =>
      Promise.resolve(
        configured.app.request("http://localhost/api/v1/session", {
          headers: { cookie },
        }),
      );

    // Two days in: the expiry moves two days out, and the browser is told.
    await age(owner.userId, 2 * DAY, 14 * DAY);
    const slid = await read();
    assert(slid.status === 200, "the session still resolves");
    assert(
      near(maxAge(slid), 14 * 86_400, 5) &&
        slid.headers.getSetCookie()[0]?.startsWith(`${cookie};`),
      `the same token is re-issued for 14 days: ${
        slid.headers.getSetCookie()[0]
      }`,
    );
    const body = await slid.json() as {
      readonly session: {
        readonly expiresAt: string;
        readonly remembered: boolean;
      };
    };
    assert(body.session.remembered === true, "the bootstrap says remembered");
    const moved = await liveSession(owner.userId);
    assert(
      near(moved.expiresAt.getTime(), Date.now() + 14 * DAY, 10_000) &&
        body.session.expiresAt === moved.expiresAt.toISOString(),
      "the row and the bootstrap agree on the new expiry",
    );

    // Read again at once: the presence is fresh, nothing is written.
    const quiet = await read();
    assert(
      quiet.headers.getSetCookie().length === 0,
      "a read inside the minute re-issues nothing",
    );
    assert(
      (await liveSession(owner.userId)).expiresAt.getTime() ===
        moved.expiresAt.getTime(),
      "and moves nothing",
    );

    // Presence stale again but the expiry is under an hour behind: no slide.
    await database`
      update crm.user_sessions set last_seen_at = ${new Date(
      Date.now() - 10 * 60_000,
    )}
      where user_id = ${owner.userId}::uuid and purpose = 'authenticated'
        and revoked_at is null
    `;
    const hourly = await read();
    assert(
      hourly.headers.getSetCookie().length === 0,
      "the expiry is written at most about once an hour",
    );

    // Twenty days in, fourteen days would pass the cap: the cap wins.
    await age(owner.userId, 20 * DAY, 28 * DAY);
    const capped = await read();
    assert(capped.status === 200, "the session still resolves near the cap");
    const row = await liveSession(owner.userId);
    assert(
      row.expiresAt.getTime() === row.createdAt.getTime() + 30 * DAY,
      "the expiry stops at thirty days from creation",
    );
    assert(
      near(maxAge(capped), 10 * 86_400, 5),
      `and the cookie matches the capped expiry, not ${maxAge(capped)}s`,
    );
    await age(owner.userId, 20 * DAY, 30 * DAY);
    const atCap = await read();
    assert(
      atCap.headers.getSetCookie().length === 0 &&
        (await liveSession(owner.userId)).expiresAt.getTime() ===
          (await liveSession(owner.userId)).createdAt.getTime() + 30 * DAY,
      "a session already at the cap does not slide",
    );
  },
});

Deno.test({
  name:
    "[REL-136] a session that was not remembered never slides, and an expired one stays expired",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel136-fixed@example.test", "Fixed");
    const signed = await api.signIn("rel136-fixed@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.3.1" },
      remember: false,
    });
    const cookie = sessionCookie(signed)!;
    await isolateNewest(owner.userId);
    const read = () =>
      Promise.resolve(
        configured.app.request("http://localhost/api/v1/session", {
          headers: { cookie },
        }),
      );

    await age(owner.userId, 6 * HOUR, 12 * HOUR);
    const before = await liveSession(owner.userId);
    const response = await read();
    assert(response.status === 200, "a twelve-hour session still resolves");
    assert(
      response.headers.getSetCookie().length === 0,
      "and its cookie is not re-issued",
    );
    const after = await liveSession(owner.userId);
    assert(
      after.expiresAt.getTime() === before.expiresAt.getTime(),
      "its expiry never moves",
    );
    const body = await response.json() as {
      readonly session: { readonly remembered: boolean };
    };
    assert(body.session.remembered === false, "and it reports not remembered");

    // Remembered, but already past its expiry: it must not be revived.
    const kept = await api.signIn("rel136-fixed@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.3.2" },
      remember: true,
    });
    const keptCookie = sessionCookie(kept)!;
    await isolateNewest(owner.userId);
    await database`
      update crm.user_sessions
      set created_at = ${new Date(Date.now() - 15 * DAY)},
        expires_at = ${new Date(Date.now() - DAY)},
        last_seen_at = ${new Date(Date.now() - 2 * DAY)}
      where id = (
        select id from crm.user_sessions
        where user_id = ${owner.userId}::uuid and purpose = 'authenticated'
          and revoked_at is null
        order by created_at desc limit 1
      )
    `;
    const expired = await configured.app.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: keptCookie } },
    );
    assert(
      expired.status === 401,
      `an expired remembered session answers 401, not ${expired.status}`,
    );
    const [stillExpired] = await database<{ readonly expired: boolean }[]>`
      select expires_at < now() expired from crm.user_sessions
      where user_id = ${owner.userId}::uuid and created_at < now() - interval '14 days'
    `;
    assert(stillExpired?.expired === true, "and its row stays expired");
  },
});

Deno.test({
  name: "[REL-136] the sessions list reports the moving expiry",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel136-list@example.test", "List");
    const signed = await api.signIn("rel136-list@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.4.1" },
      remember: true,
    });
    const cookie = sessionCookie(signed)!;
    await isolateNewest(owner.userId);
    await age(owner.userId, 2 * DAY, 14 * DAY);
    const slid = await configured.app.request(
      "http://localhost/api/v1/session",
      { headers: { cookie } },
    );
    assert(slid.status === 200, "the session slides");
    const listed = await api.request(
      { ...owner, cookie },
      "/api/v1/settings/sessions",
    );
    const body = await listed.json() as {
      readonly sessions: readonly {
        readonly current: boolean;
        readonly expiresAt: string;
      }[];
    };
    const current = body.sessions.find((session) => session.current);
    assert(
      current &&
        near(Date.parse(current.expiresAt), Date.now() + 14 * DAY, 10_000),
      `the list shows the slid expiry: ${JSON.stringify(body)}`,
    );
    await closeResources();
  },
});
