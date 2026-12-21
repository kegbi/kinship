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
    [
      "personal-crm-schema/v16/personal_crm_schema_v16.sql",
      ["database suites", "schema harness", ...ALWAYS],
    ],
  ];
  for (const [path, expected] of cases) {
    const plan = planVerification([path]);
    assertEquals([path, ...names(plan)], [path, ...expected]);
    assertEquals(
      plan.leftOut.every(({ why }) => why.length > 0) &&
        plan.leftOut.length + plan.run.length,
      names(planVerification([], true)).length,
    );
  }
});

Deno.test("only a schema change runs the upgrades, and a lone suite runs alone", () => {
  const backend = planVerification(["packages/http-kit/session.ts"]);
  assert(
    commandOf(backend, "database suites").includes("migrations_postgres_test"),
    "an ordinary change leaves the upgrades out",
  );
  const migration = planVerification(["tools/migrations/baseline.ts"]);
  assert(
    !commandOf(migration, "database suites").includes(
      "migrations_postgres_test",
    ),
    "a migration change runs them",
  );
  const suite = "tests/integration/gifts_postgres_test.ts";
  assertEquals(
    commandOf(planVerification([suite]), "database suites"),
    `deno task test:integration ${suite}`,
  );
});
