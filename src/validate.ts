import {
  EnvCheckError,
  type FormatEnvIssuesOptions,
  type ValidationIssue,
} from "./error";
import { reportInvalidRaw, type EnvSchema, type InferSchema } from "./rules";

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

// Accept record objects (including null-prototype and cross-realm maps),
// but not arrays, primitives or unrelated built-in objects.
function isRecord(value: unknown): boolean {
  return value !== null && typeof value === "object" &&
    !Array.isArray(value) && Object.prototype.toString.call(value) === "[object Object]";
}

export function safeValidateEnv<TSchema extends EnvSchema>(
  schema: TSchema,
  options: ValidateEnvOptions = {},
): SafeValidateEnvResult<TSchema> {
  if (!isRecord(schema)) {
    throw new TypeError("Schema must be an object mapping environment names to rules.");
  }
  if (Object.getOwnPropertySymbols(schema).some((key) =>
    Object.prototype.propertyIsEnumerable.call(schema, key))) {
    throw new TypeError("Schema keys must be string environment names.");
  }
  if (!isRecord(options)) {
    throw new TypeError("Validation options must be an object.");
  }
  const providedEnv = options.env;
  if (providedEnv !== undefined && !isRecord(providedEnv)) {
    throw new TypeError("options.env must be an object mapping environment names to values.");
  }
  const env = providedEnv === undefined ? process.env : providedEnv;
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
    // Custom rule implementations receive the same string | undefined contract
    // as built-ins, even when callers supply a malformed JavaScript env map.
    if (raw !== undefined && typeof raw !== "string") {
      reportInvalidRaw(rule, name, issues);
      continue;
    }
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
