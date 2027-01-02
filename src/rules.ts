import { types } from "node:util";
import type { ValidationIssue, ValidationIssueCode } from "./error";

interface CommonRuleState<TParsed> {
  optional: boolean;
  defaultValue?: TParsed;
  description?: string;
  example?: string;
}

interface StringRuleState {
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  patternLabel?: string;
}

interface NumberRuleState {
  min?: number;
  max?: number;
  intOnly?: boolean;
}

type ResolvedRaw<TParsed> =
  | { kind: "value"; raw: string }
  | { kind: "default"; value: TParsed }
  | { kind: "undefined" }
  | { kind: "error" };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const BOOLEAN_TRUE_VALUES = new Set(["1", "true", "yes", "on"]);
const BOOLEAN_FALSE_VALUES = new Set(["0", "false", "no", "off"]);

// Number() can round a decimal fraction to an integer or underflow to zero.
// Check the mathematical decimal scale before accepting an integer rule.
// Radix-prefixed integer syntax is already handled by Number + isSafeInteger.
function isExactIntegerText(raw: string): boolean {
  const match = /^[+-]?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw.trim());
  if (!match) return true;
  const fraction = match[2] ?? match[3] ?? "";
  const digits = (match[1] ?? "") + fraction;
  let end = digits.length;
  while (end > 0 && digits.charCodeAt(end - 1) === 48) end--;
  if (end === 0) return true; // Zero remains zero at any decimal scale.
  const trailingZeros = digits.length - end;
  return Number(match[4] ?? "0") >= fraction.length - trailingZeros;
}

export interface EnvRule<TOutput> {
  readonly _output?: TOutput;
  parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined;
}

export type InferRule<TRule> = TRule extends EnvRule<infer TOutput>
  ? TOutput
  : never;

export type EnvSchema = Record<string, EnvRule<unknown>>;

export type InferSchema<TSchema extends EnvSchema> = {
  [TKey in keyof TSchema]: InferRule<TSchema[TKey]>;
};

function invalidRawIssue(key: string): Omit<ValidationIssue, "rule"> {
  return {
    code: "invalid_type",
    expected: "a string environment value",
    key,
    message: `${key} must be a string environment value.`,
  };
}

// Keep diagnostics from built-in rules identical at the entry point and
// when their public parse method is called directly.
const addInvalidRawIssue = Symbol.for("@naloam/env-check/addInvalidRawIssue");

export function reportInvalidRaw(
  rule: EnvRule<unknown>,
  key: string,
  issues: ValidationIssue[],
): void {
  // ESM and CJS entry points can coexist in the same process.
  const reporter = (rule as Partial<BaseRule<unknown, unknown>>)[addInvalidRawIssue];
  if (typeof reporter === "function") {
    reporter.call(rule, key, issues);
  } else {
    issues.push({ ...invalidRawIssue(key), rule: "custom" });
  }
}

abstract class BaseRule<TParsed, TOutput> implements EnvRule<TOutput> {
  public declare readonly _output?: TOutput;

  protected constructor(
    protected readonly rule: string,
    protected readonly common: CommonRuleState<TParsed>,
    private readonly defaultType: "string" | "number" | "boolean",
  ) {}

  public abstract parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined;

  protected resolveRaw(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
    expected: string,
  ): ResolvedRaw<TParsed> {
    if (raw !== undefined) {
      // Custom environment maps passed by JavaScript callers may contain
      // non-string values. Do not coerce them or bypass defaults/constraints.
      if (typeof raw !== "string") {
        this[addInvalidRawIssue](key, issues);
        return { kind: "error" };
      }
      return { kind: "value", raw };
    }

    if (this.common.defaultValue !== undefined) {
      // The public TypeScript signatures do not protect JavaScript callers.
      // Reject wrong primitive types before a rule can coerce or return them.
      if (typeof this.common.defaultValue !== this.defaultType) {
        this.pushIssue(issues, {
          code: "invalid_type",
          expected,
          key,
          message: `Default value for ${key} must be ${expected}.`,
        });
        return { kind: "error" };
      }
      return { kind: "default", value: this.common.defaultValue };
    }

    if (this.common.optional) {
      return { kind: "undefined" };
    }

    this.pushIssue(issues, {
      code: "missing",
      expected,
      key,
      message: `${key} is required.`,
    });
    return { kind: "error" };
  }

  public [addInvalidRawIssue](key: string, issues: ValidationIssue[]): void {
    this.pushIssue(issues, invalidRawIssue(key));
  }

  protected pushIssue(
    issues: ValidationIssue[],
    issue: Omit<ValidationIssue, "rule" | "description" | "example">,
  ): void {
    const nextIssue: ValidationIssue = {
      ...issue,
      rule: this.rule,
    };

    if (this.common.description !== undefined) {
      nextIssue.description = this.common.description;
    }

    if (this.common.example !== undefined) {
      nextIssue.example = this.common.example;
    }

    issues.push(nextIssue);
  }
}

export class StringRule<TOutput = string> extends BaseRule<string, TOutput> {
  public constructor(
    private readonly state: StringRuleState = {},
    common: CommonRuleState<string> = { optional: false },
  ) {
    super("string", common, "string");
  }

  public optional(): StringRule<TOutput | undefined> {
    return new StringRule<TOutput | undefined>(this.state, {
      ...this.common,
      optional: true,
    });
  }

  public default(value: string): StringRule<Exclude<TOutput, undefined>> {
    return new StringRule<Exclude<TOutput, undefined>>(this.state, {
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): StringRule<TOutput> {
    return new StringRule<TOutput>(this.state, {
      ...this.common,
      description,
    });
  }

  public example(example: string): StringRule<TOutput> {
    return new StringRule<TOutput>(this.state, {
      ...this.common,
      example,
    });
  }

  public minLength(minLength: number): StringRule<TOutput> {
    if (!Number.isSafeInteger(minLength) || minLength < 0) {
      throw new TypeError("minLength requires a non-negative safe integer.");
    }
    return new StringRule<TOutput>(
      {
        ...this.state,
        minLength,
      },
      this.common,
    );
  }

  public maxLength(maxLength: number): StringRule<TOutput> {
    if (!Number.isSafeInteger(maxLength) || maxLength < 0) {
      throw new TypeError("maxLength requires a non-negative safe integer.");
    }
    return new StringRule<TOutput>(
      {
        ...this.state,
        maxLength,
      },
      this.common,
    );
  }

  public pattern(pattern: RegExp, label?: string): StringRule<TOutput> {
    if (!types.isRegExp(pattern)) {
      throw new TypeError("pattern requires a RegExp.");
    }
    // Snapshot the native source/flags. Calling compile() or modifying lastIndex
    // on the caller's RegExp must not mutate this rule. Clear the old label when
    // a new pattern is supplied without one.
    const { patternLabel: _previousLabel, ...state } = this.state;
    return new StringRule<TOutput>(
      {
        ...state,
        pattern: new RegExp(pattern.source, pattern.flags),
        ...(label !== undefined ? { patternLabel: label } : {}),
      },
      this.common,
    );
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const resolved = this.resolveRaw(key, raw, issues, "a string");

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const value = resolved.kind === "default" ? resolved.value : resolved.raw;
    const subject =
      resolved.kind === "default" ? `Default value for ${key}` : key;

    if (
      this.state.minLength !== undefined &&
      value.length < this.state.minLength
    ) {
      this.pushIssue(issues, {
        code: "too_small",
        expected: `at least ${this.state.minLength} characters`,
        key,
        message: `${subject} must be at least ${this.state.minLength} characters long.`,
        received: value,
      });
      return undefined;
    }

    if (
      this.state.maxLength !== undefined &&
      value.length > this.state.maxLength
    ) {
      this.pushIssue(issues, {
        code: "too_big",
        expected: `at most ${this.state.maxLength} characters`,
        key,
        message: `${subject} must be at most ${this.state.maxLength} characters long.`,
        received: value,
      });
      return undefined;
    }

    const pattern = this.state.pattern;
    if (pattern) {
      // Stateful flags update lastIndex. Match from zero on a private copy.
      const matcher = pattern.global || pattern.sticky ? new RegExp(pattern) : pattern;
      if (!matcher.test(value)) {
        this.pushIssue(issues, {
          code: "invalid_format",
          expected: this.state.patternLabel ?? `pattern ${pattern}`,
          key,
          message: `${subject} does not match the expected pattern.`,
          received: value,
        });
        return undefined;
      }
    }

    return value as TOutput;
  }
}

export class NumberRule<TOutput = number> extends BaseRule<number, TOutput> {
  public constructor(
    private readonly state: NumberRuleState = {},
    common: CommonRuleState<number> = { optional: false },
  ) {
    super("number", common, "number");
  }

  public optional(): NumberRule<TOutput | undefined> {
    return new NumberRule<TOutput | undefined>(this.state, {
      ...this.common,
      optional: true,
    });
  }

  public default(value: number): NumberRule<Exclude<TOutput, undefined>> {
    return new NumberRule<Exclude<TOutput, undefined>>(this.state, {
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): NumberRule<TOutput> {
    return new NumberRule<TOutput>(this.state, {
      ...this.common,
      description,
    });
  }

  public example(example: string): NumberRule<TOutput> {
    return new NumberRule<TOutput>(this.state, {
      ...this.common,
      example,
    });
  }

  public min(min: number): NumberRule<TOutput> {
    if (!Number.isFinite(min)) {
      throw new TypeError("min requires a finite number.");
    }
    return new NumberRule<TOutput>(
      {
        ...this.state,
        min,
      },
      this.common,
    );
  }

  public max(max: number): NumberRule<TOutput> {
    if (!Number.isFinite(max)) {
      throw new TypeError("max requires a finite number.");
    }
    return new NumberRule<TOutput>(
      {
        ...this.state,
        max,
      },
      this.common,
    );
  }

  public int(): NumberRule<TOutput> {
    return new NumberRule<TOutput>(
      {
        ...this.state,
        intOnly: true,
      },
      this.common,
    );
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const resolved = this.resolveRaw(key, raw, issues, "a number");

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const subject =
      resolved.kind === "default" ? `Default value for ${key}` : key;
    let parsed: number;
    let receivedValue: string;

    if (resolved.kind === "default") {
      parsed = resolved.value;
      receivedValue = String(resolved.value);
    } else {
      if (resolved.raw.trim() === "") {
        this.pushIssue(issues, {
          code: "invalid_type",
          expected: "a number",
          key,
          message: `${subject} must be a number.`,
          received: resolved.raw,
        });
        return undefined;
      }

      parsed = Number(resolved.raw);
      receivedValue = resolved.raw;
    }

    if (!Number.isFinite(parsed)) {
      this.pushIssue(issues, {
        code: "invalid_type",
        expected: "a number",
        key,
        message: `${subject} must be a number.`,
        received: receivedValue,
      });
      return undefined;
    }

    if (this.state.intOnly && (!Number.isInteger(parsed) ||
      (resolved.kind === "value" && !isExactIntegerText(resolved.raw)))) {
      this.pushIssue(issues, {
        code: "invalid_format",
        expected: "an integer",
        key,
        message: `${subject} must be an integer.`,
        received: receivedValue,
      });
      return undefined;
    }

    if (this.state.intOnly && !Number.isSafeInteger(parsed)) {
      this.pushIssue(issues, {
        code: "invalid_format",
        expected: "a safe integer",
        key,
        message: `${subject} must be a safe integer.`,
        received: receivedValue,
      });
      return undefined;
    }

    if (this.state.min !== undefined && parsed < this.state.min) {
      this.pushIssue(issues, {
        code: "too_small",
        expected: `at least ${this.state.min}`,
        key,
        message: `${subject} must be at least ${this.state.min}.`,
        received: receivedValue,
      });
      return undefined;
    }

    if (this.state.max !== undefined && parsed > this.state.max) {
      this.pushIssue(issues, {
        code: "too_big",
        expected: `at most ${this.state.max}`,
        key,
        message: `${subject} must be at most ${this.state.max}.`,
        received: receivedValue,
      });
      return undefined;
    }

    return parsed as TOutput;
  }
}

export class BooleanRule<TOutput = boolean> extends BaseRule<boolean, TOutput> {
  public constructor(
    common: CommonRuleState<boolean> = { optional: false },
  ) {
    super("boolean", common, "boolean");
  }

  public optional(): BooleanRule<TOutput | undefined> {
    return new BooleanRule<TOutput | undefined>({
      ...this.common,
      optional: true,
    });
  }

  public default(value: boolean): BooleanRule<Exclude<TOutput, undefined>> {
    return new BooleanRule<Exclude<TOutput, undefined>>({
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): BooleanRule<TOutput> {
    return new BooleanRule<TOutput>({
      ...this.common,
      description,
    });
  }

  public example(example: string): BooleanRule<TOutput> {
    return new BooleanRule<TOutput>({
      ...this.common,
      example,
    });
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const resolved = this.resolveRaw(
      key,
      raw,
      issues,
      "a boolean (true/false)",
    );

    if (resolved.kind === "default") {
      return resolved.value as TOutput;
    }

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const normalized = resolved.raw.trim().toLowerCase();

    if (BOOLEAN_TRUE_VALUES.has(normalized)) {
      return true as TOutput;
    }

    if (BOOLEAN_FALSE_VALUES.has(normalized)) {
      return false as TOutput;
    }

    this.pushIssue(issues, {
      code: "invalid_format",
      expected: "a boolean (true/false)",
      key,
      message: `${key} must be a boolean.`,
      received: resolved.raw,
    });
    return undefined;
  }
}

export class UrlRule<TOutput = string> extends BaseRule<string, TOutput> {
  public constructor(common: CommonRuleState<string> = { optional: false }) {
    super("url", common, "string");
  }

  public optional(): UrlRule<TOutput | undefined> {
    return new UrlRule<TOutput | undefined>({
      ...this.common,
      optional: true,
    });
  }

  public default(value: string): UrlRule<Exclude<TOutput, undefined>> {
    return new UrlRule<Exclude<TOutput, undefined>>({
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): UrlRule<TOutput> {
    return new UrlRule<TOutput>({
      ...this.common,
      description,
    });
  }

  public example(example: string): UrlRule<TOutput> {
    return new UrlRule<TOutput>({
      ...this.common,
      example,
    });
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const resolved = this.resolveRaw(key, raw, issues, "a valid URL");

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const value = resolved.kind === "default" ? resolved.value : resolved.raw;
    const subject =
      resolved.kind === "default" ? `Default value for ${key}` : key;

    try {
      // Constructing a URL is enough for the MVP format check.
      void new URL(value);
      return value as TOutput;
    } catch {
      this.pushIssue(issues, {
        code: "invalid_format",
        expected: "a valid URL",
        key,
        message: `${subject} must be a valid URL.`,
        received: value,
      });
      return undefined;
    }
  }
}

export class EmailRule<TOutput = string> extends BaseRule<string, TOutput> {
  public constructor(common: CommonRuleState<string> = { optional: false }) {
    super("email", common, "string");
  }

  public optional(): EmailRule<TOutput | undefined> {
    return new EmailRule<TOutput | undefined>({
      ...this.common,
      optional: true,
    });
  }

  public default(value: string): EmailRule<Exclude<TOutput, undefined>> {
    return new EmailRule<Exclude<TOutput, undefined>>({
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): EmailRule<TOutput> {
    return new EmailRule<TOutput>({
      ...this.common,
      description,
    });
  }

  public example(example: string): EmailRule<TOutput> {
    return new EmailRule<TOutput>({
      ...this.common,
      example,
    });
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const resolved = this.resolveRaw(key, raw, issues, "a valid email address");

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const value = resolved.kind === "default" ? resolved.value : resolved.raw;
    const subject =
      resolved.kind === "default" ? `Default value for ${key}` : key;

    if (!EMAIL_PATTERN.test(value)) {
      this.pushIssue(issues, {
        code: "invalid_format",
        expected: "a valid email address",
        key,
        message: `${subject} must be a valid email address.`,
        received: value,
      });
      return undefined;
    }

    return value as TOutput;
  }
}

export class EnumRule<
  TValues extends readonly [string, ...string[]],
  TOutput = TValues[number],
> extends BaseRule<TValues[number], TOutput> {
  private readonly values: TValues;

  public constructor(
    values: TValues,
    common: CommonRuleState<TValues[number]> = { optional: false },
  ) {
    super("enum", common, "string");
    // Validate the public constructor as well as the factory. A JavaScript
    // string is iterable but is not an array of allowed enum values.
    if (!Array.isArray(values) || values.length === 0) {
      throw new TypeError("enumValue requires at least one allowed value in an array.");
    }
    const copied: string[] = [];
    for (let index = 0; index < values.length; index++) {
      const value = values[index];
      if (!Object.prototype.hasOwnProperty.call(values, index) || typeof value !== "string") {
        throw new TypeError("enumValue only accepts string values.");
      }
      copied.push(value);
    }
    // Copy the tuple so edits to the caller's array cannot change this rule.
    this.values = copied as unknown as TValues;
  }

  public optional(): EnumRule<TValues, TOutput | undefined> {
    return new EnumRule<TValues, TOutput | undefined>(this.values, {
      ...this.common,
      optional: true,
    });
  }

  public default(
    value: TValues[number],
  ): EnumRule<TValues, Exclude<TOutput, undefined>> {
    return new EnumRule<TValues, Exclude<TOutput, undefined>>(this.values, {
      ...this.common,
      defaultValue: value,
      optional: false,
    });
  }

  public describe(description: string): EnumRule<TValues, TOutput> {
    return new EnumRule<TValues, TOutput>(this.values, {
      ...this.common,
      description,
    });
  }

  public example(example: string): EnumRule<TValues, TOutput> {
    return new EnumRule<TValues, TOutput>(this.values, {
      ...this.common,
      example,
    });
  }

  public parse(
    key: string,
    raw: string | undefined,
    issues: ValidationIssue[],
  ): TOutput | undefined {
    const expected = `one of: ${this.values.join(", ")}`;
    const resolved = this.resolveRaw(key, raw, issues, expected);

    if (resolved.kind === "undefined" || resolved.kind === "error") {
      return undefined;
    }

    const value = resolved.kind === "default" ? resolved.value : resolved.raw;
    const subject =
      resolved.kind === "default" ? `Default value for ${key}` : key;

    if (this.values.includes(value as TValues[number])) {
      return value as TOutput;
    }

    this.pushIssue(issues, {
      code: "invalid_value",
      expected,
      key,
      message: `${subject} must be one of: ${this.values.join(", ")}.`,
      received: value,
    });
    return undefined;
  }
}

export function string(): StringRule<string> {
  return new StringRule();
}

export function number(): NumberRule<number> {
  return new NumberRule();
}

export function boolean(): BooleanRule<boolean> {
  return new BooleanRule();
}

export function url(): UrlRule<string> {
  return new UrlRule();
}

export function email(): EmailRule<string> {
  return new EmailRule();
}

export function enumValue<const TValues extends readonly [string, ...string[]]>(
  values: TValues,
): EnumRule<TValues, TValues[number]> {
  return new EnumRule(values);
}

export function createIssue(
  key: string,
  code: ValidationIssueCode,
  message: string,
): ValidationIssue {
  return {
    code,
    key,
    message,
    rule: "custom",
  };
}
