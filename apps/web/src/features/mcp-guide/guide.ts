/**
 * Build-time presentation of the generated agent tool catalog (MCP-C3) for
 * the public assistant guide; never hydrated. Everything the guide says about a
 * tool — its permission, annotations, route, and input — is read from
 * `packages/contracts/mcp/tools.json`, so the page cannot drift from the
 * catalog the endpoint serves.
 */
import catalog from "../../../../../packages/contracts/mcp/tools.json";
import { referenceOperations } from "../api-reference/reference.ts";
import {
  type JsonSchema,
  type SchemaField,
  schemaFields,
} from "../api-reference/schema-fields.ts";
import {
  API_TOKEN_SCOPE_CHOICES,
  API_TOKEN_SCOPE_GROUPS,
  type ScopeCaution,
  scopeLabel,
} from "../settings/api-access/api-access.ts";

export interface McpToolRoute {
  readonly operationId: string;
  readonly method: string;
  readonly path: string;
}

export interface McpTool {
  readonly name: string;
  readonly area: string;
  readonly title: string;
  readonly description: string;
  /** What a token must allow to see and call the tool; `null` is any token. */
  readonly scope: string | null;
  readonly annotations: {
    readonly readOnlyHint: boolean;
    readonly destructiveHint: boolean;
    readonly idempotentHint: boolean;
    readonly openWorldHint: boolean;
  };
  readonly route: McpToolRoute;
  readonly inputSchema: JsonSchema;
}

export interface McpCatalog {
  readonly endpoint: { readonly method: string; readonly path: string };
  readonly instructions: string;
  readonly areas: readonly {
    readonly id: string;
    readonly title: string;
    readonly tools: readonly string[];
  }[];
  readonly tools: readonly McpTool[];
}

// The generated JSON is checked against the tool definitions by
// `contracts:check`; its schemas are wider than this reader needs.
export const mcpCatalog = catalog as unknown as McpCatalog;

/** What a tool does to the data, in words. */
export interface ToolTraits {
  readonly destructive: boolean;
  readonly words: readonly string[];
}

export function toolTraits(annotations: McpTool["annotations"]): ToolTraits {
  const words = [
    annotations.destructiveHint
      ? "Destructive"
      : annotations.readOnlyHint
      ? "Read-only"
      : "Changes data",
  ];
  if (annotations.idempotentHint) words.push("Idempotent");
  if (annotations.openWorldHint) words.push("Reaches beyond Kinship");
  return { destructive: annotations.destructiveHint, words };
}

/** The `/docs/api` anchor of the REST operation a tool calls, when published. */
export function operationLink(
  route: McpToolRoute,
  operations: readonly {
    readonly operation: { readonly operationId: string };
  }[] = referenceOperations,
): string | undefined {
  return operations.some(({ operation }) =>
      operation.operationId === route.operationId
    )
    ? `/docs/api#${route.operationId}`
    : undefined;
}

/** One tool as the reference renders it. */
export interface GuideTool {
  readonly tool: McpTool;
  readonly traits: ToolTraits;
  readonly operationHref: string | undefined;
  readonly fields: readonly SchemaField[];
}

export interface GuideArea {
  readonly id: string;
  readonly title: string;
  readonly tools: readonly GuideTool[];
}

/** An area is called what the settings call it, where a token is made. */
const SETTINGS_TITLES = new Map<string, string>(
  API_TOKEN_SCOPE_GROUPS.map(({ id, title }) => [id, title]),
);

/**
 * The catalog's tools by area, in the catalog's area order. A tool whose area
 * the catalog does not list still appears, under its area's id.
 */
export function guideAreas(
  source: McpCatalog = mcpCatalog,
): readonly GuideArea[] {
  const known = source.areas.map(({ id, title }) => ({
    id,
    title: SETTINGS_TITLES.get(id) ?? title,
  }));
  const extra = [...new Set(source.tools.map(({ area }) => area))]
    .filter((id) => !known.some((area) => area.id === id))
    .map((id) => ({ id, title: id }));
  return [...known, ...extra].map(({ id, title }) => ({
    id,
    title,
    tools: source.tools.filter((tool) => tool.area === id).map((tool) => ({
      fields: schemaFields(tool.inputSchema),
      operationHref: operationLink(tool.route),
      tool,
      traits: toolTraits(tool.annotations),
    })),
  })).filter(({ tools }) => tools.length > 0);
}

/** Every tool the reference renders, in order: exactly the catalog's tools. */
export function guideTools(
  source: McpCatalog = mcpCatalog,
): readonly GuideTool[] {
  return guideAreas(source).flatMap(({ tools }) => tools);
}

/** The tools whose input takes a `requestId` retry key, in catalog order. */
export function retryKeyTools(
  source: McpCatalog = mcpCatalog,
): readonly string[] {
  return guideTools(source).filter(({ fields }) =>
    fields.some(({ name }) => name === "requestId")
  ).map(({ tool }) => tool.name);
}

/** A permission and the tools it unlocks, grouped by catalog area. */
export interface GrantRow {
  readonly scope: string | null;
  readonly label: string;
  readonly caution?: ScopeCaution;
  readonly areas: readonly {
    readonly id: string;
    readonly title: string;
    readonly tools: readonly {
      readonly name: string;
      readonly destructive: boolean;
    }[];
  }[];
}

export interface GrantSection {
  readonly id: string;
  readonly title: string;
  readonly grants: readonly GrantRow[];
}

/**
 * Every permission a token can have, by the settings' areas, with the tools
 * each one unlocks; first the tools any token may call, and last whatever a
 * tool needs that the settings do not describe.
 */
export function grantSections(
  source: McpCatalog = mcpCatalog,
): readonly GrantSection[] {
  const areas = guideAreas(source);
  const row = (
    scope: string | null,
    rest: Omit<GrantRow, "scope" | "areas">,
  ): GrantRow => ({
    scope,
    ...rest,
    areas: areas.map(({ id, title, tools }) => ({
      id,
      title,
      tools: tools.filter(({ tool }) => tool.scope === scope).map((
        { tool, traits },
      ) => ({ destructive: traits.destructive, name: tool.name })),
    })).filter(({ tools }) => tools.length > 0),
  });
  const known = new Set<string>(
    API_TOKEN_SCOPE_CHOICES.map(({ scope }) => scope),
  );
  const unknown = [
    ...new Set(
      source.tools.flatMap(({ scope }) =>
        scope === null || known.has(scope) ? [] : [scope]
      ),
    ),
  ];
  const sections: GrantSection[] = API_TOKEN_SCOPE_GROUPS.map((
    { id, title },
  ) => ({
    grants: API_TOKEN_SCOPE_CHOICES.filter(({ group }) => group === id).map((
      { scope, label, caution },
    ) => row(scope, { label, ...(caution ? { caution } : {}) })),
    id,
    title,
  }));
  if (source.tools.some(({ scope }) => scope === null)) {
    sections.unshift({
      grants: [row(null, { label: "Any valid token" })],
      id: "any",
      title: "No permission needed",
    });
  }
  if (unknown.length > 0) {
    sections.push({
      grants: unknown.map((scope) => row(scope, { label: scopeLabel(scope) })),
      id: "other",
      title: "Others",
    });
  }
  return sections;
}
