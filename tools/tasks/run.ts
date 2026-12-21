/**
 * The repository task runner. `deno.json` keeps one stable verb per gate, each
 * delegates here, and `tools/tasks/manifest.ts` says what a verb covers.
 *
 *   verify [--base=<ref>] [--all] [--again]
 *                         everything this change can have broken (verify.ts)
 *   check                 module boundaries, `deno check` and `astro check`
 *   architecture          the module boundaries alone
 *   unit [path...]        the suites that need no container; a path is a file
 *                         or a folder, in the backend or in `apps/web`
 *   integration [name...] [--except=<name>] [--shard=1/2]
 *                         the suites that need Docker; a name is any part of a
 *                         suite's path
 *   coverage              every suite, against the coverage floor
 *   build                 the web build and the checks on what it ships
 *   all                   unit, integration and build
 *   ops <script>          an operator script
 *   schema-types [--check]
 *                         the generated Kysely types
 */

import { withDisposablePostgres } from "../postgres_gate.ts";
import {
  ARCHITECTURE_CHECKER,
  BUILD_OUTPUT_SUITE,
  CHECK_ROOTS,
  CONTAINER_SUITES,
  COVERAGE_EXCLUDE,
  COVERAGE_FLOOR,
  COVERAGE_INCLUDE,
  DATABASE_SUITES,
  INTEGRATION_PERMISSIONS,
  MIGRATION_SUITE,
  NOT_UNIT,
  OPERATOR_SCRIPTS,
  permissionFlags,
  TIMED_SUITE,
  UNIT_PERMISSIONS,
  UNIT_ROOTS,
} from "./manifest.ts";
import { runPool } from "./pool.ts";
import { verify } from "./verify.ts";

const ROOT = new URL("../../", import.meta.url);

class TaskFailure extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
  }
}

// --- Running commands ----------------------------------------------------

/** Copies a child's output line by line, each line behind its name. */
async function copyLines(
  source: ReadableStream<Uint8Array>,
  name: string,
): Promise<void> {
  let rest = "";
  for await (const chunk of source.pipeThrough(new TextDecoderStream())) {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) console.log(`[${name}] ${line}`);
  }
  if (rest.length > 0) console.log(`[${name}] ${rest}`);
}

/**
 * Runs one command. With a `name`, which a command running beside others has,
 * its output is copied behind it, so each stays readable.
 */
async function execute(
  executable: string,
  args: readonly string[],
  environment: Readonly<Record<string, string>> = {},
  name?: string,
): Promise<void> {
  const label = `${executable} ${args.join(" ")}`;
  console.log(`\n> ${name === undefined ? "" : `[${name}] `}${label}\n`);
  const options = { args: [...args], cwd: ROOT, env: { ...environment } };
  let status: Deno.CommandStatus;
  if (name === undefined) {
    status = await new Deno.Command(executable, {
      ...options,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    }).spawn().status;
  } else {
    const child = new Deno.Command(executable, {
      ...options,
      stdin: "null",
      stdout: "piped",
      stderr: "piped",
    }).spawn();
    [status] = await Promise.all([
      child.status,
      copyLines(child.stdout, name),
      copyLines(child.stderr, name),
    ]);
  }
  if (!status.success) {
    throw new TaskFailure(status.code || 1, `${label} exited ${status.code}`);
  }
}

function deno(
  args: readonly string[],
  environment: Readonly<Record<string, string>> = {},
  name?: string,
): Promise<void> {
  return execute(
    "deno",
    args,
    { DENO_NO_PACKAGE_JSON: "1", ...environment },
    name,
  );
}

function pnpm(args: readonly string[], name?: string): Promise<void> {
  return execute("pnpm", args, {}, name);
}

// --- Static checks -------------------------------------------------------

function runArchitecture(name?: string): Promise<void> {
  return deno(["run", "--allow-read", ARCHITECTURE_CHECKER], {}, name);
}

/** All of them, side by side: together they take as long as the slowest. */
async function runCheck(): Promise<void> {
  await runPool([
    () => pnpm(["exec", "astro", "check", "--root", "apps/web"], "astro"),
    () => deno(["check", ...CHECK_ROOTS], {}, "deno"),
    () => runArchitecture("boundaries"),
  ], 3);
}

// --- Unit suites ---------------------------------------------------------

/** Files run side by side; more isolates than this only cost memory. */
const TEST_JOBS = {
  DENO_JOBS: String(Math.min(8, navigator.hardwareConcurrency)),
};

/** What a `deno test` run carries. Types are `check`'s job alone. */
const TEST = ["test", "--no-check", "--parallel"] as const;

/** The `deno test` arguments for the unit suites in `paths`. */
function unitArguments(paths: readonly string[], coverage?: string): string[] {
  const named = paths.every((path) => path.endsWith("_test.ts"));
  return [
    ...TEST,
    // A line per test is worth reading for a few files, not for thousands.
    ...(named ? [] : ["--reporter=dot"]),
    ...permissionFlags(UNIT_PERMISSIONS),
    ...collecting(coverage),
    // As globs: Deno applies a plain path to the first of several roots alone.
    `--ignore=${NOT_UNIT.map((path) => `**/${path}`).join(",")}`,
    ...paths,
  ];
}

async function runUnit(args: readonly string[]): Promise<void> {
  const paths = args.map((path) => path.replaceAll("\\", "/"));
  const misplaced = paths.find((path) => NOT_UNIT.includes(path));
  if (misplaced !== undefined) {
    throw new TaskFailure(1, `${misplaced} is not a unit suite.`);
  }
  const web = paths.filter((path) => path.startsWith("apps/web"));
  const backend = paths.length === 0
    ? UNIT_ROOTS
    : paths.filter((path) => !path.startsWith("apps/web"));
  if (backend.length > 0) await deno(unitArguments(backend), TEST_JOBS);
  if (paths.length === 0) {
    await pnpm(["exec", "vitest", "run", "--reporter=dot"]);
  } else if (web.length > 0) {
    await pnpm(["exec", "vitest", "run", ...web]);
  }
}

// --- Suites that need Docker ---------------------------------------------

const isDatabaseSuite = (suite: string) =>
  suite.startsWith(`${DATABASE_SUITES}/`);

/**
 * Every suite `integration` can run, the PostgreSQL ones first, and those with
 * the longest first: started last, one would have the others wait for it.
 */
async function integrationSuites(): Promise<string[]> {
  const suites: { readonly path: string; readonly size: number }[] = [];
  for await (const { name } of Deno.readDir(new URL(DATABASE_SUITES, ROOT))) {
    if (!name.endsWith("_test.ts")) continue;
    const path = `${DATABASE_SUITES}/${name}`;
    // A suite's size says roughly how long it runs, except for one.
    const { size } = await Deno.stat(new URL(path, ROOT));
    suites.push({ path, size: path === MIGRATION_SUITE ? Infinity : size });
  }
  suites.sort((a, b) => b.size - a.size);
  return [...suites.map((suite) => suite.path), ...CONTAINER_SUITES];
}

/**
 * Runs PostgreSQL suites on one disposable server. Each copies the migrated
 * database for itself (tests/support/database.ts), so they run side by side.
 */
async function runDatabaseSuites(
  suites: readonly string[],
  coverage?: string,
): Promise<void> {
  const test = (paths: readonly string[], jobs: Record<string, string>) =>
    deno([
      ...TEST,
      ...(suites.length > 1 ? ["--reporter=dot"] : []),
      ...permissionFlags(INTEGRATION_PERMISSIONS),
      ...collecting(coverage),
      ...paths,
    ], jobs);
  await withDisposablePostgres(async (environment) => {
    // The server holds exactly the canonical DDL, so the committed Kysely types
    // must match it.
    await deno(databaseTypesArguments(true), environment);
    const together = suites.filter((suite) => suite !== TIMED_SUITE);
    if (together.length > 0) {
      await test(together, { ...environment, ...TEST_JOBS });
    }
    if (suites.includes(TIMED_SUITE)) await test([TIMED_SUITE], environment);
  });
}

async function runIntegration(args: readonly string[]): Promise<void> {
  const names = args.filter((argument) => !argument.startsWith("--"))
    .map((name) => name.replaceAll("\\", "/"));
  const except = flagValues(args, "--except");
  let suites = (await integrationSuites()).filter((suite) =>
    (names.length === 0 || names.some((name) => suite.includes(name))) &&
    !except.some((name) => suite.includes(name))
  );
  const shard = flagValues(args, "--shard")[0];
  if (shard !== undefined) {
    const [index = 0, count = 0] = shard.split("/").map(Number);
    if (!(index >= 1 && index <= count)) {
      throw new TaskFailure(1, `--shard=${shard} is not one of its shards.`);
    }
    // Dealt out in turn from the longest, so the shards take about as long.
    suites = suites.filter((_, position) => position % count === index - 1);
  }
  if (suites.length === 0) {
    throw new TaskFailure(1, `No integration suite matches ${args.join(" ")}.`);
  }
  const database = suites.filter(isDatabaseSuite);
  if (database.length > 0) await runDatabaseSuites(database);
  const containers = suites.filter((suite) => !isDatabaseSuite(suite));
  if (containers.length > 0) {
    await deno(
      [...TEST, ...permissionFlags(INTEGRATION_PERMISSIONS), ...containers],
      TEST_JOBS,
    );
  }
}

// --- Coverage ------------------------------------------------------------

function collecting(directory: string | undefined): string[] {
  return directory === undefined
    ? []
    : ["--clean", `--coverage=${directory}`, "--coverage-raw-data-only"];
}

/** Every backend suite once, then one figure for all of them. */
async function runBackendCoverage(): Promise<void> {
  const [unit, database] = [".coverage/unit", ".coverage/database"];
  await deno(unitArguments(UNIT_ROOTS, unit), TEST_JOBS);
  // Collecting would falsify the timed suite, which covers nothing new.
  await runDatabaseSuites(
    (await integrationSuites())
      .filter((suite) => isDatabaseSuite(suite) && suite !== TIMED_SUITE),
    database,
  );
  await deno([
    "coverage",
    ...COVERAGE_INCLUDE.map((path) => `--include=${path}`),
    ...COVERAGE_EXCLUDE.map((pattern) => `--exclude=${pattern}`),
    `--threshold=${COVERAGE_FLOOR}`,
    unit,
    database,
  ]);
}

/** The backend and the web side by side, each against the floor. */
async function runCoverage(): Promise<void> {
  await runPool([
    runBackendCoverage,
    () =>
      pnpm(["exec", "vitest", "run", "--coverage", "--reporter=dot"], "web"),
  ], 2);
}

// --- Build, schema types, operator scripts -------------------------------

async function runBuild(): Promise<void> {
  await pnpm(["exec", "astro", "build", "--root", "apps/web"]);
  // What the build ships: no React on public pages, and each page's bytes.
  await deno([
    "test",
    "--no-check",
    "--allow-read",
    "--reporter=dot",
    BUILD_OUTPUT_SUITE,
  ]);
}

/** The generated Kysely types, beside the platform adapter that uses them. */
const DATABASE_TYPES_DIRECTORY = "packages/backend/platform/postgres/generated";

/**
 * Derives the generated Kysely types from `environment.DATABASE_URL`, a
 * database the gate has just migrated, or with `check` compares them
 * byte-for-byte with the committed file and fails on any difference.
 */
export function databaseTypesArguments(check: boolean): string[] {
  return [
    "run",
    // The generator's dependencies read their colour and TypeScript switches
    // from the environment as they load, as `contracts:check`'s do.
    "--allow-env",
    "--allow-net=127.0.0.1",
    `--allow-read=${DATABASE_TYPES_DIRECTORY}`,
    ...(check ? [] : [`--allow-write=${DATABASE_TYPES_DIRECTORY}`]),
    "tools/schema/database_types.ts",
    ...(check ? ["--check"] : []),
  ];
}

async function runSchemaTypes(check: boolean): Promise<void> {
  await withDisposablePostgres((environment) =>
    deno(databaseTypesArguments(check), environment)
  );
}

async function runOperator(args: readonly string[]): Promise<void> {
  const [id, ...forwarded] = args;
  const script = OPERATOR_SCRIPTS.find((candidate) => candidate.id === id);
  if (!script) {
    throw new TaskFailure(
      1,
      `Unknown operator script ${id ?? "(none)"}. Known scripts: ${
        OPERATOR_SCRIPTS.map((candidate) => candidate.id).join(", ")
      }`,
    );
  }
  await deno([
    "run",
    ...permissionFlags(script.permissions),
    script.script,
    ...forwarded,
  ]);
}

// --- Verbs ---------------------------------------------------------------

function flagValues(args: readonly string[], name: string): string[] {
  return args.filter((argument) => argument.startsWith(`${name}=`))
    .map((argument) => argument.slice(name.length + 1));
}

const VERBS: Readonly<
  Record<string, (args: readonly string[]) => Promise<void>>
> = {
  all: async () => {
    await runUnit([]);
    await runIntegration([]);
    await runBuild();
  },
  architecture: () => runArchitecture(),
  build: runBuild,
  check: runCheck,
  coverage: runCoverage,
  integration: runIntegration,
  ops: runOperator,
  "schema-types": (args) => runSchemaTypes(args.includes("--check")),
  unit: runUnit,
  verify: async (args) => {
    const passed = await verify({
      again: args.includes("--again"),
      all: args.includes("--all"),
      base: flagValues(args, "--base")[0],
    });
    if (!passed) throw new TaskFailure(1, "Verification failed.");
  },
};

if (import.meta.main) {
  const [verb = "(none)", ...args] = Deno.args;
  try {
    const run = VERBS[verb];
    if (!run) {
      throw new TaskFailure(
        1,
        `Unknown verb ${verb}. Use ${Object.keys(VERBS).join(", ")}.`,
      );
    }
    await run(args);
  } catch (error) {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    Deno.exit(error instanceof TaskFailure ? error.code : 1);
  }
}
