import { type Context, Hono } from "hono";
import {
  assert,
  assertEquals,
  assertStatus,
} from "../backend/testing/assert.ts";
import { sessionActor as fixtureActor } from "../backend/testing/fixtures.ts";
import {
  type ReauthenticationResult,
  requireRecentAuthentication,
} from "./reauthentication.ts";
import {
  type ActorEnv,
  type ResolvedSession,
  sessionActor,
  type SessionCoordinator,
} from "./session.ts";

const LOOPBACK = { origin: "http://localhost", secureCookie: false };
const NOW = Date.now();

/** A resolution whose session is, or is not, inside the three-hour grace. */
function resolved(recentlyAuthenticated: boolean): ResolvedSession {
  const member = fixtureActor();
  return {
    ...member,
    session: {
      ...member.session,
      recentlyAuthenticated,
      recentlyAuthenticatedUntil: new Date(
        NOW + (recentlyAuthenticated ? 1 : -1) * 3_600_000,
      ),
    },
  };
}

interface Reauthentication {
  readonly password: string;
  readonly sessionToken: string;
}

/** A guarded route behind a coordinator that answers `result`. */
function guarded(
  session: ResolvedSession | undefined,
  result: ReauthenticationResult | "throws",
  asked: Reauthentication[] = [],
  password: string | undefined = undefined,
): Hono<ActorEnv> {
  const sessions: SessionCoordinator & {
    reauthenticate(command: {
      readonly ipAddress: string;
      readonly password: string;
      readonly sessionToken: string;
      readonly userAgent?: string;
      readonly userId: string;
    }): Promise<ReauthenticationResult>;
  } = {
    resolve: () => Promise.resolve(session),
    reauthenticate(command) {
      asked.push(command);
      return result === "throws"
        ? Promise.reject(new Error("private database detail"))
        : Promise.resolve(result);
    },
  };
  const services = { browserSecurity: LOOPBACK, protectedSessions: sessions };
  const app = new Hono<ActorEnv>();
  app.post(
    "/sensitive",
    sessionActor(services),
    async (context: Context<ActorEnv>) => {
      const refused = await requireRecentAuthentication(
        context,
        services,
        password,
      );
      return refused ?? context.json({ status: "done" });
    },
  );
  return app;
}

const post = (app: Hono<ActorEnv>) =>
  app.request("http://localhost/sensitive", {
    method: "POST",
    headers: { Cookie: "kinship_session=old-token" },
  });

Deno.test("[REL-137] a session inside the grace proceeds without a password, and without asking", async () => {
  const asked: Reauthentication[] = [];
  for (const password of [undefined, "ignored while recent"]) {
    const response = await post(
      guarded(resolved(true), { status: "invalid" }, asked, password),
    );
    assertStatus(response, 200);
    assertEquals(response.headers.getSetCookie(), [], "no cookie changes");
  }
  assertEquals(asked.length, 0, "the password is never verified in the grace");
});

Deno.test("[REL-137] a stale session without a password is told to reauthenticate, not that it expired", async () => {
  const asked: Reauthentication[] = [];
  const response = await post(
    guarded(resolved(false), { status: "invalid" }, asked),
  );
  assertStatus(response, 403);
  const body = await response.json() as { readonly code: string };
  assertEquals(body.code, "reauthentication_required");
  assertEquals(asked.length, 0, "nothing was verified");
});

Deno.test("[REL-137] a correct password rotates the session and sets the new cookie", async () => {
  const asked: Reauthentication[] = [];
  const days = 14 * 86_400;
  const response = await post(
    guarded(
      resolved(false),
      {
        expiresAt: new Date(Date.now() + days * 1_000),
        sessionToken: "new-token",
        status: "rotated",
      },
      asked,
      "correct horse battery staple",
    ),
  );
  assertStatus(response, 200);
  assertEquals(asked.length, 1);
  assertEquals(asked[0]?.sessionToken, "old-token");
  assertEquals(asked[0]?.password, "correct horse battery staple");
  const cookie = response.headers.getSetCookie()[0] ?? "";
  const maxAge = Number(/Max-Age=(\d+)/.exec(cookie)?.[1]);
  assert(
    cookie.startsWith("kinship_session=new-token;") &&
      Math.abs(maxAge - days) <= 5,
    `the new token is set for the rotated session's lifetime: ${cookie}`,
  );
});

Deno.test("[REL-137] a wrong password does not rotate and is the same refusal the field answers", async () => {
  const response = await post(
    guarded(resolved(false), { status: "invalid" }, [], "wrong"),
  );
  assertStatus(response, 403);
  const body = await response.json() as {
    readonly code: string;
    readonly detail: string;
  };
  assertEquals(body.code, "reauthentication_required");
  assert(/incorrect/i.test(body.detail), "and says the password was wrong");
  assertEquals(response.headers.getSetCookie(), [], "the cookie is untouched");
});

Deno.test("[REL-137] a throttled password answers 429 with when to come back", async () => {
  const response = await post(
    guarded(
      resolved(false),
      { retryAfterSeconds: 42, status: "rate-limited" },
      [],
      "guess",
    ),
  );
  assertStatus(response, 429);
  assertEquals(response.headers.get("retry-after"), "42");
  const body = await response.json() as { readonly code: string };
  assertEquals(body.code, "authentication_rate_limited");
});

Deno.test("[REL-137] a session that ended meanwhile is a 401, distinct from reauthentication", async () => {
  const response = await post(
    guarded(resolved(false), { status: "session-ended" }, [], "pw"),
  );
  assertStatus(response, 401);
  const body = await response.json() as { readonly code: string };
  assertEquals(body.code, "session_invalid");
});

Deno.test("[REL-137] nobody signed in is a 401, and an outage is a 503 that leaks nothing", async () => {
  const anonymous = await post(guarded(undefined, { status: "invalid" }));
  assertStatus(anonymous, 401);
  const outage = await post(
    guarded(resolved(false), "throws", [], "pw"),
  );
  assertStatus(outage, 503);
  const body = await outage.text();
  assert(!body.includes("private database detail"), "no adapter detail");
});
