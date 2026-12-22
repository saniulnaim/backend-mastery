import { Body, Query } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';
import { StandardSchemaPipe } from '../pipes/standard-schema.pipe.js';

type JsonSchema = Record<string, unknown>;

/** JSON Schema for what the client sends (before defaults and transforms). */
function inputSchema(schema: z.ZodType): JsonSchema {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'input',
    unrepresentable: 'any',
  });
  return jsonSchema;
}

function methodDescriptor(target: object, key: string | symbol) {
  return Object.getOwnPropertyDescriptor(target, key)!;
}

/**
 * `@Body()` validated by a Zod schema. The same schema is published as the
 * request body in the OpenAPI document, so the docs cannot drift from the
 * validation.
 */
export function ZodBody(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Body(new StandardSchemaPipe(schema))(target, key, index);
    ApiBody({ schema: inputSchema(schema) })(
      target,
      key!,
      methodDescriptor(target, key!),
    );
  };
}

/**
 * `@Query()` validated by a Zod object schema. Each property is published as
 * a query parameter in the OpenAPI document.
 */
export function ZodQuery(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Query(new StandardSchemaPipe(schema))(target, key, index);

    const { properties = {}, required = [] } = inputSchema(schema) as {
      properties?: Record<string, JsonSchema>;
      required?: string[];
    };
    for (const [name, property] of Object.entries(properties)) {
      ApiQuery({
        name,
        required: required.includes(name),
        schema: property,
      })(target, key!, methodDescriptor(target, key!));
    }
  };
}
