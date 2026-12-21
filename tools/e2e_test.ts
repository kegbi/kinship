import {
  chooseE2eGatewayPort,
  E2E_COMPOSE_ARGS,
  E2E_PROCESS_BINARIES,
  e2eEnvironment,
  e2ePlaywrightArgs,
  e2eProjectName,
  exactProcessTree,
  reconcileTerminationOutcome,
  removeE2eImages,
  runE2eGate,
  startE2eStack,
  stopOwnedProcess,
  tearDownE2eComposeProject,
  terminateExactProcesses,
  waitForProcessAbsence,
} from "./e2e.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("the E2E launcher targets images only for a project of its own", async () => {
  const calls: string[] = [];
  let rejected = false;
  try {
    await removeE2eImages("kinship-e2e-*", fakeImageDocker(new Set(), calls));
  } catch {
    rejected = true;
  }
  assert(rejected && calls.length === 0, "an invalid name reaches no Docker");
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../deno.json", import.meta.url)),
  );
  assert(
    String(config.tasks["test:e2e"]).includes(
      "--allow-write=.artifacts/playwright/.last-run.json",
    ),
    "the launcher can remove only its exact Playwright completion marker",
  );
});

Deno.test("E2E launcher isolates project, listeners, and browser origins", () => {
  const project = e2eProjectName(42, 1234);
  const environment = e2eEnvironment(project, 18004);
  assert(project === "kinship-e2e-42-1234", "project is unique per run");
  assert(
    environment.COMPOSE_PROJECT_NAME === project &&
      environment.PUBLIC_WEB_ORIGIN === "https://127.0.0.1:18004",
    "project and browser origin are run-scoped",
  );
  assert(
    environment.POSTGRES_USER === "kinship_e2e" &&
      environment.POSTGRES_DB === "kinship_e2e" &&
      environment.POSTGRES_PASSWORD === `e2e@:/%${project}`,
    "the real stack exercises non-default names and reserved password bytes",
  );
  assert(
    environment.TEST_WEB_ORIGIN === "https://127.0.0.1:18004" &&
      !("API_TEST_PORT" in environment) &&
      !("MAILPIT_TEST_PORT" in environment) &&
      !("POSTGRES_TEST_PORT" in environment),
    "Docker assigns every private service port; only the gateway is chosen",
  );
  assert(
    E2E_COMPOSE_ARGS.includes("compose.test.yaml"),
    "launcher consumes the disposable test overlay",
  );
});

Deno.test("[REL-040] the environment publishes the gateway on the chosen port", () => {
  // On Linux, Compose recreated the gateway after the launcher rebuilt the
  // environment around the port Docker had first assigned, and the recreated
  // container received a new ephemeral port. The port is now chosen before
  // any container exists and handed to Compose in the one environment.
  const environment = e2eEnvironment(e2eProjectName(42, 1234), 18004);
  assert(
    environment.E2E_GATEWAY_PORT === "18004",
    "Compose publishes the gateway on the launcher's chosen host port",
  );
  assert(
    environment.PUBLIC_WEB_ORIGIN === "https://127.0.0.1:18004" &&
      environment.TEST_WEB_ORIGIN === environment.PUBLIC_WEB_ORIGIN,
    "the browser and API origin derive from that same port",
  );
});

Deno.test("[REL-040] the gateway host port is chosen from a released loopback listener", async () => {
  const port = chooseE2eGatewayPort();
  assert(
    Number.isInteger(port) && port > 0 && port <= 65_535,
    `the chosen gateway port is a real TCP port, not ${port}`,
  );
  const listener = Deno.listen({ hostname: "127.0.0.1", port });
  try {
    assert(
      (listener.addr as Deno.NetAddr).port === port,
      "the probe listener is released so Docker can bind the chosen port",
    );
  } finally {
    listener.close();
  }
  const launcher = await Deno.readTextFile(
    new URL("./e2e.ts", import.meta.url),
  );
  assert(
    !launcher.includes('"create",') &&
      !launcher.includes('["start", gatewayContainer]'),
    "no gateway is started ahead of the stack to discover its port",
  );
});

Deno.test("[REL-040] the stack starts once and must keep the chosen gateway port", async () => {
  const calls: string[] = [];
  const operations = (gatewayOrigin: string) => ({
    compose: (args: readonly string[]) => {
      calls.push(args.join(" "));
      return Promise.resolve();
    },
    port: (service: string, containerPort: number, protocol: string) =>
      Promise.resolve(
        service === "gateway"
          ? gatewayOrigin
          : `${protocol}://127.0.0.1:${containerPort + 1}`,
      ),
  });
  const started = await startE2eStack(
    18004,
    operations("https://127.0.0.1:18004"),
  );
  assert(
    calls.join("|") ===
      "up --build --detach --wait --wait-timeout 120",
    `the stack is built and started by one Compose command, not ${
      calls.join("|")
    }`,
  );
  assert(
    started.gatewayOrigin === "https://127.0.0.1:18004" &&
      started.mailOrigin === "http://127.0.0.1:8026",
    "the ready stack reports the chosen gateway and the Docker-assigned mail origin",
  );

  let error: unknown;
  try {
    await startE2eStack(18004, operations("https://127.0.0.1:18005"));
  } catch (caught) {
    error = caught;
  }
  assert(
    String(error).includes("chosen port 18004") &&
      String(error).includes("https://127.0.0.1:18005"),
    `a gateway published elsewhere fails clearly, not with ${String(error)}`,
  );
});

Deno.test("[REL-040] a failed stack start prints diagnostics and keeps its cause", async () => {
  const calls: string[] = [];
  let error: unknown;
  try {
    await startE2eStack(18004, {
      compose: (args) => {
        calls.push(args[0] ?? "");
        return args[0] === "up"
          ? Promise.reject(new Error("compose up failed"))
          : Promise.resolve();
      },
      port: () => Promise.reject(new Error("no port after a failed start")),
    });
  } catch (caught) {
    error = caught;
  }
  assert(
    String(error).includes("compose up failed"),
    "the Compose failure stays primary",
  );
  assert(
    calls.join(",") === "up,ps,logs",
    `status and logs follow a failed start, not ${calls.join(",")}`,
  );
});

function fakeImageDocker(
  images: Set<string>,
  calls: string[],
  options: { readonly downFails?: boolean; readonly rmIgnored?: boolean } = {},
): (args: readonly string[]) => Promise<string> {
  return (args) => {
    calls.push(args.join(" "));
    if (args.includes("down") && options.downFails) {
      return Promise.reject(new Error("compose down failed"));
    }
    if (args[0] === "image" && args[1] === "ls") {
      const prefix = args[3]!.replace("reference=", "").replace("*", "");
      return Promise.resolve(
        [...images].filter((image) => image.startsWith(prefix)).join("\n"),
      );
    }
    if (args[0] === "image" && args[1] === "rm" && !options.rmIgnored) {
      for (const image of args.slice(2)) images.delete(image);
    }
    return Promise.resolve("");
  };
}

const imagesOf = (project: string) =>
  ["api", "bootstrap", "web"].map((service) => `${project}-${service}:latest`);

Deno.test("[REL-043] a Compose fixture's teardown removes the images it built", async () => {
  const project = "kinship-e2e-42-1234";
  const unrelated = [
    "kinship-e2e-42-12345-api:latest",
    "kinship-e2e-7-8-api:latest",
    "postgres:18.4-alpine3.23",
  ];
  const images = new Set([...imagesOf(project), ...unrelated]);
  const calls: string[] = [];
  let error: unknown;
  try {
    await tearDownE2eComposeProject(
      project,
      fakeImageDocker(images, calls, { downFails: true }),
    );
  } catch (caught) {
    error = caught;
  }
  assert(
    String(error).includes("compose down failed"),
    `a failed down stays reported, not ${String(error)}`,
  );
  const down = calls.findIndex((call) =>
    call.startsWith(`${E2E_COMPOSE_ARGS.join(" ")} down `)
  );
  const remove = calls.indexOf(`image rm ${imagesOf(project).join(" ")}`);
  assert(
    down >= 0 && remove > down,
    `the images go after down, even a failed one: ${calls.join(" | ")}`,
  );
  assert(
    [...images].sort().join(",") === [...unrelated].sort().join(","),
    `only this run's images are removed, leaving ${[...images].join(",")}`,
  );
});

Deno.test("[REL-043] a Compose fixture's teardown fails when its images remain", async () => {
  const project = "kinship-e2e-42-1234";
  let error: unknown;
  try {
    await tearDownE2eComposeProject(
      project,
      fakeImageDocker(new Set(imagesOf(project)), [], {
        rmIgnored: true,
      }),
    );
  } catch (caught) {
    error = caught;
  }
  assert(
    String(error).includes(`${project}-api:latest`),
    `a leftover image fails the fixture, not ${String(error)}`,
  );
});

Deno.test("[REL-040] the launcher's process binaries are declared once", async () => {
  const [launcher, configText] = await Promise.all([
    Deno.readTextFile(new URL("./e2e.ts", import.meta.url)),
    Deno.readTextFile(new URL("../deno.json", import.meta.url)),
  ]);
  const spawned = new Set(
    [
      ...launcher.matchAll(
        /(?:new Deno\.Command|commandOutput|command)\(\s*"([^"]+)"/g,
      ),
    ].map((match) => match[1]!),
  );
  assert(spawned.has("ps") && spawned.has("kill"), "the scan sees Linux paths");
  const undeclared = [...spawned].filter((binary) =>
    !E2E_PROCESS_BINARIES.includes(binary)
  );
  assert(
    undeclared.length === 0,
    `the launcher spawns undeclared binaries: ${undeclared.join(", ")}`,
  );
  const config = JSON.parse(configText) as {
    readonly tasks: Readonly<Record<string, string>>;
  };
  const granted = /--allow-run=([^ ]+)/.exec(config.tasks["test:e2e"] ?? "")
    ?.[1]?.split(",") ?? [];
  assert(
    [...granted].sort().join(",") ===
      [...E2E_PROCESS_BINARIES].sort().join(","),
    `test:e2e grants exactly the launcher binaries, not ${granted.join(",")}`,
  );
});

Deno.test("production-like E2E serializes shared state unless explicitly overridden", () => {
  assert(
    e2ePlaywrightArgs(["tests/e2e/journal.JOURNAL-001.spec.ts"]).join(" ") ===
      "exec playwright test tests/e2e/journal.JOURNAL-001.spec.ts --workers=1",
    "the shared Compose database is serialized by default",
  );
  assert(
    e2ePlaywrightArgs([
          "--project=chromium",
          "--workers=2",
          "tests/e2e/journal.JOURNAL-001.spec.ts",
        ]).join(" ") ===
        "exec playwright test --project=chromium --workers=2 tests/e2e/journal.JOURNAL-001.spec.ts" &&
      e2ePlaywrightArgs(["-j", "2", "--project", "webkit"]).join(" ") ===
        "exec playwright test -j 2 --project webkit",
    "an explicit Playwright worker choice remains authoritative",
  );
});

Deno.test("parallel workers are refused when several browsers' exclusive projects would run", () => {
  const refused: readonly (readonly string[])[] = [
    ["--workers=4"],
    ["--workers", "4"],
    ["-j", "4"],
    ["-j4"],
    ["-j=4"],
    ["--workers=50%"],
    ["-j", "1%"],
    ["--project=chromium", "--project=firefox", "-j", "2"],
    ["--project", "chromium", "webkit", "--workers=2"],
    ["--project=chromium-exclusive", "--project=WebKit", "--workers=2"],
    ["--project=*-exclusive", "-j", "2"],
    ["--project", "firefox*", "--project=chromium", "-j2"],
  ];
  for (const testArgs of refused) {
    let message = "";
    try {
      e2ePlaywrightArgs(testArgs);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    assert(
      message.includes("--workers") && message.includes("--project") &&
        message.includes("legal-acceptance"),
      `${testArgs.join(" ")} must be refused with guidance, got "${message}"`,
    );
  }
  const allowed: readonly (readonly string[])[] = [
    [],
    ["--workers=1"],
    ["-j", "1"],
    ["--project=chromium", "--workers=4"],
    ["--project=firefox", "--project=firefox-exclusive", "-j", "50%"],
    ["--project", "webkit", "tests/e2e/x.spec.ts", "-j4"],
    ["--project=chrom*", "--workers", "3"],
  ];
  for (const testArgs of allowed) {
    e2ePlaywrightArgs(testArgs);
  }
});

Deno.test("E2E orchestration aggregates primary, down, and absence failures", async () => {
  const calls: string[] = [];
  let error: unknown;
  try {
    await runE2eGate({
      startup: () =>
        Promise.resolve(calls.push("startup")).then(() => undefined),
      test: () => Promise.reject(new Error("browser failure")),
      stopTest: () => {
        calls.push("test-stop");
        return Promise.reject(new Error("browser cleanup failure"));
      },
      down: () => Promise.reject(new Error("down failure")),
      assertAbsent: () => Promise.reject(new Error("project leak")),
    });
  } catch (caught) {
    error = caught;
  }
  assert(error instanceof AggregateError, "cleanup failures are aggregated");
  assert(
    error.errors.map(String).join("|").includes("browser failure") &&
      error.errors.map(String).join("|").includes(
        "browser cleanup failure",
      ) &&
      error.errors.map(String).join("|").includes("down failure") &&
      error.errors.map(String).join("|").includes("project leak"),
    "primary browser failure remains visible beside cleanup failures",
  );
  assert(
    calls.join(",") === "startup,test-stop",
    "the browser process is stopped before the stack goes",
  );
});

Deno.test("failed exact termination is accepted only after PID absence proof", async () => {
  const targets = [1201, 1202];
  let provenTargets: readonly number[] = [];
  await reconcileTerminationOutcome(
    { code: 1, stderr: "", success: false },
    targets,
    (processTree) => {
      provenTargets = processTree;
      return Promise.resolve(true);
    },
  );
  assert(
    provenTargets.join(",") === targets.join(","),
    "a failed command is reconciled against the complete exact PID tree",
  );

  let error: unknown;
  try {
    await reconcileTerminationOutcome(
      { code: 1, stderr: "termination failed", success: false },
      targets,
      () => Promise.resolve(false),
    );
  } catch (caught) {
    error = caught;
  }
  assert(
    String(error).includes("termination failed"),
    "a failed command remains a cleanup failure while an exact PID survives",
  );
});

Deno.test({
  name:
    "POSIX cleanup accepts an unreaped zombie and preserves its live parent",
  ignore: Deno.build.os === "windows",
  fn: async () => {
    const parent = new Deno.Command("deno", {
      args: [
        "eval",
        `const child = new Deno.Command("deno", {
          args: ["eval", "setInterval(() => {}, 1000)"],
          stdout: "null", stderr: "null",
        }).spawn();
        console.log(child.pid);
        await child.status;`,
      ],
      stdout: "piped",
      stderr: "null",
    }).spawn();
    const reader = parent.stdout.getReader();
    let childPid: number | undefined;
    const signal = (pid: number, name: string) =>
      new Deno.Command("kill", {
        args: [name, String(pid)],
        stdout: "null",
        stderr: "null",
      }).output();
    try {
      const first = await reader.read();
      childPid = Number(new TextDecoder().decode(first.value).trim());
      assert(Number.isInteger(childPid) && childPid > 0, "fixture reports PID");
      assert(
        (await exactProcessTree(parent.pid)).includes(childPid),
        "the fixture owns the descendant before it exits",
      );
      assert((await signal(parent.pid, "-STOP")).success, "parent pauses");
      assert((await signal(childPid, "-KILL")).success, "child exits");
      let state = "";
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const output = await new Deno.Command("ps", {
          args: ["-o", "stat=", "-p", String(childPid)],
          stdout: "piped",
        }).output();
        state = new TextDecoder().decode(output.stdout).trim();
        if (state.startsWith("Z")) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert(state.startsWith("Z"), "paused parent holds a real zombie");
      assert(
        await waitForProcessAbsence([childPid]),
        "an unreaped zombie is no longer a live cleanup target",
      );
      await terminateExactProcesses([childPid]);
      assert(
        !(await waitForProcessAbsence([parent.pid, childPid])),
        "a live owned PID still prevents absence proof beside a zombie",
      );
      assert(
        (await signal(parent.pid, "-0")).success,
        "cleaning the exact child PID preserves its live parent",
      );
    } finally {
      await signal(parent.pid, "-CONT");
      if (childPid) await signal(childPid, "-KILL");
      else await signal(parent.pid, "-KILL");
      await parent.status;
      await reader.cancel();
      reader.releaseLock();
    }
  },
});

Deno.test({
  name: "Windows cleanup terminates and proves absence of the exact PID tree",
  ignore: Deno.build.os !== "windows",
  fn: async () => {
    const child = new Deno.Command("powershell", {
      args: [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$nested = Start-Process powershell -ArgumentList @('-NoProfile','-NonInteractive','-Command','Start-Sleep -Seconds 60') -PassThru; Start-Sleep -Seconds 60",
      ],
      stdout: "null",
      stderr: "null",
    }).spawn();
    let tree: readonly number[] = [child.pid];
    for (let attempt = 0; attempt < 30 && tree.length < 2; attempt += 1) {
      tree = await exactProcessTree(child.pid);
    }
    assert(tree.length >= 2, "the fixture created a real child process");
    const stopped = Date.now();
    await stopOwnedProcess({ child, processTree: [child.pid] });
    assert(
      await waitForProcessAbsence(tree, stopped),
      "cleanup refreshed and removed the late descendant PID",
    );
    // Nothing else to clean up: the fixture's processes end after a minute.
  },
});
