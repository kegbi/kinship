import { TEST_SESSION } from "../../../../testing/fixtures.ts";
import { createExportRoutes } from "./exports.ts";
import type { ExportManagement, ExportManifest } from "../../public.ts";
import { assert, assertStatus } from "../../../../testing/assert.ts";
import type { ReauthenticationResult } from "../../../../../http-kit/reauthentication.ts";

const exportId = "00000000-0000-4000-8000-000000000004";
const personId = "00000000-0000-4000-8000-000000000006";
const manifest: ExportManifest = {
  attachments: { count: 0, items: [], sha256: "a".repeat(64) },
  limitations: [],
  profile: "monica-json",
  rows: { people: { count: 1, sha256: "b".repeat(64) } },
  version: 1,
};
const summary = {
  completedAt: "2026-08-23T10:00:00.000Z",
  createdAt: "2026-08-23T10:00:00.000Z",
  expiresAt: "2026-08-30T10:00:00.000Z",
  exportId,
  format: "json" as const,
  manifest,
  status: "completed" as const,
};

function management(): ExportManagement {
  return {
    createDownload: () =>
      Promise.resolve({
        expiresAt: "2026-08-23T10:05:00.000Z",
        href: `/api/v1/exports/${exportId}/download?token=secret`,
        status: "ready",
      }),
    createWorkspace: (actor) =>
      Promise.resolve(
        actor.role === "member" ? { status: "forbidden" } : summary,
      ),
    download: (_actor, _id, token) =>
      Promise.resolve(
        token === "secret"
          ? {
            bytes: new TextEncoder().encode("{}"),
            filename: "kinship.json",
            mimeType: "application/json",
            status: "ready",
          }
          : { status: "expired" },
      ),
    exportVCard: () =>
      Promise.resolve({
        bytes: new TextEncoder().encode("BEGIN:VCARD\r\nEND:VCARD\r\n"),
        filename: "Ada.vcf",
        mimeType: "text/vcard; charset=utf-8",
        status: "ready",
      }),
    exportVCards: (_actor, personIds) =>
      Promise.resolve({
        bytes: new TextEncoder().encode(
          "BEGIN:VCARD\r\nFN:Ada\r\nEND:VCARD\r\n",
        ),
        filename: "kinship-people-1.vcf",
        mimeType: "text/vcard; charset=utf-8",
        skipped: personIds.length - 1,
        status: "ready",
      }),
    list: (actor) =>
      Promise.resolve(
        actor.role === "member"
          ? { status: "forbidden" }
          : { exports: [summary], status: "ready" },
      ),
  };
}

function app(
  role: "admin" | "member" = "admin",
  exports: ExportManagement = management(),
  grace: {
    readonly reauthenticate?: (password: string) => ReauthenticationResult;
    readonly recentlyAuthenticated?: boolean;
  } = {},
) {
  return createExportRoutes({
    browserSecurity: { origin: "http://localhost", secureCookie: false },
    exports,
    protectedSessions: {
      reauthenticate: (command) =>
        Promise.resolve(
          grace.reauthenticate?.(command.password) ?? { status: "invalid" },
        ),
      resolve: () =>
        Promise.resolve({
          session: {
            ...TEST_SESSION,
            recentlyAuthenticated: grace.recentlyAuthenticated ?? true,
          },
          accessibleWorkspaces: [],
          memberId: crypto.randomUUID(),
          role,
          userId: crypto.randomUUID(),
          workspaceId: crypto.randomUUID(),
          workspaceName: "Export",
        }),
    },
  });
}
function request(
  target: ReturnType<typeof app>,
  path: string,
  method = "GET",
  origin = "http://localhost",
) {
  return target.request(`http://localhost${path}`, {
    headers: { cookie: "kinship_session=valid", origin },
    method,
  });
}

Deno.test("[EXPORT-001] export HTTP creates history and short-lived downloads", async () => {
  const target = app();
  assert(
    (await request(target, "/api/v1/exports", "GET")).status === 200,
    "history available",
  );
  assert(
    (await request(target, "/api/v1/exports", "POST")).status === 201,
    "export created",
  );
  assert(
    (await request(target, `/api/v1/exports/${exportId}/downloads`, "POST"))
      .status === 201,
    "download issued",
  );
  const download = await request(
    target,
    `/api/v1/exports/${exportId}/download?token=secret`,
  );
  assertStatus(download, 200, "download succeeds");
  assert(
    download.headers.get("content-disposition")?.includes("kinship.json"),
    "safe attachment response",
  );
  assert(
    (await request(target, `/api/v1/exports/${exportId}/download?token=stale`))
      .status === 410,
    "expired reference rejected",
  );
});

/** A workspace export request, with or without a password in its body. */
function exportWithPassword(
  target: ReturnType<typeof app>,
  body: Record<string, unknown>,
) {
  return target.request("http://localhost/api/v1/exports", {
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      cookie: "kinship_session=old-token",
      origin: "http://localhost",
    },
    method: "POST",
  });
}

Deno.test("[REL-137] exporting workspace data past the grace needs the password, and creates nothing without it", async () => {
  const created = { count: 0 };
  const createdCount = () => created.count;
  const counting: ExportManagement = {
    ...management(),
    createWorkspace: () => {
      created.count += 1;
      return Promise.resolve(summary);
    },
  };
  const stale = app("admin", counting, {
    recentlyAuthenticated: false,
    reauthenticate: (password) =>
      password === "correct"
        ? {
          expiresAt: new Date(Date.now() + 3_600_000),
          sessionToken: "rotated-token",
          status: "rotated",
        }
        : { status: "invalid" },
  });
  const asked = await exportWithPassword(stale, { format: "json" });
  assertStatus(asked, 403, "no password asks for one");
  assert(
    (await asked.json() as { code: string }).code ===
      "reauthentication_required",
    "with the stable problem type",
  );
  const wrong = await exportWithPassword(stale, { password: "wrong" });
  assertStatus(wrong, 403, "a wrong password is refused");
  assert(
    createdCount() === 0,
    "nothing was exported without a verified password",
  );

  const right = await exportWithPassword(stale, { password: "correct" });
  assertStatus(right, 201, "the right password exports");
  assert(createdCount() === 1, "once");
  assert(
    (right.headers.getSetCookie()[0] ?? "").startsWith(
      "kinship_session=rotated-token;",
    ),
    "and the session is rotated",
  );
});

Deno.test("[REL-137] a member past the grace is refused for their role before any password is asked", async () => {
  const asked: string[] = [];
  const member = app("member", management(), {
    recentlyAuthenticated: false,
    reauthenticate: (password) => {
      asked.push(password);
      return { status: "invalid" };
    },
  });
  const response = await exportWithPassword(member, { password: "guess" });
  assertStatus(response, 403, "the role is refused");
  assert(
    asked.length === 0,
    "no password was checked for a role that may not export",
  );
  assert(
    (await response.json() as { code: string }).code !==
      "reauthentication_required",
    "and the refusal is about the role, not the password",
  );
});

Deno.test("[REL-137] exporting inside the grace needs no password", async () => {
  const fresh = app("admin", management(), { recentlyAuthenticated: true });
  const response = await exportWithPassword(fresh, { format: "json" });
  assertStatus(response, 201);
  assert(response.headers.getSetCookie().length === 0, "no cookie moved");
});

Deno.test("[EXPORT-001] export HTTP enforces scope while allowing member vCard", async () => {
  const member = app("member");
  assert(
    (await request(member, "/api/v1/exports")).status === 403,
    "member history rejected",
  );
  assert(
    (await request(member, "/api/v1/exports", "POST")).status === 403,
    "member workspace export rejected",
  );
  assert(
    (await request(member, `/api/v1/people/${personId}/vcard`)).status === 200,
    "member vCard allowed",
  );
  assert(
    (await request(app(), "/api/v1/exports", "POST", "http://evil.test"))
      .status === 403,
    "origin enforced",
  );
  assert(
    (await app().request("http://localhost/api/v1/exports")).status === 401,
    "session enforced",
  );
  assert(
    (await request(app(), "/api/v1/exports/not-a-uuid/downloads", "POST"))
      .status === 404,
    "malformed id concealed",
  );
});

Deno.test("[EXPORT-001] export HTTP maps concealed, expired, and unavailable states", async () => {
  const defaults = management();
  const unavailable = app("admin", {
    ...defaults,
    list: () => Promise.resolve({ status: "unavailable" } as never),
  });
  assert(
    (await request(unavailable, "/api/v1/exports")).status === 503,
    "history failure mapped",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        createWorkspace: () => Promise.resolve({ status: "unavailable" }),
      }),
      "/api/v1/exports",
      "POST",
    )).status === 503,
    "creation failure mapped",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        createWorkspace: () => Promise.resolve({ status: "too-large" }),
      }),
      "/api/v1/exports",
      "POST",
    )).status === 413,
    "oversized export mapped",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        createDownload: () => Promise.resolve({ status: "not-found" }),
      }),
      `/api/v1/exports/${exportId}/downloads`,
      "POST",
    )).status === 404,
    "missing download concealed",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        createDownload: () =>
          Promise.resolve({ status: "unavailable" } as never),
      }),
      `/api/v1/exports/${exportId}/downloads`,
      "POST",
    )).status === 503,
    "reference failure mapped",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        download: () => Promise.resolve({ status: "not-found" }),
      }),
      `/api/v1/exports/${exportId}/download?token=x`,
    )).status === 404,
    "missing artifact concealed",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        download: () => Promise.resolve({ status: "unavailable" }),
      }),
      `/api/v1/exports/${exportId}/download?token=x`,
    )).status === 503,
    "artifact failure mapped",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        exportVCard: () => Promise.resolve({ status: "not-found" }),
      }),
      `/api/v1/people/${personId}/vcard`,
    )).status === 404,
    "missing vCard concealed",
  );
  assert(
    (await request(
      app("admin", {
        ...defaults,
        exportVCard: () => Promise.resolve({ status: "unavailable" } as never),
      }),
      `/api/v1/people/${personId}/vcard`,
    )).status === 503,
    "vCard failure mapped",
  );
  assert(
    (await request(app(), `/api/v1/exports/${exportId}/download`)).status ===
      404,
    "missing token concealed",
  );
  assert(
    (await request(app(), "/api/v1/people/not-a-uuid/vcard")).status === 404,
    "malformed person concealed",
  );
  assert(
    (await request(
      app(),
      `/api/v1/people/${personId}/vcard?workspaceId=not-a-uuid`,
    )).status === 404,
    "malformed workspace selection concealed",
  );
  assert(
    (await request(
      app(),
      `/api/v1/exports/${exportId}/downloads`,
      "POST",
      "http://evil.test",
    )).status === 403,
    "download mint origin enforced",
  );
});

Deno.test("[GAP-020] every export route names its own outage and needs a session", async () => {
  const offline = () => Promise.reject(new Error("offline"));
  const target = app("admin", {
    createDownload: offline,
    createWorkspace: offline,
    download: offline,
    exportVCard: offline,
    list: offline,
  } as unknown as ExportManagement);
  const routes = [
    {
      detail: "Export history could not be loaded.",
      method: "GET",
      path: "/api/v1/exports",
    },
    {
      detail: "The export artifact could not be completed.",
      method: "POST",
      path: "/api/v1/exports",
    },
    {
      detail: "A download reference could not be issued.",
      method: "POST",
      path: `/api/v1/exports/${exportId}/downloads`,
    },
    {
      detail: "The export artifact could not be read.",
      method: "GET",
      path: `/api/v1/exports/${exportId}/download?token=secret`,
    },
    {
      detail: "This person could not be exported right now.",
      method: "GET",
      path: `/api/v1/people/${personId}/vcard`,
    },
  ];

  for (const route of routes) {
    const outage = await request(target, route.path, route.method);
    const anonymous = await target.request(`http://localhost${route.path}`, {
      headers: { origin: "http://localhost" },
      method: route.method,
    });
    assertStatus(outage, 503, `${route.path} reports its own outage`);
    assert(
      ((await outage.json()) as { readonly detail: string }).detail ===
        route.detail,
      `${route.path} says what did not happen`,
    );
    assertStatus(anonymous, 401, `${route.path} needs a session`);
  }
});

Deno.test("[EXPORT-002] export HTTP asks for the format the body names", async () => {
  const asked: string[] = [];
  const exports = management();
  const target = app("admin", {
    ...exports,
    createWorkspace: (actor, format) => {
      asked.push(format ?? "(none)");
      return exports.createWorkspace(actor, format);
    },
  });
  const post = (body: string) =>
    target.request("http://localhost/api/v1/exports", {
      body,
      headers: {
        "content-type": "application/json",
        cookie: "kinship_session=valid",
        origin: "http://localhost",
      },
      method: "POST",
    });
  assertStatus(await post(JSON.stringify({ format: "csv" })), 201, "csv");
  assertStatus(await post(JSON.stringify({ format: "vcard" })), 201, "vcard");
  assertStatus(await post(JSON.stringify({})), 201, "no format");
  assertStatus(await post(""), 201, "no body");
  assert(asked.join() === "csv,vcard,json,json", asked.join());
  for (const body of [JSON.stringify({ format: "sql" }), "{", "[]"]) {
    const refused = await post(body);
    assertStatus(refused, 400, body);
    assert(
      (await refused.json() as { code: string }).code ===
        "export_format_invalid",
      "the refusal names the format",
    );
  }
  assert(asked.length === 4, "a refused format never reaches the use case");
});

Deno.test("[PEOPLE-009] the selection vCard is one download that counts who was skipped", async () => {
  const other = "00000000-0000-4000-8000-000000000007";
  const post = (
    target: ReturnType<typeof app>,
    body: unknown,
    origin = "http://localhost",
  ) =>
    target.request("http://localhost/api/v1/people/bulk/vcard", {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        cookie: "kinship_session=valid",
        origin,
      },
      method: "POST",
    });
  const download = await post(app("member"), { personIds: [personId, other] });
  assertStatus(download, 200, "a member downloads the selection");
  assert(
    download.headers.get("content-type") === "text/vcard; charset=utf-8" &&
      download.headers.get("cache-control") === "private, no-store" &&
      // The gateway adds the one nosniff (SECA-13).
      download.headers.get("x-content-type-options") === null &&
      download.headers.get("content-disposition")?.includes(
          "kinship-people-1.vcf",
        ) === true,
    "the single card's download headers",
  );
  assert(download.headers.get("x-skipped-count") === "1", "skipped count");
  assert((await download.text()).includes("FN:Ada"), "the cards");
  for (
    const body of [
      { personIds: [] },
      { personIds: [personId, personId] },
      { personIds: ["nobody"] },
      {
        personIds: Array.from(
          { length: 101 },
          (_, index) =>
            `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        ),
      },
    ]
  ) {
    assertStatus(await post(app(), body), 400, "a bad selection is refused");
  }
  assertStatus(
    await post(app(), { personIds: [personId] }, "http://evil.test"),
    403,
    "origin enforced",
  );
  for (
    const [status, expected] of [
      ["forbidden", 403],
      ["not-found", 404],
      ["unavailable", 503],
    ] as const
  ) {
    const target = app("admin", {
      ...management(),
      exportVCards: () => Promise.resolve({ status } as never),
    });
    assertStatus(
      await post(target, { personIds: [personId] }),
      expected,
      `${status} maps`,
    );
  }
  const offline = app("admin", {
    ...management(),
    exportVCards: () => Promise.reject(new Error("offline")),
  });
  assertStatus(await post(offline, { personIds: [personId] }), 503, "outage");
});
