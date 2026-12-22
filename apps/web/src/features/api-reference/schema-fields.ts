/**
 * What a JSON Schema asks for, in words: the tables of the API reference and
 * the assistant guide are built from it, never hydrated.
 */

/** The subset of JSON Schema that parameters and tool inputs use. */
export interface JsonSchema {
  readonly type?: string;
  readonly description?: string;
  readonly format?: string;
  readonly pattern?: string;
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly default?: unknown;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly $ref?: string;
  readonly $defs?: Readonly<Record<string, JsonSchema>>;
  readonly anyOf?: readonly JsonSchema[];
  readonly items?: JsonSchema;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
}

/** One field as the tables of the docs show it. */
export interface SchemaField {
  readonly name: string;
  readonly type: string;
  readonly required: boolean;
  readonly description?: string;
  readonly values?: readonly string[];
  readonly constraints: readonly string[];
}

type Definitions = Readonly<Record<string, JsonSchema>>;

function resolved(node: JsonSchema, defs: Definitions): JsonSchema {
  if (node.$ref === undefined) return node;
  const { $ref, ...rest } = node;
  return { ...defs[$ref.slice($ref.lastIndexOf("/") + 1)], ...rest };
}

function typeOf(node: JsonSchema, defs: Definitions): string {
  const schema = resolved(node, defs);
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.anyOf) {
    return schema.anyOf.map((member) => typeOf(member, defs)).join(" or ");
  }
  if (schema.type === "array") {
    return `array of ${typeOf(schema.items ?? {}, defs)}`;
  }
  if (schema.type === undefined) return "any";
  return schema.format ? `${schema.type} (${schema.format})` : schema.type;
}

function range(
  low: number | undefined,
  high: number | undefined,
  unit: string,
): string | undefined {
  const suffix = unit ? ` ${unit}` : "";
  if (low !== undefined && high !== undefined) {
    return unit ? `${low}–${high}${suffix}` : `from ${low} to ${high}`;
  }
  if (low !== undefined) return `at least ${low}${suffix}`;
  if (high !== undefined) return `at most ${high}${suffix}`;
  return undefined;
}

function constraintsOf(node: JsonSchema, defs: Definitions): string[] {
  const schema = resolved(node, defs);
  const constraints = [
    range(
      schema.minLength,
      schema.maxLength,
      schema.minLength === 1 && schema.maxLength === undefined
        ? "character"
        : "characters",
    ),
    range(schema.minimum, schema.maximum, ""),
    range(schema.minItems, schema.maxItems, "items"),
    schema.pattern !== undefined && schema.format === undefined
      ? `matches ${schema.pattern}`
      : undefined,
    schema.default !== undefined
      ? `default ${JSON.stringify(schema.default)}`
      : undefined,
  ].filter((constraint) => constraint !== undefined);
  for (const member of schema.anyOf ?? []) {
    constraints.push(...constraintsOf(member, defs));
  }
  return constraints;
}

function valuesOf(node: JsonSchema, defs: Definitions): string[] {
  const schema = resolved(node, defs);
  return [
    ...(schema.enum ?? []).map(String),
    ...(schema.anyOf ?? []).flatMap((member) => valuesOf(member, defs)),
    ...(schema.items ? valuesOf(schema.items, defs) : []),
  ];
}

function fieldsOf(
  object: JsonSchema,
  defs: Definitions,
  prefix: string,
): SchemaField[] {
  const required = new Set(object.required ?? []);
  return Object.entries(object.properties ?? {}).flatMap(([key, node]) => {
    const schema = resolved(node, defs);
    const values = valuesOf(schema, defs);
    const field: SchemaField = {
      constraints: constraintsOf(schema, defs),
      name: `${prefix}${key}`,
      required: required.has(key),
      type: typeOf(schema, defs),
      ...(schema.description === undefined
        ? {}
        : { description: schema.description }),
      ...(values.length === 0 ? {} : { values }),
    };
    const items = schema.items && resolved(schema.items, defs);
    return items?.type === "object"
      ? [field, ...fieldsOf(items, defs, `${prefix}${key}[].`)]
      : [field];
  });
}

/** An object's fields, members of a list of objects as `parent[].member`. */
export function schemaFields(schema: JsonSchema): readonly SchemaField[] {
  return fieldsOf(schema, schema.$defs ?? {}, "");
}
