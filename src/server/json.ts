/**
 * JSON as it arrives, before anything is made of it. What a model answers,
 * what a browser sends and what another service says back are each read into
 * this first. Whoever asked then takes the fields it knows, with the checks
 * below, so nothing that came from outside is ever simply believed.
 */

/** Anything JSON can hold. */
export type Json = string | number | boolean | null | Json[] | JsonObject;

/** A JSON object: named fields, each of which may hold anything JSON can. */
export interface JsonObject {
  [field: string]: Json;
}

export const isText = (value: Json | undefined): value is string =>
  typeof value === "string";

export const isNumber = (value: Json | undefined): value is number =>
  typeof value === "number";

export const isList = (value: Json | undefined): value is Json[] =>
  Array.isArray(value);

export const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads JSON from text. Undefined if the text is not JSON. */
export const readJson = (text: string): Json | undefined => {
  try {
    const read: Json = JSON.parse(text);

    return read;
  } catch {
    return undefined;
  }
};

/** Reads a JSON object from text, or from a value that already is one. */
export const readRecord = (value: Json | undefined): JsonObject | null => {
  if (isObject(value)) {
    return value;
  }

  const read = isText(value) ? readJson(value) : undefined;

  return isObject(read) ? read : null;
};

/** A kind of value, as JSON Schema names it. */
type SchemaKind =
  | "array"
  | "boolean"
  | "integer"
  | "null"
  | "number"
  | "object"
  | "string";

/** The fields of an object in a schema, each with a schema of its own. */
export interface SchemaFields {
  [field: string]: Schema;
}

/**
 * As much of JSON Schema as a model's answer is described in. It is a type
 * and not an interface so that it can be handed to OpenAI's client, which
 * asks for an object with any fields at all.
 */
// oxlint-disable-next-line typescript/consistent-type-definitions -- see above
export type Schema = {
  additionalProperties?: boolean;
  anyOf?: Schema[];
  description?: string;
  enum?: string[];
  items?: Schema;
  properties?: SchemaFields;
  required?: string[];
  type?: SchemaKind | SchemaKind[];
};
