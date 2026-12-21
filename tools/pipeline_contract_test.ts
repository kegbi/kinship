/** What CI and the hooks could get wrong without any run saying so. */
import { parse } from "@std/yaml";
import { assert, assertEquals } from "../packages/backend/testing/assert.ts";

interface Job {
  readonly strategy?: {
    readonly matrix?: Readonly<Record<string, unknown>>;
  };
  readonly steps: readonly { readonly run?: string }[];
}

const read = (path: string) =>
  Deno.readTextFile(new URL(`../${path}`, import.meta.url));

const [workflow, hooks, toolVersions] = await Promise.all([
  read(".github/workflows/ci.yml"),
  read("lefthook.yml"),
  read(".tool-versions"),
]);

/** A job's commands, once for each value its matrix gives them. */
function commandsOf(job: Job): string[] {
  let commands = job.steps.flatMap((step) => step.run?.split("\n") ?? []);
  for (const [name, values] of Object.entries(job.strategy?.matrix ?? {})) {
    if (!Array.isArray(values)) continue;
    const slot = `\${{ matrix.${name} }}`;
    commands = commands.flatMap((command) =>
      command.includes(slot)
        ? values.map((value) => command.replaceAll(slot, String(value)))
        : [command]
    );
  }
  return commands;
}

Deno.test("CI and the hooks name only tasks that exist", async () => {
  const { tasks } = JSON.parse(await read("deno.json")) as {
    readonly tasks: Readonly<Record<string, string>>;
  };
  const named = [...`${workflow}\n${hooks}`.matchAll(/deno task ([\w:-]+)/g)]
    .map((match) => match[1] ?? "");
  assert(named.length > 0, "the pipeline names its tasks");
  assertEquals(named.filter((name) => !(name in tasks)), []);
});

Deno.test("a run split into shards runs all of them", () => {
  const { jobs } = parse(workflow) as {
    readonly jobs: Readonly<Record<string, Job>>;
  };
  const shards = new Map<string, number[]>();
  for (const command of Object.values(jobs).flatMap(commandsOf)) {
    const [text, shard, count] = /--shard=(\d+)\/(\d+)/.exec(command) ?? [];
    if (text === undefined) continue;
    const whole = command.replace(text, `--shard=*/${count}`);
    shards.set(whole, [...shards.get(whole) ?? [], Number(shard)]);
  }
  assert(shards.size > 0, "CI splits its long runs");
  for (const [command, seen] of shards) {
    const count = Number(/--shard=\*\/(\d+)/.exec(command)?.[1]);
    assertEquals(
      [command, ...seen.sort((a, b) => a - b)],
      [command, ...Array.from({ length: count }, (_, index) => index + 1)],
    );
  }
});

Deno.test("CI and the images run the versions .tool-versions pins", async () => {
  const pinned = (tool: string) =>
    new RegExp(`^${tool} (\\S+)$`, "m").exec(toolVersions)?.[1];
  const deno = pinned("deno");
  const node = pinned("nodejs");
  assert(deno && node, ".tool-versions pins Deno and Node");

  const inWorkflow = [...workflow.matchAll(/deno-version: (\S+)/g)];
  assert(inWorkflow.length > 0, "CI installs Deno");
  for (const [, version] of inWorkflow) assertEquals(version, deno);

  for await (const { name } of Deno.readDir(new URL("../", import.meta.url))) {
    if (!name.startsWith("Dockerfile")) continue;
    for (const [, image] of (await read(name)).matchAll(/^FROM (\S+)/gm)) {
      const [tag = "", digest = ""] = image?.split("@") ?? [];
      assert(/^sha256:[0-9a-f]{64}$/.test(digest), `${name}: ${image}`);
      if (tag.startsWith("denoland/deno:")) {
        assertEquals([name, tag], [name, `denoland/deno:debian-${deno}`]);
      }
      if (tag.startsWith("node:")) {
        assertEquals([name, tag], [name, `node:${node}-bookworm-slim`]);
      }
    }
  }
});

Deno.test("only the approved patch bypasses the release-age hold", async () => {
  const settings = parse(await read("pnpm-workspace.yaml")) as Readonly<
    Record<string, unknown>
  >;
  assertEquals(
    [
      settings["minimumReleaseAge"],
      settings["minimumReleaseAgeStrict"],
      settings["minimumReleaseAgeIgnoreMissingTime"],
      settings["trustLockfile"],
    ],
    [4320, true, false, false],
  );
  assertEquals(settings["minimumReleaseAgeExclude"], [
    "http-cache-semantics@4.3.0",
  ]);
});
