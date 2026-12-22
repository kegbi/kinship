import {
  type AdministeredSettings,
  createSettingsOverview,
  type MemberSettings,
} from "../public.ts";
import { assertEquals } from "../../../testing/assert.ts";
import { fixedClock } from "../../../testing/fakes.ts";
import * as fixtures from "../../../testing/fixtures.ts";

const ACCOUNT = {
  email: "ada@example.test",
  name: "Ada Lovelace",
  sessions: 2,
};

const EVERY_MEMBERS: MemberSettings = {
  preferences: { locale: "en", timezone: "UTC", measurementSystem: "metric" },
  workspace: { name: "Circle", defaultReminderTime: "12:00", timezone: "UTC" },
  lists: { contactMethodTypes: 10, relationshipTypes: 29, tags: 3 },
};

const ADMINISTERED: AdministeredSettings = {
  members: { active: 2, invited: 1 },
  files: { count: 4, bytes: 4096 },
  lastExportAt: "2026-11-02T08:30:00.000000Z",
  apiTokens: 1,
};

/** The use case over fixed answers, and which of them it asked for. */
function overviewFor(standing: "active" | "revoked" = "active") {
  const asked: string[] = [];
  const answer = <Value>(name: string, value: Value) => (): Promise<Value> => {
    asked.push(name);
    return Promise.resolve(value);
  };
  const overview = createSettingsOverview({
    accounts: { readOverview: answer("account", ACCOUNT) },
    actors: { revalidate: () => Promise.resolve(standing) },
    clock: fixedClock("2026-12-22T10:00:00.000Z"),
    repository: {
      readAdministered: answer("administered", ADMINISTERED),
      readMember: answer("member", EVERY_MEMBERS),
    },
    transaction: { run: (work) => work({ opaque: undefined }) },
  });
  return { asked, overview };
}

Deno.test("[AUTH-004] the overview reads what only owners and admins manage for them alone", async () => {
  for (const role of ["owner", "admin", "member"] as const) {
    const { asked, overview } = overviewFor();
    const manages = role !== "member";
    assertEquals(
      await overview.get(fixtures.actor({ role })),
      {
        status: "ready",
        profile: { name: ACCOUNT.name, email: ACCOUNT.email },
        preferences: EVERY_MEMBERS.preferences,
        sessions: ACCOUNT.sessions,
        workspace: EVERY_MEMBERS.workspace,
        lists: EVERY_MEMBERS.lists,
        ...(manages ? ADMINISTERED : {}),
      },
      role,
    );
    assertEquals(asked.includes("administered"), manages, role);
  }
});

Deno.test("[AUTH-004] a member who left the workspace is told nothing about it", async () => {
  const { asked, overview } = overviewFor("revoked");
  assertEquals(await overview.get(fixtures.actor()), { status: "forbidden" });
  assertEquals(asked, []);
});
