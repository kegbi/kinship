/**
 * REL-137: step-up re-authentication with a three-hour grace, against
 * PostgreSQL.
 *
 * - A session created less than three hours ago has just authenticated: a
 *   sensitive action (creating an API token, exporting workspace data,
 *   deleting a workspace) needs no password.
 * - On an older session the same request answers `403 reauthentication_required`
 *   (never a 401, which is a session that ended), does nothing, and carries no
 *   side effect; the session stays as it was.
 * - A wrong password does not rotate the session and is throttled; the right
 *   one does the action, replaces the session with one created now (keeping
 *   its remembered mode), and clears the old cookie, so the next three hours
 *   need no password.
 * - A personal API token can reach none of these routes.
 */

import { assert } from "../../packages/backend/testing/assert.ts";
import { resetDatabase } from "../support/database.ts";
import { apiSupport, PASSWORD, sessionCookie } from "../support/api.ts";
import {
  closeResources,
  configured,
  database,
  mail,
} from "./authentication.test-helper.ts";

const api = apiSupport(configured.app, mail, database);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Row {
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly id: string;
}

/** Every live session the user holds, newest first. */
async function liveSessions(userId: string): Promise<readonly Row[]> {
  return await database<Row[]>`
    select id::text, created_at as "createdAt", expires_at as "expiresAt"
    from crm.user_sessions
    where user_id = ${userId}::uuid and purpose = 'authenticated'
      and revoked_at is null
    order by created_at desc
  `;
}

/** Keeps only the newest live session, so one row is read. */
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

/** Makes the session older, as if it had been created `ago` ms back. */
async function age(userId: string, ago: number): Promise<void> {
  await database`
    update crm.user_sessions
    set created_at = created_at - ${ago} * interval '1 millisecond',
      expires_at = expires_at - ${ago} * interval '1 millisecond'
    where user_id = ${userId}::uuid and purpose = 'authenticated'
      and revoked_at is null
  `;
}

const post = (
  cookie: string,
  path: string,
  body: Record<string, unknown>,
  address = "127.0.9.1",
) =>
  Promise.resolve(configured.app.request(`http://localhost${path}`, {
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      cookie,
      origin: "http://localhost",
      "X-Kinship-Client-Address": address,
    },
    method: "POST",
  }));

const createToken = (cookie: string, extra: Record<string, unknown> = {}) =>
  post(cookie, "/api/v1/settings/api-tokens", {
    name: "Agent",
    scopes: ["people:read"],
    ...extra,
  });

const problemCode = async (response: Response): Promise<string | undefined> =>
  (await response.clone().json() as { code?: string }).code;

Deno.test({
  name:
    "[REL-137] inside the grace a sensitive action needs no password; past it the request is asked for one and does nothing",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel137-grace@example.test", "Grace");
    const exportCount = async () =>
      (await database<{ count: number }[]>`
        select count(*)::int from crm.data_exports
      `)[0]!.count;

    const fresh = await createToken(owner.cookie);
    assert(
      fresh.status === 201,
      `a fresh session creates a token (${fresh.status})`,
    );
    // The suite's app has no object store, so an export itself answers 503;
    // what matters here is that the guard let the request through.
    const freshExport = await post(owner.cookie, "/api/v1/exports", {});
    assert(
      freshExport.status !== 403 && freshExport.status !== 401,
      `and is not stopped at the guard when exporting (${freshExport.status})`,
    );
    const bootstrap = await configured.app.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: owner.cookie } },
    );
    const { session } = await bootstrap.json() as {
      readonly session: { readonly recentlyAuthenticatedUntil: string };
    };
    assert(
      Date.parse(session.recentlyAuthenticatedUntil) > Date.now() + 2 * HOUR,
      "the bootstrap says the grace runs for about three hours",
    );

    await age(owner.userId, 4 * HOUR);
    const tokensBefore = (await database<{ count: number }[]>`
      select count(*)::int from crm.api_tokens
    `)[0]!.count;
    const exportsBefore = await exportCount();

    const stale = await createToken(owner.cookie);
    assert(
      stale.status === 403,
      `a stale session is refused (${stale.status})`,
    );
    assert(
      (await problemCode(stale)) === "reauthentication_required",
      "with the stable problem type, not session_invalid",
    );
    const staleExport = await post(owner.cookie, "/api/v1/exports", {});
    assert(staleExport.status === 403, "and cannot export either");
    const staleDelete = await configured.app.request(
      "http://localhost/api/v1/settings/workspace-lifecycle",
      {
        body: JSON.stringify({
          confirmation: "DELETE Grace",
          impactToken: "a".repeat(64),
        }),
        headers: {
          "content-type": "application/json",
          cookie: owner.cookie,
          origin: "http://localhost",
        },
        method: "DELETE",
      },
    );
    assert(
      staleDelete.status === 403 &&
        (await problemCode(staleDelete)) === "reauthentication_required",
      "nor delete the workspace",
    );
    assert(
      (await database<{ count: number }[]>`
        select count(*)::int from crm.api_tokens
      `)[0]!.count === tokensBefore &&
        (await exportCount()) === exportsBefore,
      "and nothing was created",
    );
    const stillSignedIn = await configured.app.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: owner.cookie } },
    );
    assert(
      stillSignedIn.status === 200,
      "the session itself is untouched: past the grace is not expired",
    );
  },
});

Deno.test({
  name:
    "[REL-137] the right password does the action and rotates the session; a wrong one rotates nothing and is throttled",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel137-rotate@example.test", "Rotate");
    await age(owner.userId, 4 * HOUR);
    const before = await liveSessions(owner.userId);
    assert(before.length === 1, "one live session");

    const wrong = await createToken(owner.cookie, { password: "not it" });
    assert(
      wrong.status === 403 &&
        (await problemCode(wrong)) === "reauthentication_required",
      "a wrong password is refused",
    );
    assert(
      wrong.headers.getSetCookie().length === 0,
      "and sets no cookie",
    );
    const afterWrong = await liveSessions(owner.userId);
    assert(
      afterWrong.length === 1 && afterWrong[0]!.id === before[0]!.id,
      "the session was not rotated",
    );

    const right = await createToken(owner.cookie, { password: PASSWORD });
    assert(
      right.status === 201,
      `the right password creates the token (${right.status})`,
    );
    const rotatedCookie = sessionCookie(right);
    assert(
      rotatedCookie && rotatedCookie !== owner.cookie,
      "a new session cookie is set",
    );
    const after = await liveSessions(owner.userId);
    assert(
      after.length === 1 && after[0]!.id !== before[0]!.id,
      "the old session is revoked and replaced",
    );
    assert(
      Date.now() - after[0]!.createdAt.getTime() < 60_000 &&
        after[0]!.expiresAt.getTime() - after[0]!.createdAt.getTime() ===
          12 * HOUR,
      "the new one is created now, in the same twelve-hour mode",
    );

    const oldCookie = await configured.app.request(
      "http://localhost/api/v1/session",
      { headers: { cookie: owner.cookie } },
    );
    assert(oldCookie.status === 401, "the old cookie no longer resolves");
    const next = await createToken(rotatedCookie!);
    assert(
      next.status === 201,
      "the next sensitive action needs no password for three hours",
    );

    // Throttling: wrong passwords from one address run out, like any other.
    await age(owner.userId, 4 * HOUR);
    let limited = false;
    for (let attempt = 0; attempt < 12 && !limited; attempt += 1) {
      const guess = await createToken(rotatedCookie!, { password: "guess" });
      limited = guess.status === 429;
      if (limited) {
        assert(
          Number(guess.headers.get("retry-after")) > 0,
          "the throttle says when to come back",
        );
      }
    }
    assert(limited, "repeated wrong passwords are throttled");
  },
});

Deno.test({
  name:
    "[REL-137] rotation keeps a remembered session remembered, and exporting past the grace needs the password",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel137-kept@example.test", "Kept");
    const signed = await api.signIn("rel137-kept@example.test", {
      headers: { "X-Kinship-Client-Address": "127.0.9.7" },
      remember: true,
    });
    const cookie = sessionCookie(signed)!;
    await isolateNewest(owner.userId);
    await age(owner.userId, 5 * DAY);

    const asked = await post(cookie, "/api/v1/exports", {});
    assert(asked.status === 403, "a five-day-old remembered session is asked");
    const exported = await post(cookie, "/api/v1/exports", {
      password: PASSWORD,
    });
    assert(
      exported.status !== 403 && exported.status !== 401,
      `and passes the guard with the password (${exported.status})`,
    );
    const [session] = await liveSessions(owner.userId);
    assert(session, "a session replaces it");
    assert(
      session.expiresAt.getTime() - session.createdAt.getTime() === 14 * DAY,
      "still remembered: fourteen days from now",
    );
    const maxAge = Number(
      /Max-Age=(\d+)/.exec(exported.headers.getSetCookie()[0] ?? "")?.[1],
    );
    assert(
      Math.abs(maxAge - 14 * 86_400) <= 5,
      `and the cookie matches: ${maxAge}s`,
    );
  },
});

Deno.test({
  name:
    "[REL-137] two concurrent password requests on one old cookie rotate once; the loser is told the session ended",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel137-race@example.test", "Race");
    await age(owner.userId, 4 * HOUR);
    const [a, b] = await Promise.all([
      createToken(owner.cookie, { password: PASSWORD }),
      createToken(owner.cookie, { password: PASSWORD }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert(
      statuses[0] === 201 && statuses[1] === 401,
      `one wins and one is told the session ended: ${statuses}`,
    );
    const loser = a.status === 401 ? a : b;
    assert(
      (await problemCode(loser)) === "session_invalid" &&
        loser.headers.getSetCookie().length === 0,
      "with session_invalid and no cookie",
    );
    assert(
      (await liveSessions(owner.userId)).length === 1,
      "exactly one rotation happened",
    );
    const tokens = (await database<{ count: number }[]>`
      select count(*)::int from crm.api_tokens
    `)[0]!.count;
    assert(tokens === 1, "and only the winner created a token");
  },
});

Deno.test({
  name:
    "[REL-137] a personal API token can reach none of the sensitive routes, with or without a session",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    await resetDatabase(database);
    const owner = await api.register("rel137-token@example.test", "Token");
    const created = await createToken(owner.cookie, {
      scopes: ["people:read", "people:write"],
    });
    assert(created.status === 201, "the owner mints a token");
    const { secret } = await created.json() as { readonly secret: string };
    const asToken = (path: string, body: Record<string, unknown>) =>
      Promise.resolve(configured.app.request(`http://localhost${path}`, {
        body: JSON.stringify(body),
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        method: "POST",
      }));
    for (
      const [path, body] of [
        ["/api/v1/settings/api-tokens", { name: "x", scopes: ["people:read"] }],
        ["/api/v1/exports", {}],
        [
          "/api/v1/settings/personal-lifecycle/leave",
          { confirmation: "LEAVE Token" },
        ],
      ] as const
    ) {
      const response = await asToken(path, body);
      assert(
        response.status === 401 || response.status === 403,
        `a token cannot POST ${path} (${response.status})`,
      );
    }
    const tokens = (await database<{ count: number }[]>`
      select count(*)::int from crm.api_tokens
    `)[0]!.count;
    assert(tokens === 1, "no token minted another");
    await closeResources();
  },
});
