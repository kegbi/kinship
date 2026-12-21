/**
 * `deno task verify`: what the current change can have broken, side by side.
 *
 * The static checks and the unit suites take seconds, so they always run
 * whole. What concerns only the web, or needs Docker, runs when a changed file
 * can reach it, and the report names what was left out. CI runs all of it.
 *
 * A step that passed is remembered for exactly the files it saw, so the
 * pre-push hook does not repeat a `verify` you just ran.
 */

import {
  CHECK_ROOTS,
  CONTAINER_SUITES,
  DATABASE_SUITES,
  MIGRATION_SUITE,
  TIMED_SUITE,
  UNIT_ROOTS,
} from "./manifest.ts";
import { runPool } from "./pool.ts";

const ROOT = new URL("../../", import.meta.url);

/** Logs, the scratch Git index, and what has passed. Git ignores it. */
const RECORDS = ".artifacts/verify";

type Command = readonly [executable: string, ...args: string[]];

export interface Step {
  readonly name: string;
  /** Run one after another; the first failure ends the step. */
  readonly commands: readonly Command[];
}

export interface Plan {
  readonly run: readonly Step[];
  readonly leftOut: readonly { readonly name: string; readonly why: string }[];
}

// --- What a change reaches -----------------------------------------------

const isSuite = (path: string) => /(?:_test|\.test)\.tsx?$/.test(path);

/** The web, the contracts it is typed by, and what its suites and tools read. */
const reachesWeb = (path: string) =>
  /^(?:apps\/web|packages\/contracts)\//.test(path) ||
  [
    "docs/product/page-catalog.yaml",
    "eslint.config.js",
    "gateway/security_headers.conf",
    "package.json",
    "pnpm-lock.yaml",
    "tools/web_build_output_test.ts",
    "vitest.config.ts",
  ].includes(path);

/** Backend code, the schema, and what starts the server and the suites. */
const reachesDatabase = (path: string) =>
  !isSuite(path) && (
    /^(?:apps\/(?:api|worker)|packages|personal-crm-schema|tests\/support|tools\/(?:migrations|schema))\/.+\.(?:ts|sql)$/
      .test(path) ||
    (path.startsWith(`${DATABASE_SUITES}/`)) ||
    [
      "compose.postgres-test.yaml",
      "compose.test.yaml",
      "compose.yaml",
      "deno.lock",
      "tools/postgres_gate.ts",
      "tools/tasks/manifest.ts",
      "tools/tasks/run.ts",
    ].includes(path)
  );

const reachesSchema = (path: string) =>
  /^(?:personal-crm-schema|tools\/(?:migrations|schema))\//.test(path) ||
  path === "compose.schema-test.yaml";

/** The gateway and the images and Compose files its suites start. */
const reachesContainers = (path: string) =>
  /^(?:gateway\/|Dockerfile|compose[^/]*\.yaml$)/.test(path) ||
  ["tools/e2e.ts", "tools/operations/compose_hardening.ts"].includes(path) ||
  (CONTAINER_SUITES as readonly string[]).includes(path);

/** The steps for a set of changed files, and what they leave to CI. */
export function planVerification(
  changed: readonly string[],
  all = false,
): Plan {
  const run: Step[] = [];
  const leftOut: { name: string; why: string }[] = [];
  const add = (
    name: string,
    needed: boolean,
    why: string,
    ...commands: Command[]
  ) => {
    if (needed || all) run.push({ name, commands });
    else leftOut.push({ name, why });
  };

  // The longest first, so they set the pace and the short ones fill the gaps.
  const databaseCode = all || changed.some(reachesDatabase);
  const databaseSuites = changed.filter((path) =>
    path.startsWith(`${DATABASE_SUITES}/`) && isSuite(path)
  );
  const schema = changed.some(reachesSchema);
  // Two suites need a reason of their own to run, or to have been edited.
  const except = [
    {
      name: "schema upgrades",
      needed: all || schema,
      suite: MIGRATION_SUITE,
      why: "no schema change",
    },
    {
      name: "timed suite",
      needed: false,
      suite: TIMED_SUITE,
      why: "its timing needs the machine to itself",
    },
  ].filter(({ needed, suite }) => !needed && !changed.includes(suite));
  const integration: Command = ["deno", "task", "test:integration"];
  add(
    "database suites",
    databaseCode || databaseSuites.length > 0,
    "no backend, schema or database-suite change",
    databaseCode
      ? [
        ...integration,
        DATABASE_SUITES,
        ...except.map(({ suite }) => `--except=${suite}`),
      ]
      : [...integration, ...databaseSuites],
  );
  if (databaseCode) {
    leftOut.push(...except.map(({ name, why }) => ({ name, why })));
  } else if (databaseSuites.length > 0) {
    leftOut.push({
      name: "unchanged database suites",
      why: "no backend change",
    });
  }
  add(
    "container suites",
    changed.some(reachesContainers),
    "no gateway, image or Compose change",
    [...integration, "tools/"],
  );
  add("schema harness", schema, "no schema change", [
    "deno",
    "task",
    "test:schema",
  ]);

  const web = changed.some(reachesWeb);
  const webOnly = "no web or contract change";
  add("web suites", web, webOnly, [
    "pnpm",
    "exec",
    "vitest",
    "run",
    "--reporter=dot",
  ]);
  // One after another: both write Astro's generated types.
  add(
    "web types and build",
    web,
    webOnly,
    ["pnpm", "exec", "astro", "check", "--root", "apps/web"],
    ["deno", "task", "build"],
  );
  add("web lint", web, webOnly, ["pnpm", "exec", "eslint", "apps/web/src"]);

  const always = (name: string, ...command: Command) =>
    add(name, true, "", command);
  always("unit suites", "deno", "task", "test:unit", ...UNIT_ROOTS);
  always("types", "deno", "check", ...CHECK_ROOTS);
  always("generated contracts", "deno", "task", "contracts:check");
  always("module boundaries", "deno", "task", "check:architecture");
  always("formatting", "deno", "fmt", "--check");
  always("lint", "deno", "lint");
  return { run, leftOut };
}

// --- Running a plan ------------------------------------------------------

async function output(
  command: Command,
  environment: Readonly<Record<string, string>> = {},
): Promise<{ readonly success: boolean; readonly text: string }> {
  const [executable, ...args] = command;
  const { stdout, stderr, success } = await new Deno.Command(executable, {
    args,
    cwd: ROOT,
    env: { DENO_NO_PACKAGE_JSON: "1", NO_COLOR: "1", ...environment },
    stdin: "null",
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder();
  return { success, text: text.decode(stdout) + text.decode(stderr) };
}

async function git(
  args: readonly string[],
  environment?: Readonly<Record<string, string>>,
): Promise<string> {
  const { success, text } = await output(["git", ...args], environment);
  if (!success) throw new Error(`git ${args.join(" ")} failed: ${text}`);
  return text.trim();
}

/** Every path that differs from `base`: committed, edited or untracked. */
async function changedSince(base: string): Promise<string[]> {
  const [tracked, untracked] = await Promise.all([
    git(["diff", "--name-only", "--no-renames", base]),
    git(["ls-files", "--others", "--exclude-standard"]),
  ]);
  return [...new Set(`${tracked}\n${untracked}`.split("\n"))]
    .filter((path) => path.length > 0).sort();
}

/** The same without the suites that are gone: no run would find one. */
async function withoutDeletedSuites(paths: readonly string[]) {
  const kept: string[] = [];
  for (const path of paths) {
    const exists = () =>
      Deno.stat(new URL(path, ROOT)).then(() => true, () => false);
    if (!isSuite(path) || await exists()) kept.push(path);
  }
  return kept;
}

/** Where this branch left `main`; the last commit where neither ref exists. */
async function mergeBase(): Promise<string> {
  for (const ref of ["origin/main", "main"]) {
    const { success, text } = await output(["git", "merge-base", "HEAD", ref]);
    if (success) return text.trim();
  }
  return "HEAD";
}

/**
 * The Git tree of the files as they are on disk, which a commit of all of them
 * has as well. A copy of the index takes the additions, not the index itself.
 */
async function treeOnDisk(): Promise<string> {
  const scratch = new URL(`${RECORDS}/index`, ROOT);
  await Deno.copyFile(
    await git(["rev-parse", "--path-format=absolute", "--git-path", "index"]),
    scratch,
  );
  const environment = { GIT_INDEX_FILE: `${RECORDS}/index` };
  await git(["add", "--all"], environment);
  return await git(["write-tree"], environment);
}

interface Passed {
  readonly tree: string;
  readonly commands: readonly string[];
}

const PASSED = new URL(`${RECORDS}/passed.json`, ROOT);

async function readPassed(): Promise<Passed | undefined> {
  try {
    return JSON.parse(await Deno.readTextFile(PASSED)) as Passed;
  } catch {
    return undefined;
  }
}

const seconds = (since: number) =>
  `${((performance.now() - since) / 1_000).toFixed(1)} s`;

const keyOf = (step: Step) => JSON.stringify(step.commands);

export interface VerifyOptions {
  /** Runs what already passed for these exact files again. */
  readonly again: boolean;
  /** Runs every step, whatever changed. */
  readonly all: boolean;
  readonly base: string | undefined;
}

/** Runs the plan for the current change. False when a step failed. */
export async function verify(options: VerifyOptions): Promise<boolean> {
  const started = performance.now();
  await Deno.mkdir(new URL(RECORDS, ROOT), { recursive: true });
  const changed = await changedSince(options.base ?? await mergeBase());
  if (changed.length === 0 && !options.all) {
    console.log("Nothing has changed since main.");
    return true;
  }
  const plan = planVerification(
    await withoutDeletedSuites(changed),
    options.all,
  );
  const tree = await treeOnDisk();
  const last = options.again ? undefined : await readPassed();
  const before = new Set(last?.tree === tree ? last.commands : []);
  console.log(`${changed.length} changed files`);
  for (const { name, why } of plan.leftOut) console.log(`  -  ${name}: ${why}`);

  const passed: string[] = [];
  const failed: { readonly step: Step; readonly log: string }[] = [];
  await runPool(
    plan.run.map((step) => async () => {
      const key = keyOf(step);
      if (before.has(key)) {
        console.log(`  =  ${step.name}: passed before on these files`);
        passed.push(key);
        return;
      }
      const from = performance.now();
      const log = `${RECORDS}/${step.name.replaceAll(" ", "-")}.log`;
      let text = "";
      let success = true;
      for (const command of step.commands) {
        const result = await output(command);
        text += `> ${command.join(" ")}\n${result.text}\n`;
        success = result.success;
        if (!success) break;
      }
      await Deno.writeTextFile(new URL(log, ROOT), text);
      console.log(
        `${success ? " ok " : "FAIL"} ${step.name} (${seconds(from)})`,
      );
      if (success) passed.push(key);
      else failed.push({ step, log });
    }),
    Math.max(2, Math.floor(navigator.hardwareConcurrency / 4)),
  );

  // Files edited during the run were seen by some steps and not by others.
  if (await treeOnDisk() === tree) {
    await Deno.writeTextFile(
      PASSED,
      JSON.stringify({ tree, commands: passed } satisfies Passed),
    );
  }
  for (const { step, log } of failed) {
    const lines = (await Deno.readTextFile(new URL(log, ROOT))).trimEnd()
      .split("\n");
    console.log(`\n--- ${step.name}, the end of ${log} ---`);
    console.log(lines.slice(-60).join("\n"));
  }
  console.log(
    failed.length === 0
      ? `\nVerified in ${seconds(started)}.`
      : `\n${failed.map(({ step }) => step.name).join(", ")} failed.`,
  );
  return failed.length === 0;
}
