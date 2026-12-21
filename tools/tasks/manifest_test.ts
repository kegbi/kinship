import {
  CONTAINER_SUITES,
  NOT_UNIT,
  permissionFlags,
  UNIT_PERMISSIONS,
} from "./manifest.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const ROOT = new URL("../../", import.meta.url);

Deno.test("every suite a verb leaves out by name still exists", async () => {
  // A renamed container suite would otherwise run nowhere, or fail as a unit
  // suite that may not reach Docker.
  for (const suite of NOT_UNIT) await Deno.stat(new URL(suite, ROOT));
  for (const suite of CONTAINER_SUITES) assert(NOT_UNIT.includes(suite), suite);
});

Deno.test("a unit suite can reach neither Docker nor another host", () => {
  const flags = permissionFlags(UNIT_PERMISSIONS);
  const run = flags.find((flag) => flag.startsWith("--allow-run=")) ?? "";
  assert(run !== "" && !run.includes("docker"), run);
  assert(flags.includes("--allow-net=127.0.0.1"), flags.join(" "));
});

Deno.test("the operator commands in the production profile are declared tasks", async () => {
  const config = JSON.parse(
    await Deno.readTextFile(new URL("deno.json", ROOT)),
  ) as { readonly tasks: Readonly<Record<string, string>> };
  const profile = await Deno.readTextFile(
    new URL("docs/planning/private-production-profile.json", ROOT),
  );
  const named = [...profile.matchAll(/deno task ([^\s"]+)/g)]
    .map((match) => match[1] ?? "");
  assert(named.length > 0, "the profile names its operator commands");
  const unknown = named.filter((name) => !(name in config.tasks));
  assert(unknown.length === 0, `undeclared tasks: ${unknown.join(", ")}`);
});
