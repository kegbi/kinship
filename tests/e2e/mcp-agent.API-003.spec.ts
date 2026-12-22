import { expect, test } from "./support/test.ts";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { registerVerified } from "./support/api.ts";
import { revokeToken } from "./support/api-access-page.ts";
import { origin } from "./support/env.ts";
import { bareToken } from "./support/mail.ts";
import { signInAcceptingCompliance } from "./support/sign-in.ts";

/*
 * API-003: an owner mints an agent token in API access settings and an MCP
 * client uses it against `POST /api/v1/mcp` through the public gateway, the
 * way a real client does: a 2025-era `initialize` handshake, then
 * `notifications/initialized`, `tools/list`, and `tools/call`, each a single
 * JSON-RPC message with the bearer token and no cookie or Origin.
 */

const MCP_PATH = "/api/v1/mcp";
const PROTOCOL_VERSION = "2025-06-18";

// deno-lint-ignore no-explicit-any
type Json = any;

/** One JSON-RPC message posted as a Streamable HTTP client posts it. */
function rpc(
  client: APIRequestContext,
  message: {
    readonly id?: number;
    readonly method: string;
    readonly params?: Record<string, unknown>;
  },
): Promise<APIResponse> {
  return client.post(MCP_PATH, {
    data: { jsonrpc: "2.0", ...message },
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(message.method === "initialize"
        ? {}
        : { "MCP-Protocol-Version": PROTOCOL_VERSION }),
    },
  });
}

/** The JSON-RPC result of an answer that must be one JSON body. */
async function resultOf(response: APIResponse): Promise<Json> {
  expect(response.status(), await response.text()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/json");
  const body = await response.json() as Json;
  expect(body.error, JSON.stringify(body)).toBeUndefined();
  return body.result;
}

let nextId = 10;

function callTool(
  client: APIRequestContext,
  name: string,
  args: Record<string, unknown>,
): Promise<APIResponse> {
  return rpc(client, {
    id: nextId++,
    method: "tools/call",
    params: { name, arguments: args },
  });
}

test(
  "[API-003] an owner connects an AI agent that works through the MCP endpoint within its token's grants",
  {
    annotation: { type: "flow", description: "API-003" },
  },
  async ({ page, playwright, request }) => {
    test.setTimeout(180_000);
    const email = `agent-${Date.now()}@example.test`;
    await registerVerified(request, {
      email,
      firstName: "Agent",
      lastName: "Owner",
      workspaceName: "Agent circle",
    }, bareToken);
    await signInAcceptingCompliance(page, email);
    const session = await (await page.request.get(`${origin}/api/v1/session`))
      .json() as { workspace: { id: string } };

    await page.goto("/app/settings/api");
    await expect(page.locator("body")).toHaveAttribute(
      "data-page-id",
      "settings.api-access",
    );
    const endpoint = `${origin}${MCP_PATH}`;
    await expect(page.getByLabel("Address", { exact: true })).toHaveValue(
      endpoint,
    );
    await expect(page.getByRole("main").getByRole("link", { name: "guide" }))
      .toHaveAttribute("href", "/docs/mcp");

    // It reads everything, and may add people besides.
    await page.getByRole("button", { name: "Create a token" }).click();
    const form = page.getByRole("dialog", { name: "Create a token" });
    await form.getByLabel("Name", { exact: true }).fill("Claude agent");
    await expect(form.getByRole("radio", { name: "Read everything" }))
      .toBeChecked();
    await form.getByRole("radio", { name: "Only what I choose" }).check();
    await form.getByRole("checkbox", { name: "Edit people" }).check();
    const granted = (await form.getByRole("checkbox", { checked: true })
      .evaluateAll((inputs) =>
        inputs.map((input) => (input as HTMLInputElement).value)
      )).sort();
    expect(granted).toContain("people:read");
    expect(granted).toContain("people:write");
    expect(granted).not.toContain("people:delete");
    expect(granted).not.toContain("gifts:write");
    await form.getByRole("button", { name: "Create token" }).click();
    const field = page.getByLabel("Token", { exact: true });
    await expect(field).toBeVisible();
    const secret = await field.inputValue();
    expect(secret).toMatch(/^kin_pat_[0-9a-f-]+\.[A-Za-z0-9_-]+$/);
    // The setup to paste has the new token and the address in it.
    for (const name of ["Claude Code command", "JSON configuration"]) {
      const setup = page.getByLabel(name, { exact: true });
      await expect(setup).toContainText(`Bearer ${secret}`);
      await expect(setup).toContainText(endpoint);
    }

    // A separate context: an MCP client has neither the session cookie nor an
    // Origin, only its bearer token.
    const agent = await playwright.request.newContext({
      baseURL: origin,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { Authorization: `Bearer ${secret}` },
    });
    let personId: string;
    try {
      const initialized = await resultOf(
        await rpc(agent, {
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: "api-003-agent", version: "1" },
          },
        }),
      );
      expect(initialized.protocolVersion).toBe(PROTOCOL_VERSION);
      expect(initialized.serverInfo.name).toBe("kinship");
      expect(initialized.capabilities.tools).toBeDefined();
      expect(
        (await rpc(agent, { method: "notifications/initialized" })).status(),
      ).toBe(202);

      const listed = await resultOf(
        await rpc(agent, { id: 2, method: "tools/list" }),
      );
      const names = (listed.tools as { name: string }[]).map(({ name }) =>
        name
      );
      for (const name of ["get_context", "list_people", "create_person"]) {
        expect(names, `${name} is listed`).toContain(name);
      }
      for (const name of ["create_gift", "delete_person"]) {
        expect(names, `${name} is not listed`).not.toContain(name);
      }

      const context = await resultOf(await callTool(agent, "get_context", {}));
      expect(context.isError, JSON.stringify(context)).not.toBe(true);
      expect(context.structuredContent).toMatchObject({
        role: "owner",
        token: { name: "Claude agent" },
        workspaceId: session.workspace.id,
      });
      expect([...context.structuredContent.token.scopes].sort()).toEqual(
        granted,
      );

      const person = {
        familyName: "Hopper",
        givenName: "Grace",
        isPartial: false,
        requestId: crypto.randomUUID(),
      };
      const created = await resultOf(
        await callTool(agent, "create_person", person),
      );
      expect(created.isError, JSON.stringify(created)).not.toBe(true);
      expect(created.structuredContent).toMatchObject({
        status: "created",
        person: { givenName: "Grace", familyName: "Hopper" },
      });
      personId = created.structuredContent.person.id;
      const replayed = await resultOf(
        await callTool(agent, "create_person", person),
      );
      expect(replayed.isError, JSON.stringify(replayed)).not.toBe(true);
      expect(replayed.structuredContent.person.id).toBe(personId);

      const directory = await resultOf(
        await callTool(agent, "list_people", { search: "Hopper" }),
      );
      expect(
        (directory.structuredContent.people as { id: string }[]).map(
          ({ id }) => id,
        ),
      ).toEqual([personId]);

      // An ungranted tool is not registered, so calling it by name is refused.
      const ungranted = await callTool(agent, "create_gift", {
        personId,
        name: "A book",
        status: "idea",
      });
      expect(ungranted.status()).toBe(200);
      const refusal = await ungranted.json() as Json;
      expect(
        refusal.error !== undefined || refusal.result?.isError === true,
        JSON.stringify(refusal),
      ).toBe(true);

      // The argument schema accepts an empty name; the route refuses it.
      const invalid = await resultOf(
        await callTool(agent, "create_person", {
          givenName: "",
          isPartial: false,
        }),
      );
      expect(invalid.isError).toBe(true);
      expect(invalid.structuredContent.code).toBe("validation_failed");
      expect(JSON.stringify(invalid.content)).toContain("validation_failed");
      expect(invalid.structuredContent.errors?.givenName).toBeTruthy();
    } finally {
      await agent.dispose();
    }

    // The browser sees what the agent made, attributed to the member.
    await page.goto("/app/people");
    await expect(page.getByRole("link", { name: "Grace Hopper" }))
      .toHaveAttribute("href", `/app/people/${personId}`);
    await page.goto("/app/settings/audit");
    const added = page.locator("#history-events li").filter({
      hasText: "You added Grace Hopper",
    });
    await expect(added).toHaveCount(1);
    await expect(added.getByRole("link", { name: "Grace Hopper" }))
      .toHaveAttribute("href", `/app/people/${personId}`);

    // Revoking the token in settings cuts the agent off at its next request.
    await page.goto("/app/settings/api");
    await revokeToken(page, "Claude agent");
    const revoked = await playwright.request.newContext({
      baseURL: origin,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: { Authorization: `Bearer ${secret}` },
    });
    try {
      const refused = await rpc(revoked, { id: 3, method: "tools/list" });
      expect(refused.status()).toBe(401);
      expect(refused.headers()["www-authenticate"]).toMatch(/^Bearer\b/);
    } finally {
      await revoked.dispose();
    }
  },
);

test(
  "[API-003] signed-out visitors read the assistant guide without JavaScript",
  {
    annotation: { type: "flow", description: "API-003" },
  },
  async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      baseURL: origin,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();
    try {
      await page.goto("/docs/mcp");
      await expect(page.locator("body")).toHaveAttribute(
        "data-page-id",
        "public.mcp-guide",
      );
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Assistant guide",
      );
      await expect(page.locator(".reference-meta")).toContainText(
        `POST ${MCP_PATH}`,
      );
      const example = page.getByRole("region", {
        name: "Claude Code command",
        exact: true,
      });
      await expect(example).toBeVisible();
      await expect(example).toContainText(MCP_PATH);
      await expect(example).toContainText("Authorization: Bearer");
      const tool = page.locator('[data-mcp-tool="get_context"]');
      await expect(tool).toBeVisible();
      await expect(tool.getByRole("heading", { name: "get_context" }))
        .toBeVisible();
      expect(await page.locator("[data-mcp-tool]").count()).toBeGreaterThan(1);
      await expect(page.locator("astro-island")).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
