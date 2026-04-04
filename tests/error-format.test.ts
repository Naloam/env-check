import { describe, expect, it } from "vitest";

import {
  EnvCheckError,
  formatEnvIssues,
  safeValidateEnv,
  string,
  validateEnv,
} from "../src/index";

describe("formatEnvIssues", () => {
  it("renders readable aggregated output", () => {
    const message = formatEnvIssues(
      [
        {
          code: "missing",
          expected: "a valid URL",
          key: "DATABASE_URL",
          message: "DATABASE_URL is required.",
          rule: "url",
        },
        {
          code: "invalid_format",
          description: "Use the public base URL for the app.",
          example: "https://app.example.com",
          expected: "a valid URL",
          key: "APP_URL",
          message: "APP_URL must be a valid URL.",
          received: "localhost:3000",
          rule: "url",
        },
      ],
      {
        source: ".env",
      },
    );

    expect(message).toContain("Environment validation failed.");
    expect(message).toContain("- DATABASE_URL is missing. Expected a valid URL.");
    expect(message).toContain(
      '- APP_URL is invalid. Expected a valid URL. Received "localhost:3000".',
    );
    expect(message).toContain("Hint: Use the public base URL for the app.");
    expect(message).toContain("Example: https://app.example.com.");
    expect(message).toContain("Fix the variables above in .env, then restart the app.");
  });

  it("redacts sensitive received values", () => {
    const message = formatEnvIssues([
      {
        code: "invalid_format",
        expected: "a lowercase slug",
        key: "API_KEY",
        message: "API_KEY is invalid.",
        received: "super-secret-token",
        rule: "string",
      },
    ]);

    expect(message).toContain('Received "[redacted]".');
    expect(message).not.toContain("super-secret-token");
  });
});

describe("EnvCheckError", () => {
  it("throws a readable startup error", () => {
    expect(() =>
      validateEnv(
        {
          APP_NAME: string().minLength(3),
        },
        {
          env: {
            APP_NAME: "ok",
          },
          source: ".env",
        },
      ),
    ).toThrow(EnvCheckError);

    expect(() =>
      validateEnv(
        {
          APP_NAME: string().minLength(3),
        },
        {
          env: {
            APP_NAME: "ok",
          },
          source: ".env",
        },
      ),
    ).toThrow(/APP_NAME is invalid/);
  });

  it("keeps structured issues available on failures", () => {
    const result = safeValidateEnv(
      {
        APP_NAME: string().minLength(3).describe("Short display name"),
      },
      {
        env: {
          APP_NAME: "ok",
        },
      },
    );

    expect(result.success).toBe(false);

    if (result.success) {
      throw new Error("Expected validation to fail.");
    }

    expect(result.issues[0]).toEqual(
      expect.objectContaining({
        code: "too_small",
        description: "Short display name",
        key: "APP_NAME",
      }),
    );
  });
});
