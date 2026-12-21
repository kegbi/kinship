import { assert, assertEquals } from "../../packages/backend/testing/assert.ts";
import { type Plan, planVerification } from "./verify.ts";

const ALWAYS = [
  "unit suites",
  "types",
  "generated contracts",
  "module boundaries",
  "formatting",
  "lint",
];
const WEB = ["web suites", "web types and build", "web lint"];

const names = (plan: Plan) => plan.run.map((step) => step.name);

function commandOf(plan: Plan, name: string): string {
  const step = plan.run.find((candidate) => candidate.name === name);
  assert(step, `${name} does not run`);
  return step.commands.map((command) => command.join(" ")).join(" && ");
}

Deno.test("a change runs what it can reach and names what it leaves to CI", () => {
  const cases: readonly (readonly [string, readonly string[]])[] = [
    ["docs/product/README.md", ALWAYS],
    ["apps/web/src/pages/app/index.astro", [...WEB, ...ALWAYS]],
    // The web is typed by the contracts, and the API validates with them.
    [
      "packages/contracts/schemas/people.ts",
      ["database suites", ...WEB, ...ALWAYS],
    ],
    [
      "packages/backend/modules/gifts/application/manage_gifts.ts",
      ["database suites", ...ALWAYS],
    ],
    // A unit suite reaches no database.
    [
      "packages/backend/modules/gifts/application/manage_gifts_test.ts",
      ALWAYS,
    ],
    ["gateway/nginx.conf", ["container suites", ...ALWAYS]],
    // The database suites start the server that this file describes.
    ["compose.yaml", ["database suites", "container suites", ...ALWAYS]],
    [
      "personal-crm-schema/v16/personal_crm_schema_v16.sql",
      ["database suites", "schema harness", ...ALWAYS],
    ],
  ];
  for (const [path, expected] of cases) {
    const plan = planVerification([path]);
    assertEquals([path, ...names(plan)], [path, ...expected]);
    const reported = [...names(plan), ...plan.leftOut.map(({ name }) => name)];
    for (const step of names(planVerification([], true))) {
      assert(reported.includes(step), `${path}: ${step} goes unmentioned`);
    }
  }
});

Deno.test("the slow database suites run when they have a reason to, and are named when they do not", () => {
  const upgrades = "tests/integration/migrations_postgres_test.ts";
  const timed = "tests/integration/people_directory_capacity_postgres_test.ts";
  const backend = "packages/http-kit/session.ts";
  const cases: readonly (readonly [readonly string[], readonly string[]])[] = [
    [[backend], [upgrades, timed]],
    [[backend, "tools/migrations/baseline.ts"], [timed]],
    // An edited suite always runs, whatever else changed.
    [[backend, upgrades], [timed]],
    [[backend, timed], [upgrades]],
  ];
  for (const [changed, expected] of cases) {
    const plan = planVerification(changed);
    assertEquals(
      commandOf(plan, "database suites").split(" ")
        .filter((argument) => argument.startsWith("--except=")),
      expected.map((suite) => `--except=${suite}`),
    );
    assertEquals(
      plan.leftOut.filter(({ name }) =>
        ["schema upgrades", "timed suite"].includes(name)
      ).length,
      expected.length,
    );
  }
  assertEquals(
    commandOf(planVerification([timed]), "database suites"),
    `deno task test:integration ${timed}`,
  );
});
