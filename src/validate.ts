import {
  EnvCheckError,
  type FormatEnvIssuesOptions,
  type ValidationIssue,
} from "./error";
import type { EnvSchema, InferSchema } from "./rules";

export interface ValidateEnvOptions extends FormatEnvIssuesOptions {
  env?: Record<string, string | undefined>;
}

export type SafeValidateEnvResult<TSchema extends EnvSchema> =
  | {
      success: true;
      data: InferSchema<TSchema>;
    }
  | {
      success: false;
      issues: ValidationIssue[];
    };

export function safeValidateEnv<TSchema extends EnvSchema>(
  schema: TSchema,
  options: ValidateEnvOptions = {},
): SafeValidateEnvResult<TSchema> {
  const env = options.env ?? process.env;
  const issues: ValidationIssue[] = [];
  const data = {} as InferSchema<TSchema>;

  for (const key of Object.keys(schema) as Array<keyof TSchema>) {
    const rule = schema[key];
    const name = String(key);
    if (!rule || typeof rule.parse !== "function") {
      throw new TypeError(`Invalid environment rule for ${name}: expected a parse function.`);
    }
    const previousIssueCount = issues.length;
    const raw = Object.prototype.hasOwnProperty.call(env, name) ? env[name] : undefined;
    const value = rule.parse(name, raw, issues);

    if (issues.length === previousIssueCount) {
      Object.defineProperty(data, name, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  if (issues.length > 0) {
    return {
      issues,
      success: false,
    };
  }

  return {
    data,
    success: true,
  };
}

export function validateEnv<TSchema extends EnvSchema>(
  schema: TSchema,
  options: ValidateEnvOptions = {},
): InferSchema<TSchema> {
  const result = safeValidateEnv(schema, options);

  if (!result.success) {
    throw new EnvCheckError(result.issues, {
      ...(options.heading !== undefined ? { heading: options.heading } : {}),
      ...(options.source !== undefined ? { source: options.source } : {}),
    });
  }

  return result.data;
}
