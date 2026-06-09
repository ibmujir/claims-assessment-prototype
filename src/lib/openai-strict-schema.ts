// OpenAI's `response_format: { type: "json_schema", strict: true }` enforces
// the schema during decoding — but requires every object to have ALL its
// properties listed in `required`, with optional fields modeled as nullable
// unions. This helper takes our existing Anthropic-style schemas (which use
// optional `required` lists freely) and rewrites them to satisfy OpenAI's
// strict-mode contract, so we get the strong shape guarantee without
// maintaining two parallel schema definitions.

type JSONSchema = Record<string, unknown>;

export function toOpenAIStrictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(toOpenAIStrictSchema);
  }
  if (schema === null || typeof schema !== "object") {
    return schema;
  }

  const obj = schema as JSONSchema;
  const result: JSONSchema = {};

  // Recurse into every field first so nested schemas are processed too.
  for (const [key, value] of Object.entries(obj)) {
    if (key === "properties" && value !== null && typeof value === "object") {
      const newProps: Record<string, unknown> = {};
      for (const [propKey, propValue] of Object.entries(value)) {
        newProps[propKey] = toOpenAIStrictSchema(propValue);
      }
      result[key] = newProps;
    } else {
      result[key] = toOpenAIStrictSchema(value);
    }
  }

  // Strict-mode rewrites only apply to object schemas with properties.
  if (
    result.type === "object" &&
    result.properties !== undefined &&
    typeof result.properties === "object" &&
    result.properties !== null
  ) {
    const properties = result.properties as Record<string, unknown>;
    const allKeys = Object.keys(properties);
    const originalRequired = new Set(
      Array.isArray(result.required) ? (result.required as string[]) : [],
    );

    // Anything previously optional becomes nullable.
    for (const key of allKeys) {
      if (!originalRequired.has(key)) {
        properties[key] = makeNullable(properties[key]);
      }
    }

    result.required = allKeys;
    result.additionalProperties = false;
  }

  return result;
}

function makeNullable(schema: unknown): unknown {
  if (schema === null || typeof schema !== "object") {
    return schema;
  }
  const obj = { ...(schema as JSONSchema) };

  if (obj.type !== undefined) {
    if (Array.isArray(obj.type)) {
      if (!obj.type.includes("null")) {
        obj.type = [...(obj.type as string[]), "null"];
      }
      return obj;
    }
    if (typeof obj.type === "string") {
      obj.type = [obj.type, "null"];
      return obj;
    }
  }

  if (Array.isArray(obj.anyOf)) {
    const hasNull = (obj.anyOf as JSONSchema[]).some(
      (s) => (s as JSONSchema).type === "null",
    );
    if (!hasNull) {
      obj.anyOf = [...obj.anyOf, { type: "null" }];
    }
    return obj;
  }

  // No type / anyOf to extend — wrap the whole thing in an anyOf-with-null.
  return { anyOf: [obj, { type: "null" }] };
}
