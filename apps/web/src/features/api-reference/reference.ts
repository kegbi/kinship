/** Build-time presentation of the generated bearer contract; never hydrated. */
import external from "../../../../../packages/contracts/openapi/external.json";
import {
  type JsonSchema,
  type SchemaField,
  schemaFields,
} from "./schema-fields.ts";

export interface ReferenceOperation {
  readonly operationId: string;
  readonly description: string;
  /** What a token must allow; absent when any valid token will do. */
  readonly "x-kinship-token-scope"?: string;
  readonly parameters?: readonly {
    readonly name: string;
    readonly in: string;
    readonly required: boolean;
    readonly description?: string;
    readonly schema: Record<string, unknown>;
  }[];
  readonly requestBody?: {
    readonly required: boolean;
    readonly content: Readonly<
      Record<string, { readonly schema: Record<string, unknown> }>
    >;
  };
  readonly responses: Readonly<
    Record<string, {
      readonly description: string;
      readonly headers?: Record<string, unknown>;
      readonly content?: Readonly<
        Record<string, { readonly schema: Record<string, unknown> }>
      >;
    }>
  >;
}

// The generated JSON is checked byte-for-byte against the executable schemas.
const paths: Readonly<
  Record<string, Readonly<Record<string, ReferenceOperation>>>
> = external.paths;

export const referenceOperations = Object.entries(paths).flatMap((
  [path, methods],
) =>
  Object.entries(methods).map(([method, operation]) => ({
    path,
    method: method.toUpperCase(),
    operation,
    tokenScope: operation["x-kinship-token-scope"],
  }))
);

export const referenceSchemas = Object.entries(external.components.schemas);

/** An operation's parameters in words, each with the place it is sent in. */
export function parameterFields(
  parameters: NonNullable<ReferenceOperation["parameters"]>,
): readonly SchemaField[] {
  return parameters.flatMap((
    { description, in: place, name, required, schema },
  ) =>
    schemaFields({
      $defs: external.components.schemas as unknown as Record<
        string,
        JsonSchema
      >,
      properties: {
        [name]: { ...schema, ...(description ? { description } : {}) },
      },
      required: required ? [name] : [],
    }).map((field) => ({ ...field, type: `${field.type} in the ${place}` }))
  );
}

type Answer = ReferenceOperation["responses"][string];

/** An operation's answers; statuses that are answered alike are one. */
export function answerGroups(
  responses: ReferenceOperation["responses"],
): readonly { readonly answer: Answer; readonly statuses: string }[] {
  const alike = new Map<string, { answer: Answer; statuses: string }>();
  for (const [status, answer] of Object.entries(responses)) {
    const key = JSON.stringify(answer);
    const group = alike.get(key);
    if (group) group.statuses += `, ${status}`;
    else alike.set(key, { answer, statuses: status });
  }
  return [...alike.values()];
}

/** Links alongside exact JSON keep union refinements and parent fields intact. */
export function referencedSchemas(value: object): readonly string[] {
  return [
    ...new Set(
      [
        ...JSON.stringify(value).matchAll(
          /"\$ref":"#\/components\/schemas\/([^"/]+)"/g,
        ),
      ]
        .map((match) => match[1]!),
    ),
  ];
}

/**
 * The accessible name of one body or response code region. A body or
 * response offered in several media types (a file upload or download) shows
 * one region per type, so each names its type to stay distinguishable.
 */
export function contentLabel(
  base: string,
  media: string,
  mediaTypes: number,
): string {
  return mediaTypes > 1 ? `${base} (${media})` : base;
}
