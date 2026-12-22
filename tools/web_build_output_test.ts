/**
 * What `astro build` ships to the browser, held to rules rather than to lists
 * of what each page mounts: public pages carry no React (ADR 0006), a page
 * asks for exactly what it needs before it runs, nothing is inlined that the
 * gateway's policy would block, and no page outgrows its budget of bytes.
 *
 * It reads `apps/web/dist`, so the `build` verb runs it right after `astro
 * build`.
 */

import {
  brotliCompressSync,
  constants as zlibConstants,
  gzipSync,
} from "node:zlib";

const CLIENT = new URL("../apps/web/dist/client/", import.meta.url);
const SERVER = new URL("../apps/web/dist/server/", import.meta.url);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function filesOf(root: URL, kind: RegExp): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const visit = async (directory: string): Promise<void> => {
    for await (
      const { isDirectory, name } of Deno.readDir(
        new URL(directory || ".", root),
      )
    ) {
      const path = directory + name;
      if (isDirectory) await visit(`${path}/`);
      else if (kind.test(name)) {
        files.set(path, await Deno.readTextFile(new URL(path, root)));
      }
    }
  };
  await visit("");
  return files;
}

const client = await filesOf(CLIENT, /\.(css|html|js)$/);
const server = await filesOf(SERVER, /\.mjs$/);

function read(path: string): string {
  const text = client.get(path);
  assert(text !== undefined, `the build wrote ${path}`);
  return text;
}

const PAGES = [...client.keys()].filter((path) => path.endsWith(".html"));
/** Everything behind the sign-in; an invitation is opened without one. */
const isPrivate = (page: string) =>
  /^(app|internal)\//.test(page) && !page.startsWith("internal/invite-shell/");
const PUBLIC_PAGES = PAGES.filter((page) => !isPrivate(page));
const PRIVATE_PAGES = PAGES.filter(isPrivate);
/** The one private page that mounts nothing of its own. */
const OVERVIEW = "app/settings/index.html";
const PERSON = "internal/person-profile-shell/index.html";

const all = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map(([, found = ""]) => found);

const scriptsOf = (html: string) =>
  all(html, /<script\b[^>]*\bsrc="\/(_astro\/[\w.-]+\.js)"/g);
const stylesOf = (html: string) =>
  all(
    html,
    /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\/(_astro\/[\w.-]+\.css)"/g,
  );
/** The scripts another needs before it runs: its static imports. */
const importsOf = (script: string) =>
  all(script, /\b(?:import|from)\s*["']\.\/([\w.-]+\.js)["']/g)
    .map((name) => `_astro/${name}`);
/** Every script another names, also those it only loads when asked. */
const mentionsOf = (script: string) =>
  [
    ...all(script, /["'`]\.\/([\w.-]+\.js)["'`]/g),
    ...all(script, /["'`(]\/?_astro\/([\w.-]+\.js)/g),
  ].map((name) => `_astro/${name}`);

function closure(
  page: string,
  next: (script: string) => readonly string[],
): Set<string> {
  const found = new Set<string>();
  const pending = scriptsOf(read(page));
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (found.has(path)) continue;
    found.add(path);
    pending.push(...next(read(path)));
  }
  return found;
}

/** Only React's own runtime spells its element symbol. */
const withReact = (scripts: Iterable<string>) =>
  [...scripts].filter((path) =>
    read(path).includes("react.transitional.element")
  );

Deno.test("no public page can load React, nor does a private one that mounts nothing", () => {
  assert(PUBLIC_PAGES.length > 8, `public pages: ${PUBLIC_PAGES}`);
  assert(PRIVATE_PAGES.length > 20, `private pages: ${PRIVATE_PAGES}`);
  assert(withReact(closure(PERSON, importsOf)).length > 0, "a page has React");
  for (const page of PUBLIC_PAGES) {
    const react = withReact(closure(page, mentionsOf));
    assert(react.length === 0, `${page} can load React through ${react}`);
  }
  const react = withReact(closure(OVERVIEW, importsOf));
  assert(react.length === 0, `${OVERVIEW} loads React unasked: ${react}`);
});

Deno.test("a page preloads the scripts it needs to run, and no other", () => {
  for (const page of PAGES) {
    const head = read(page).split("</head>")[0]!;
    const preloaded = all(
      head,
      /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="\/([^"]*)"/g,
    );
    const needed = closure(page, importsOf);
    assert(
      preloaded.length === needed.size &&
        preloaded.every((path) => needed.has(path)),
      `${page} preloads ${preloaded.sort()}, and needs ${[...needed].sort()}`,
    );
  }
});

Deno.test("nothing is inlined that the gateway's policy would block", async () => {
  const headers = await Deno.readTextFile(
    new URL("../gateway/security_headers.conf", import.meta.url),
  );
  const [policy = ""] = all(headers, /script-src ([^;"]*)/g);
  const allowed = new Set(policy.split(/\s+/));
  assert(allowed.has("'self'") && !allowed.has("'unsafe-inline'"), policy);
  for (const page of PAGES) {
    const html = read(page);
    for (
      const [, attributes = "", body = ""] of html.matchAll(
        /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
      )
    ) {
      // What names a type of data is never run.
      if (/\bsrc=|\btype="(?!module|text\/javascript)/i.test(attributes)) {
        continue;
      }
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(body),
      );
      const hash = `'sha256-${
        btoa(String.fromCharCode(...new Uint8Array(digest)))
      }'`;
      assert(allowed.has(hash), `${page} inlines a script without ${hash}`);
    }
    const blocked = html.match(
      /<style\b[^>]*>|<[a-z][^>]*?\s(?:style|on[a-z]+)\s*=[^>]*>|javascript:/i,
    );
    assert(!blocked, `${page} carries ${blocked?.[0]}`);
  }
  // What is rendered on demand has no HTML here, but its manifest says it.
  const manifest = server.get("entry.mjs") ?? "";
  assert(manifest.includes('"inlinedScripts":[]'), "the renderer inlines one");
  assert(
    manifest.includes('"styles":[{"type":"external"') &&
      !manifest.includes('"type":"inline","content"'),
    "the renderer inlines a stylesheet",
  );
});

Deno.test("only the legal pages wait for a request, and what a token opens does not", () => {
  // The gateway sends these with `no-store`; none reads the request (ADR 0007).
  const opened = [
    "app/compliance/index.html",
    "auth/mfa/index.html",
    "auth/reset-password/index.html",
    "auth/verify-email/index.html",
    "internal/invite-shell/index.html",
  ];
  for (const page of opened) read(page);
  for (const page of PAGES) {
    assert(!/^(privacy|terms)\b/.test(page), `${page} is written on demand`);
  }
});

Deno.test("the renderer runs without any package", () => {
  // The `web` image holds this output and no node_modules.
  assert(server.size > 3, `server modules: ${[...server.keys()]}`);
  for (const [path, source] of server) {
    // The documentation comments of what it bundles spell imports too.
    const code = source.replace(/^\s*(?:\*(?!\/)|\/\/).*$/gm, "");
    const wanted = [
      ...all(
        code,
        /\b(?:import|export)\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}]*\}|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s*as\s+[\w$]+))?)\s*from\s*["']([^"']+)["']/g,
      ),
      ...all(code, /(?:^|[;}])\s*import\s*["']([^"']+)["']/gm),
      ...all(code, /\bimport\(\s*["']([^"']+)["']\s*\)/g),
    ].filter((name) => !/^(\.{1,2}\/|node:)/.test(name));
    assert(wanted.length === 0, `${path} needs ${wanted}`);
  }
});

Deno.test("cmdk's own dialog stays out", () => {
  // `astro.config.mjs` puts a stub in place of the Radix dialog cmdk carries.
  for (const [path, source] of client) {
    const found = path.endsWith(".js") &&
      /DismissableLayer|FocusScope|data-radix|RemoveScroll/.exec(source);
    assert(!found, `${path} ships Radix: ${found && found[0]}`);
  }
});

/** What Tailwind wrote, cut out of the sheet it shares with ours. */
function utilities(): string {
  const start = /@layer utilities\s*\{/;
  const sheet = [...client.values()].find((css) => start.test(css)) ?? "";
  const from = sheet.search(start);
  let depth = 0;
  for (let at = sheet.indexOf("{", from); at < sheet.length; at += 1) {
    if (sheet[at] === "{") depth += 1;
    else if (sheet[at] === "}" && --depth === 0) return sheet.slice(from, at);
  }
  throw new Error("the build wrote no utilities");
}

Deno.test("no generated utility has the name of a class of ours", async () => {
  // Tailwind makes one for every word it knows in the sources, templates
  // included, and it would then restyle whatever carries our class.
  const generated = new Set(all(utilities(), /\.((?:\\.|[\w-])+)/g));
  assert(generated.has("sr-only"), "the utilities were read");
  const styles = new URL("../apps/web/src/styles/", import.meta.url);
  for (const [name, text] of await filesOf(styles, /\.css$/)) {
    if (name === "islands.css") continue;
    const ours = all(
      text.replace(/\/\*[\s\S]*?\*\//g, ""),
      /\.([a-zA-Z_][\w-]*)/g,
    );
    // These two mean the same in both.
    const shared = ours.filter((found) =>
      generated.has(found) && found !== "sr-only" && found !== "contents"
    );
    assert(shared.length === 0, `${name} and Tailwind both have ${shared}`);
  }
});

Deno.test("the shell's stylesheet comes first, and never on a public page", () => {
  for (const page of PAGES) {
    const at = stylesOf(read(page)).map((path) =>
      read(path).includes(".primary-nav{")
    );
    assert(at.length > 0, `${page} has a stylesheet`);
    assert(
      isPrivate(page) ? at.indexOf(true) === 0 : !at.includes(true),
      `${page} has the shell's stylesheet at ${at.indexOf(true)}`,
    );
  }
});

Deno.test("text keeps its place when Commissioner arrives", () => {
  for (const page of PAGES) {
    const css = stylesOf(read(page)).map(read).join("\n");
    const faces = all(css, /@font-face\s*\{([^}]*)\}/g);
    const fallback = faces.find((face) => face.includes("size-adjust"));
    const [family] = all(fallback ?? "", /font-family:"?([^;}"]+)/g);
    assert(family, `${page} has a face with the measures of Commissioner`);
    assert(
      faces.every((face) =>
        face === fallback || face.includes("font-display:swap")
      ),
      `${page} hides text until its face is here`,
    );
    const stacks = all(css, /--font:([^;}]+)/g);
    assert(
      stacks.length > 0 &&
        stacks.every((stack) => stack.split(/"?,\s*"?/)[1] === family),
      `${page} falls back to ${family} at once: ${stacks}`,
    );
  }
});

Deno.test("the MCP guide has every tool of the catalog, once", async () => {
  const { tools } = JSON.parse(
    await Deno.readTextFile(
      new URL("../packages/contracts/mcp/tools.json", import.meta.url),
    ),
  ) as { readonly tools: readonly { readonly name: string }[] };
  const guide = all(
    read("docs/mcp/index.html"),
    /<article\b[^>]*\bdata-mcp-tool="([^"]+)"/g,
  );
  const names = tools.map(({ name }) => name).sort().join();
  assert(guide.sort().join() === names, `the guide has ${guide}, not ${names}`);
});

/**
 * The most a page may load before anybody does anything: script in brotli,
 * styles in gzip, in KiB. Each is 10 to 14% over the largest page it holds
 * for. What opens on demand, a menu or a dialog, does not count; a page that
 * goes over by one should load it on demand (`islands/core/on-demand.ts`).
 */
const SCRIPT_BUDGETS: Readonly<Record<string, number>> = {
  [OVERVIEW]: 15.5, // 14.0
  [PERSON]: 126, // 113.3
  // These three let a time zone be chosen: a list one can type in.
  "app/settings/import/new/index.html": 155, // 139.5
  "app/settings/preferences/index.html": 152, // 136.4
  "app/settings/workspace/index.html": 145, // 130.1
};
const PUBLIC_SCRIPT_BUDGET = 4.25; // 3.8, sign-in
const PRIVATE_SCRIPT_BUDGET = 111; // 100.4, Today
const STYLE_BUDGET = 12.7; // 11.4, the audit history

const brotli = (path: string) =>
  brotliCompressSync(Deno.readFileSync(new URL(path, CLIENT)), {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength;
const gzip = (path: string) =>
  gzipSync(Deno.readFileSync(new URL(path, CLIENT)), { level: 9 }).byteLength;

Deno.test("every page stays within its budget of bytes", () => {
  const known = new Map<string, number>();
  const weigh = (paths: Iterable<string>, size: (path: string) => number) => {
    let bytes = 0;
    for (const path of paths) {
      if (!known.has(path)) known.set(path, size(path));
      bytes += known.get(path)!;
    }
    return Math.round(bytes / 102.4) / 10;
  };
  const over: string[] = [];
  const weighed: string[] = [];
  for (const page of PAGES) {
    const script = weigh(closure(page, importsOf), brotli);
    const style = weigh(stylesOf(read(page)), gzip);
    const most = SCRIPT_BUDGETS[page] ??
      (isPrivate(page) ? PRIVATE_SCRIPT_BUDGET : PUBLIC_SCRIPT_BUDGET);
    weighed.push(`${page} ${script} + ${style}`);
    if (script > most) over.push(`${page}: ${script} KiB of script > ${most}`);
    if (style > STYLE_BUDGET) {
      over.push(`${page}: ${style} KiB of styles > ${STYLE_BUDGET}`);
    }
  }
  console.log(`Script + styles up front, KiB:\n${weighed.join("\n")}`);
  assert(over.length === 0, over.join("\n"));
  for (const page of Object.keys(SCRIPT_BUDGETS)) read(page);
});
