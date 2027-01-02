import { describe, expect, expectTypeOf, it } from "vitest";
import { runInNewContext } from "node:vm";

import {
  boolean,
  email,
  enumValue,
  EnumRule,
  number,
  safeValidateEnv,
  string,
  url,
  validateEnv,
  type EnvRule,
  type EnvSchema,
  type ValidateEnvOptions,
} from "../src/index";

describe("validateEnv", () => {
  it("does not treat inherited object properties as environment variables", () => {
    const result = safeValidateEnv(
      { constructor: string(), toString: string().default("fallback") },
      { env: {} },
    );
    expect(result).toEqual({
      success: false,
      issues: [expect.objectContaining({ key: "constructor", code: "missing" })],
    });
    expect(validateEnv({ toString: string().default("fallback") }, { env: {} }).toString).toBe("fallback");
  });

  it("preserves explicitly supplied special property names as own output values", () => {
    const env = validateEnv(
      { ["__proto__"]: string(), constructor: string() },
      { env: { ["__proto__"]: "literal", constructor: "another" } },
    );
    expect(Object.getPrototypeOf(env)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(env, "__proto__")).toBe(true);
    expect(env["__proto__"]).toBe("literal");
    expect(env.constructor).toBe("another");
  });

  it.each([undefined, null, false, 0, "", {}, { parse: "not a function" }])(
    "rejects an invalid explicit schema rule (%s)",
    (invalid) => {
      const schema = { REQUIRED: invalid as unknown as EnvRule<string> };
      const options = { env: { REQUIRED: "present" } };
      expect(() => safeValidateEnv(schema, options)).toThrow(
        new TypeError("Invalid environment rule for REQUIRED: expected a parse function."),
      );
      expect(() => validateEnv(schema, options)).toThrow(TypeError);
    },
  );

  it.each([null, false, 0, "", [], new Map(), new Date(), /schema/])(
    "rejects invalid schema containers (%s) instead of validating nothing",
    (schema) => {
      expect(() => safeValidateEnv(schema as unknown as EnvSchema, { env: {} })).toThrow(
        "Schema must be an object mapping environment names to rules.",
      );
    },
  );

  it("rejects enumerable symbol schema keys instead of silently omitting inferred output", () => {
    const key = Symbol("NOT_AN_ENV_NAME");
    const schema = { [key]: string() };
    expect(() => validateEnv(schema, { env: {} })).toThrow(
      "Schema keys must be string environment names.",
    );
  });

  it.each([null, false, 0, "", [], new Map(), new Date()])(
    "rejects invalid explicit env containers (%s) before applying defaults",
    (env) => {
      expect(() => validateEnv(
        { NAME: string().default("fallback") },
        { env: env as unknown as Record<string, string | undefined> },
      )).toThrow("options.env must be an object mapping environment names to values.");
    },
  );

  it.each([null, false, 0, "", [], new Map()])(
    "rejects invalid options containers (%s)",
    (options) => {
      expect(() => safeValidateEnv({}, options as unknown as ValidateEnvOptions)).toThrow(
        "Validation options must be an object.",
      );
    },
  );

  it("uses process.env only when no env map is provided and accepts record objects", () => {
    const key = "ENV_CHECK_CONTAINER_FIXTURE";
    const prior = process.env[key];
    process.env[key] = "ambient-fixture";
    try {
      const schema = { [key]: string().default("fallback") };
      expect(validateEnv(schema)).toEqual({ [key]: "ambient-fixture" });
      expect(validateEnv(schema, { env: {} })).toEqual({ [key]: "fallback" });
      expect(() => validateEnv(schema, { env: null as unknown as Record<string, string> })).toThrow(TypeError);
      const map = Object.assign(Object.create(null), { [key]: "own" });
      expect(validateEnv(schema, { env: map })).toEqual({ [key]: "own" });
      expect(validateEnv(schema, { env: runInNewContext("({ ENV_CHECK_CONTAINER_FIXTURE: 'cross-realm' })") })).toEqual({ [key]: "cross-realm" });
      expect(validateEnv(schema, { env: Object.create({ [key]: "inherited" }) })).toEqual({ [key]: "fallback" });
      expect(validateEnv(schema, { env: process.env })).toEqual({ [key]: "ambient-fixture" });
    } finally {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    }
  });

  it("keeps empty schemas and structurally compatible custom rules valid", () => {
    const custom: EnvRule<string> = {
      parse: (_key, raw) => raw?.toUpperCase(),
    };
    expect(validateEnv({}, { env: {} })).toEqual({});
    expect(validateEnv({ CUSTOM: custom, OPTIONAL: string().optional() }, {
      env: { CUSTOM: "value" },
    })).toEqual({ CUSTOM: "VALUE", OPTIONAL: undefined });
  });

  it("guards enum definitions against runtime misuse", () => {
    expect(() =>
      enumValue([] as unknown as readonly [string, ...string[]]),
    ).toThrow(TypeError);

    expect(() =>
      enumValue([123 as unknown as string] as readonly [string, ...string[]]),
    ).toThrow(TypeError);
  });

  it("keeps enum choices and defaults stable after callers edit their array", () => {
    const choices: ["development", ...string[]] = ["development", "production"];
    const rule = enumValue(choices);
    const defaulted = rule.default("production");

    choices.splice(1, 1, "staging");

    expect(validateEnv({ MODE: defaulted }, { env: {} })).toEqual({
      MODE: "production",
    });
    const schema = { MODE: rule.describe("runtime mode") };
    expect(validateEnv(schema, { env: { MODE: "production" } })).toEqual({
      MODE: "production",
    });
    expect(safeValidateEnv(schema, { env: { MODE: "staging" } })).toEqual({
      success: false,
      issues: [
        expect.objectContaining({ expected: "one of: development, production" }),
      ],
    });
    expect(validateEnv({ MODE: enumValue(choices) }, { env: { MODE: "staging" } })).toEqual({
      MODE: "staging",
    });
  });

  it.each([NaN, Infinity, -Infinity, "5", undefined, null])(
    "rejects invalid numeric rule bounds (%s) at schema construction",
    (value) => {
      const bound = value as number;
      expect(() => number().min(bound)).toThrow(TypeError);
      expect(() => number().max(bound)).toThrow(TypeError);
    },
  );

  it.each([NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "5", undefined, null])(
    "rejects invalid string length bounds (%s) at schema construction",
    (value) => {
      const bound = value as number;
      expect(() => string().minLength(bound)).toThrow(TypeError);
      expect(() => string().maxLength(bound)).toThrow(TypeError);
    },
  );

  it("preserves zero lengths and finite fractional or negative numeric bounds", () => {
    const schema = {
      EMPTY: string().minLength(0).maxLength(0),
      VALUE: number().min(-1.5).max(0.25),
    };
    expect(validateEnv(schema, { env: { EMPTY: "", VALUE: "-1.5" } })).toEqual({
      EMPTY: "", VALUE: -1.5,
    });
    expect(safeValidateEnv(schema, { env: { EMPTY: "x", VALUE: "0.5" } })).toEqual({
      success: false,
      issues: [
        expect.objectContaining({ key: "EMPTY", code: "too_big" }),
        expect.objectContaining({ key: "VALUE", code: "too_big" }),
      ],
    });
  });

  it("parses a mixed schema and preserves useful types", () => {
    const env = validateEnv(
      {
        ADMIN_EMAIL: email().optional(),
        DATABASE_URL: url(),
        LOG_LEVEL: string().minLength(4).default("info"),
        METRICS_ENABLED: boolean().default(false),
        NODE_ENV: enumValue(["development", "test", "production"]),
        PORT: number().int().min(1).max(65535).default(3000),
      },
      {
        env: {
          DATABASE_URL: "https://db.example.com",
          METRICS_ENABLED: "true",
          NODE_ENV: "production",
        },
      },
    );

    expect(env).toEqual({
      ADMIN_EMAIL: undefined,
      DATABASE_URL: "https://db.example.com",
      LOG_LEVEL: "info",
      METRICS_ENABLED: true,
      NODE_ENV: "production",
      PORT: 3000,
    });

    expectTypeOf(env.ADMIN_EMAIL).toEqualTypeOf<string | undefined>();
    expectTypeOf(env.NODE_ENV).toEqualTypeOf<
      "development" | "test" | "production"
    >();
    expectTypeOf(env.PORT).toEqualTypeOf<number>();
  });

  it("collects structured issues for invalid input", () => {
    const result = safeValidateEnv(
      {
        ADMIN_EMAIL: email(),
        DATABASE_URL: url(),
        NODE_ENV: enumValue(["development", "test", "production"]),
        PORT: number().int().min(1).max(65535),
      },
      {
        env: {
          ADMIN_EMAIL: "ops-at-example.com",
          DATABASE_URL: "db.local",
          NODE_ENV: "staging",
          PORT: "0",
        },
      },
    );

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error("Expected validation to fail.");
    }

    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "invalid_format",
        expected: "a valid email address",
        key: "ADMIN_EMAIL",
      }),
      expect.objectContaining({
        code: "invalid_format",
        expected: "a valid URL",
        key: "DATABASE_URL",
      }),
      expect.objectContaining({
        code: "invalid_value",
        expected: "one of: development, test, production",
        key: "NODE_ENV",
      }),
      expect.objectContaining({
        code: "too_small",
        expected: "at least 1",
        key: "PORT",
      }),
    ]);
  });

  it.each([/^[a-z]+$/g, /^[a-z]+$/y])(
    "matches repeatedly without changing the caller's regex state (%s)",
    (pattern) => {
      pattern.lastIndex = 2;
      const schema = { SLUG: string().pattern(pattern) };
      const env = { SLUG: "hello" };
      expect(validateEnv(schema, { env })).toEqual(env);
      expect(pattern.lastIndex).toBe(2);
      expect(validateEnv(schema, { env })).toEqual(env);
      expect(pattern.lastIndex).toBe(2);
    },
  );

  it("accepts frozen patterns and reports non-matches as validation issues", () => {
    for (const pattern of [Object.freeze(/^ok$/), Object.freeze(/^ok$/g)]) {
      const schema = { SLUG: string().pattern(pattern) };
      expect(validateEnv(schema, { env: { SLUG: "ok" } })).toEqual({ SLUG: "ok" });
      expect(safeValidateEnv(schema, { env: { SLUG: "no" } })).toEqual({
        success: false,
        issues: [expect.objectContaining({ key: "SLUG", code: "invalid_format" })],
      });
    }
  });

  it("supports pattern matching for strings", () => {
    const result = safeValidateEnv(
      {
        APP_SLUG: string().pattern(/^[a-z0-9-]+$/, "lowercase slug"),
      },
      {
        env: {
          APP_SLUG: "HelloWorld",
        },
      },
    );

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error("Expected validation to fail.");
    }

    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "invalid_format",
        expected: "lowercase slug",
        key: "APP_SLUG",
      }),
    ]);
  });

  it("accepts common boolean spellings", () => {
    const result = safeValidateEnv(
      {
        ENABLE_METRICS: boolean(),
        READ_ONLY: boolean(),
      },
      {
        env: {
          ENABLE_METRICS: "yes",
          READ_ONLY: "off",
        },
      },
    );

    expect(result).toEqual({
      data: {
        ENABLE_METRICS: true,
        READ_ONLY: false,
      },
      success: true,
    });
  });

  it("aggregates non-string runtime environment values without coercion", () => {
    const schema = {
      NAME: string().optional(),
      COUNT: number().default(3),
      FLAG: boolean(),
      URL: url(),
      EMAIL: email(),
      MODE: enumValue(["production"]),
      MISSING: string(),
    };
    const env = {
      NAME: 12,
      COUNT: false,
      FLAG: null,
      URL: new URL("https://example.com"),
      EMAIL: { toString: () => { throw new Error("must not coerce"); } },
      MODE: ["production"],
    } as unknown as Record<string, string | undefined>;

    const result = safeValidateEnv(schema, { env });
    expect(result).toEqual({
      success: false,
      issues: [
        ...["NAME", "COUNT", "FLAG", "URL", "EMAIL", "MODE"].map((key) =>
          expect.objectContaining({ key, code: "invalid_type", expected: "a string environment value" }),
        ),
        expect.objectContaining({ key: "MISSING", code: "missing" }),
      ],
    });
    if (!result.success) {
      expect(result.issues.every((issue) => issue.received === undefined)).toBe(true);
    }
    expect(() => validateEnv(schema, { env })).toThrow("Environment validation failed.");
  });

  it("rejects non-string inputs before invoking custom parsers and aggregates failures", () => {
    let calls = 0;
    const uppercase: EnvRule<string> = {
      parse: (_key, raw) => { calls++; return raw?.toUpperCase(); },
    };
    const identity: EnvRule<string> = { parse: (_key, raw) => raw };
    const schema = {
      UPPER: uppercase, IDENTITY: identity,
      COUNT: number().describe("Count hint").example("3"), REQUIRED: string(),
    };
    const env = {
      UPPER: 42, IDENTITY: { toString() { throw new Error("must not coerce"); } },
      COUNT: false,
    } as unknown as Record<string, string | undefined>;
    const result = safeValidateEnv(schema, { env });
    expect(result).toEqual({
      success: false,
      issues: [
        expect.objectContaining({ key: "UPPER", code: "invalid_type", rule: "custom", expected: "a string environment value" }),
        expect.objectContaining({ key: "IDENTITY", code: "invalid_type", rule: "custom" }),
        expect.objectContaining({ key: "COUNT", code: "invalid_type", rule: "number", description: "Count hint", example: "3" }),
        expect.objectContaining({ key: "REQUIRED", code: "missing" }),
      ],
    });
    expect(() => validateEnv(schema, { env })).toThrow("Environment validation failed.");
    expect(calls).toBe(0);
    if (!result.success) expect(result.issues.every(issue => issue.received === undefined)).toBe(true);
    expect(validateEnv({ UPPER: uppercase, IDENTITY: identity }, { env: { UPPER: "yes", IDENTITY: "" } })).toEqual({
      UPPER: "YES", IDENTITY: "",
    });
    expect(calls).toBe(1);
  });

  it("rejects malformed custom input rather than returning a wrongly typed success", () => {
    const rule: EnvRule<string> = { parse: (_key, raw) => raw };
    for (const raw of [null, false, 0, [], Symbol("fixture"), 3n]) {
      expect(safeValidateEnv({ VALUE: rule }, {
        env: { VALUE: raw } as unknown as Record<string, string | undefined>,
      })).toEqual({ success: false, issues: [expect.objectContaining({ key: "VALUE", code: "invalid_type" })] });
    }
  });

  it("still treats undefined as missing and uses defaults for absent values", () => {
    expect(validateEnv(
      { NAME: string().optional(), COUNT: number().default(3), FLAG: boolean() },
      { env: { NAME: undefined, COUNT: undefined, FLAG: "false" } },
    )).toEqual({ NAME: undefined, COUNT: 3, FLAG: false });
  });

  it("rejects defaults with the wrong runtime type without coercing them", () => {
    // JavaScript callers are not protected by the TypeScript signatures.
    const schema = {
      FLAG: boolean().default("false" as unknown as boolean),
      NAME: string().default(null as unknown as string),
      URL: url().default(new URL("https://example.com") as unknown as string),
      EMAIL: email().default({ toString: () => "ops@example.com" } as unknown as string),
      PORT: number().default(Object.create(null) as unknown as number),
      MODE: enumValue(["development", "production"]).default(1 as unknown as "development"),
    };

    expect(safeValidateEnv(schema, { env: {} })).toEqual({
      success: false,
      issues: Object.keys(schema).map((key) =>
        expect.objectContaining({ key, code: "invalid_type" }),
      ),
    });
    expect(() => validateEnv(schema, { env: {} })).toThrow("Environment validation failed.");

    // Supplied values still override the unused defaults.
    expect(validateEnv(schema, {
      env: {
        FLAG: "false", NAME: "demo", URL: "https://example.com",
        EMAIL: "ops@example.com", PORT: "3000", MODE: "production",
      },
    })).toEqual({
      FLAG: false, NAME: "demo", URL: "https://example.com",
      EMAIL: "ops@example.com", PORT: 3000, MODE: "production",
    });
  });

  it("validates defaults with the same number constraints", () => {
    const result = safeValidateEnv(
      {
        PORT: number().int().min(1).default(0.5),
      },
      {
        env: {},
      },
    );

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error("Expected validation to fail.");
    }

    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "invalid_format",
        key: "PORT",
        message: "Default value for PORT must be an integer.",
      }),
    ]);
  });

  it("validates defaults for string, url, email, and enum rules", () => {
    const result = safeValidateEnv(
      {
        APP_SLUG: string().pattern(/^[a-z0-9-]+$/, "lowercase slug").default("BadSlug"),
        API_BASE_URL: url().default("not a url"),
        SUPPORT_EMAIL: email().default("support-at-example.com"),
        NODE_ENV: enumValue(["development", "test", "production"]).default(
          "staging" as unknown as "development",
        ),
      },
      {
        env: {},
      },
    );

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error("Expected validation to fail.");
    }

    expect(result.issues).toEqual([
      expect.objectContaining({
        code: "invalid_format",
        key: "APP_SLUG",
        message: "Default value for APP_SLUG does not match the expected pattern.",
      }),
      expect.objectContaining({
        code: "invalid_format",
        key: "API_BASE_URL",
        message: "Default value for API_BASE_URL must be a valid URL.",
      }),
      expect.objectContaining({
        code: "invalid_format",
        key: "SUPPORT_EMAIL",
        message: "Default value for SUPPORT_EMAIL must be a valid email address.",
      }),
      expect.objectContaining({
        code: "invalid_value",
        key: "NODE_ENV",
        message:
          "Default value for NODE_ENV must be one of: development, test, production.",
      }),
    ]);
  });
});

describe("exact integer environment values", () => {
  it.each([
    "9007199254740993", "-9007199254740993", "9007199254740992",
    "0x20000000000000", "1e21",
  ])("rejects unsafe integer %s", (raw) => {
    const result = safeValidateEnv({ COUNT: number().int() }, { env: { COUNT: raw } });
    expect(result).toMatchObject({ success: false, issues: [{ code: "invalid_format", expected: "a safe integer" }] });
  });

  it.each(["1.00000000000000001", "1e-999", "9007199254740990.9", "-2.000000000000000001"])(
    "does not accept a fraction rounded to an integer: %s",
    (raw) => {
      const result = safeValidateEnv({ COUNT: number().int() }, { env: { COUNT: raw } });
      expect(result).toMatchObject({ success: false, issues: [{ code: "invalid_format", expected: "an integer" }] });
    },
  );

  it.each([
    ["9007199254740991", Number.MAX_SAFE_INTEGER],
    ["-9007199254740991", -Number.MAX_SAFE_INTEGER],
    ["1.20e1", 12], [".5e1", 5], [" 12. ", 12],
    ["0e-999", 0], ["0x10", 16], ["0b11", 3], ["0o10", 8],
  ] as const)("retains supported exact integer syntax %s", (raw, expected) => {
    expect(validateEnv({ COUNT: number().int() }, { env: { COUNT: raw } }).COUNT).toBe(expected);
  });

  it("rejects unsafe default integers but keeps finite non-integer rules unchanged", () => {
    expect(safeValidateEnv({ COUNT: number().int().default(Number.MAX_SAFE_INTEGER + 1) }, { env: {} }))
      .toMatchObject({ success: false, issues: [{ code: "invalid_format", expected: "a safe integer" }] });
    expect(validateEnv({ COUNT: number() }, { env: { COUNT: "9007199254740992" } }).COUNT)
      .toBe(9007199254740992);
  });
});

describe("rule configuration integrity", () => {
  const invalidEnums: unknown[] = ["ab", {length: 1, 0: "a"}, new Set(["a"]), null, undefined, new Array(1), []];
  for (const [i, choices] of invalidEnums.entries()) {
    it(`rejects invalid enum definition #${i + 1}`, () => {
      const values = choices as readonly [string, ...string[]];
      expect(() => enumValue(values)).toThrow(TypeError);
      expect(() => new EnumRule(values)).toThrow(TypeError);
    });
  }

  it("guards the directly exported enum constructor against non-string choices", () => {
    expect(() => new EnumRule(["a", 2] as unknown as readonly [string, ...string[]])).toThrow(TypeError);
  });

  const invalidPatterns: unknown[] = [null, undefined, "a", 4, {test: () => true}, {[Symbol.toStringTag]: "RegExp"}];
  for (const [i, pattern] of invalidPatterns.entries()) {
    it(`rejects invalid pattern #${i + 1} at declaration`, () => {
      expect(() => string().pattern(pattern as RegExp)).toThrow(TypeError);
    });
  }

  it("snapshots a supplied regexp rather than allowing later compile to change the rule", () => {
    const regex = /^original$/g;
    regex.lastIndex = 3;
    const rule = string().pattern(regex);
    regex.compile("^changed$", "g");
    expect(validateEnv({ VALUE: rule }, { env: { VALUE: "original" } })).toEqual({ VALUE: "original" });
    expect(safeValidateEnv({ VALUE: rule }, { env: { VALUE: "changed" } }).success).toBe(false);
  });

  it("clears the previous label when replacing a pattern without a label", () => {
    const rule = string().pattern(/^old$/, "old label").pattern(/^new$/);
    const result = safeValidateEnv({ VALUE: rule }, { env: { VALUE: "bad" } });
    expect(result).toEqual({ success: false, issues: [expect.objectContaining({
      key: "VALUE", expected: "pattern /^new$/",
    })] });
    expect(validateEnv({ VALUE: rule }, { env: { VALUE: "new" } })).toEqual({VALUE: "new"});
  });

  it("still accepts real regular expressions from another realm", () => {
    const regex = runInNewContext("/^ok$/gy") as RegExp;
    regex.lastIndex = 2;
    const schema = { VALUE: string().pattern(regex) };
    expect(validateEnv(schema, { env: { VALUE: "ok" } })).toEqual({ VALUE: "ok" });
    expect(regex.lastIndex).toBe(2);
  });
});
