import { describe, expect, it } from "vitest";
import { schemaFields } from "./schema-fields.ts";

describe("MCP-C3 fields from JSON Schema", () => {
  it("reads names, types, required, descriptions, enum values, and constraints", () => {
    const fields = schemaFields({
      type: "object",
      $defs: {
        Section: { type: "string", enum: ["addresses", "pets"] },
      },
      properties: {
        section: { $ref: "#/$defs/Section" },
        givenName: {
          type: "string",
          description: "First name.",
          minLength: 1,
          maxLength: 200,
        },
        nickname: { type: "string", maxLength: 200 },
        code: { type: "string", minLength: 2 },
        id: {
          type: "string",
          format: "uuid",
          pattern: "^[0-9a-f-]+$",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        page: { type: "integer", minimum: 1 },
        top: { type: "integer", maximum: 9 },
        status: { type: "string", enum: ["active", "archived"] },
        confirmed: { type: "boolean", const: true },
        body: { type: "string", pattern: "\\S" },
        dueAt: {
          anyOf: [
            { type: "string", format: "date-time", maxLength: 40 },
            { type: "null" },
          ],
        },
        genderId: {
          anyOf: [{ type: "string", format: "uuid" }, {
            type: "string",
            const: "",
          }],
        },
        ids: {
          type: "array",
          minItems: 1,
          maxItems: 50,
          items: { type: "string", format: "uuid" },
        },
        few: { type: "array", maxItems: 3, items: { $ref: "#/$defs/Section" } },
        some: { type: "array", minItems: 2, items: {} },
        loose: {},
      },
      required: ["givenName", "section"],
    });
    const byName = new Map(fields.map((field) => [field.name, field]));
    expect(fields.map(({ name }) => name)).toEqual([
      "section",
      "givenName",
      "nickname",
      "code",
      "id",
      "limit",
      "page",
      "top",
      "status",
      "confirmed",
      "body",
      "dueAt",
      "genderId",
      "ids",
      "few",
      "some",
      "loose",
    ]);
    expect(byName.get("section")).toEqual({
      constraints: [],
      name: "section",
      required: true,
      type: "string",
      values: ["addresses", "pets"],
    });
    expect(byName.get("givenName")).toEqual({
      constraints: ["1–200 characters"],
      description: "First name.",
      name: "givenName",
      required: true,
      type: "string",
    });
    expect(byName.get("nickname")?.constraints).toEqual([
      "at most 200 characters",
    ]);
    expect(byName.get("code")?.constraints).toEqual(["at least 2 characters"]);
    expect(byName.get("id")).toMatchObject({
      constraints: [],
      required: false,
      type: "string (uuid)",
    });
    expect(byName.get("limit")?.constraints).toEqual([
      "from 1 to 50",
      "default 20",
    ]);
    expect(byName.get("page")?.constraints).toEqual(["at least 1"]);
    expect(byName.get("top")?.constraints).toEqual(["at most 9"]);
    expect(byName.get("status")?.values).toEqual(["active", "archived"]);
    expect(byName.get("confirmed")?.type).toBe("true");
    expect(byName.get("body")?.constraints).toEqual(["matches \\S"]);
    expect(byName.get("dueAt")).toMatchObject({
      constraints: ["at most 40 characters"],
      type: "string (date-time) or null",
    });
    expect(byName.get("genderId")?.type).toBe('string (uuid) or ""');
    expect(byName.get("ids")).toMatchObject({
      constraints: ["1–50 items"],
      type: "array of string (uuid)",
    });
    expect(byName.get("few")).toMatchObject({
      constraints: ["at most 3 items"],
      type: "array of string",
      values: ["addresses", "pets"],
    });
    expect(byName.get("some")).toMatchObject({
      constraints: ["at least 2 items"],
      type: "array of any",
    });
    expect(byName.get("loose")?.type).toBe("any");
  });

  it("expands an array of objects into its members", () => {
    const fields = schemaFields({
      type: "object",
      properties: {
        messages: {
          type: "array",
          items: {
            type: "object",
            properties: {
              content: { type: "string", maxLength: 10 },
              direction: { type: "string", enum: ["inbound", "outbound"] },
            },
            required: ["content"],
          },
        },
      },
    });
    expect(fields.map(({ name, type, required }) => [name, type, required]))
      .toEqual([
        ["messages", "array of object", false],
        ["messages[].content", "string", true],
        ["messages[].direction", "string", false],
      ]);
  });

  it("reads an object with no properties as no input", () => {
    expect(schemaFields({ type: "object" })).toEqual([]);
    expect(schemaFields({ type: "object", properties: {} })).toEqual([]);
  });
});
