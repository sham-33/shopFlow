import { z } from 'zod';

/** Parts of JSON schema that the API's strict tools do not accept. Zod still checks them. */
const UNSUPPORTED_KEYWORDS = [
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
  'uniqueItems',
] as const;

/** A tool's zod schema as the JSON schema the model sees. */
export function toInputJsonSchema(schema: z.ZodObject): Record<string, unknown> {
  const { $schema: _dialect, ...jsonSchema } = z.toJSONSchema(schema, {
    io: 'input',
    override: ({ jsonSchema: part }) => {
      for (const keyword of UNSUPPORTED_KEYWORDS) {
        delete part[keyword];
      }
    },
  });
  return jsonSchema;
}
