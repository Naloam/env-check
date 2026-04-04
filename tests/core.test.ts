import { describe, expect, expectTypeOf, it } from "vitest";

import {
  boolean,
  email,
  enumValue,
  number,
  safeValidateEnv,
  string,
  url,
  validateEnv,
} from "../src/index";

describe("validateEnv", () => {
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
});
