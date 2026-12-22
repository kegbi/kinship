import { describe, expect, it } from "vitest";
import external from "../../../../../packages/contracts/openapi/external.json";
import { apiTokenScope } from "../../../../../packages/contracts/schemas/api_tokens.ts";
import {
  answerGroups,
  contentLabel,
  parameterFields,
  referencedSchemas,
  referenceOperations,
  referenceSchemas,
} from "./reference.ts";
import { GET, prerender } from "../../pages/docs/api/openapi.json.ts";

describe("public API contract presentation", () => {
  it("prerenders the exact generated external contract as a downloadable JSON response", async () => {
    expect(prerender).toBe(true);
    const response = GET();
    expect(response.headers.get("Content-Type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="kinship-openapi.json"',
    );
    expect(await response.json()).toEqual(external);
  });
  it("renders every generated operation and schema, without browser endpoints", () => {
    const published = Object.values(external.paths).flatMap(Object.keys);
    expect(published.length).toBeGreaterThan(0);
    expect(referenceOperations).toHaveLength(published.length);
    expect(referenceOperations.map(({ path, method }) => `${method} ${path}`))
      .toEqual(
        Object.entries(external.paths).flatMap(([path, methods]) =>
          Object.keys(methods).map((method) =>
            `${method.toUpperCase()} ${path}`
          )
        ),
      );
    expect(referenceSchemas).toEqual(
      Object.entries(external.components.schemas),
    );
    expect(
      referenceOperations.some(({ operation }) =>
        operation.operationId === "getPerson"
      ),
    ).toBe(false);
  });

  it("links nested references without flattening parent properties or refinements", () => {
    const value = {
      properties: { address: { $ref: "#/components/schemas/AddressFact" } },
      oneOf: [{ $ref: "#/components/schemas/RelationshipType" }],
      anyOf: [{ $ref: "#/components/schemas/AddressFact" }],
      dependentRequired: { label: ["reverseLabel"] },
    };
    expect(referencedSchemas(value)).toEqual([
      "AddressFact",
      "RelationshipType",
    ]);
    expect(value.properties.address).toEqual({
      $ref: "#/components/schemas/AddressFact",
    });
    expect(value.dependentRequired).toEqual({ label: ["reverseLabel"] });
    expect(referencedSchemas({ type: "boolean" })).toEqual([]);
  });
});

describe("MCP-W1 required grant per operation", () => {
  it("names each operation's grant from the generated contract, and every grant is a known scope", () => {
    const declared = Object.values(external.paths).flatMap((methods) =>
      Object.values(methods).map((operation) =>
        (operation as Record<string, unknown>)["x-kinship-token-scope"]
      )
    );
    expect(referenceOperations.map(({ tokenScope }) => tokenScope)).toEqual(
      declared,
    );
    expect(declared.some((scope) => scope !== undefined)).toBe(true);
    for (const { tokenScope } of referenceOperations) {
      if (tokenScope === undefined) continue;
      expect(apiTokenScope.options).toContain(tokenScope);
    }
    expect(
      referenceOperations.find(({ operation }) =>
        operation.operationId === "getTokenContext"
      )?.tokenScope,
    ).toBeUndefined();
  });
});

describe("what an operation takes and answers", () => {
  it("says where each parameter is sent, with its limits", () => {
    expect(parameterFields([
      {
        in: "path",
        name: "personId",
        required: true,
        schema: { format: "uuid", type: "string" },
      },
      {
        description: "How many.",
        in: "query",
        name: "limit",
        required: false,
        schema: { maximum: 50, type: "integer" },
      },
    ])).toEqual([
      {
        constraints: [],
        name: "personId",
        required: true,
        type: "string (uuid) in the path",
      },
      {
        constraints: ["at most 50"],
        description: "How many.",
        name: "limit",
        required: false,
        type: "integer in the query",
      },
    ]);
  });

  it("says answers that are alike once, and leaves no status out", () => {
    const problem = { description: "A problem" };
    expect(answerGroups({
      200: { description: "Done" },
      400: problem,
      401: { ...problem },
    })).toEqual([
      { answer: { description: "Done" }, statuses: "200" },
      { answer: problem, statuses: "400, 401" },
    ]);
    for (const { operation } of referenceOperations) {
      expect(
        answerGroups(operation.responses).flatMap(({ statuses }) =>
          statuses.split(", ")
        ).sort(),
      ).toEqual(Object.keys(operation.responses).sort());
    }
  });

  it("MCP-C4 gives every code region of the page its own name", () => {
    const names = referenceOperations.flatMap(({ operation }) => {
      const contents = (label: string, content: object = {}) =>
        Object.keys(content).map((media, _index, all) =>
          contentLabel(label, media, all.length)
        );
      return [
        ...contents(
          `${operation.operationId} request body`,
          operation.requestBody?.content,
        ),
        ...answerGroups(operation.responses).flatMap(({ answer, statuses }) => [
          ...contents(
            `${operation.operationId} ${statuses} response`,
            answer.content,
          ),
          ...(answer.headers
            ? [`${operation.operationId} ${statuses} response headers`]
            : []),
        ]),
      ];
    });
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
  });
});
