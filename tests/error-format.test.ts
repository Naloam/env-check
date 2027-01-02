import { inspect } from "node:util";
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

  it.each([
    "postgresql://fixture-user:fixture-pass@db.example.test/app",
    " Redis://fixture-user:fixture-pass@",
    "https://fixture-user:fixture-pass\n@example.test",
    "https:fixture-user:fixture-pass@example.test",
    "https://fixture-user:fixture-pass\r\n@",
  ])("redacts credential-bearing URLs under ordinary keys", (received) => {
    const schema = { DATABASE_URL: string().pattern(/^sqlite:/) };
    const options = { env: { DATABASE_URL: received } };
    expect(() => validateEnv(schema, options)).toThrow(
      /DATABASE_URL is invalid[\s\S]*Received "\[redacted\]"/,
    );

    const result = safeValidateEnv(schema, options);
    if (result.success) throw new Error("Expected validation to fail.");
    expect(formatEnvIssues(result.issues)).not.toContain("fixture-pass");
    expect(result.issues[0]?.received).toBe(received);
  });

  it.each([
    "https://example.test/?api_key=fixture-value",
    " https://example.test/?%74oken=fixture-value#section",
    "https://example.test/?mode=dev&Sig=fixture-value",
    "https://[invalid]?password=fixture-value",
    "https://example.test/?to\tken=fixture-value",
    "https://s3.test/?X-Amz-Signature=fixture-value",
    "https://gcs.test/?x-goog-signature=fixture-value",
    "https://s3.test/?%58-Amz-Signature=fixture-value",
    "https://[invalid]?X-Goog-Signature=fixture-value",
    "https://gcs.test/?X-Goog-Credential=fixture-value",
    "https://s3.test/?X-Amz-Credential=fixture-value",
  ])("redacts URL query credentials under ordinary keys", (received) => {
    const schema = { APP_URL: string().pattern(/^http:/) };
    const options = { env: { APP_URL: received } };
    expect(() => validateEnv(schema, options)).toThrow('Received "[redacted]"');

    const result = safeValidateEnv(schema, options);
    if (result.success) throw new Error("Expected validation to fail.");
    expect(formatEnvIssues(result.issues)).not.toContain("fixture-value");
    expect(result.issues[0]?.received).toBe(received);
  });

  it.each([
    "https://example.test/#access_token=fixture-value",
    "https://example.test/#mode=dev&Refresh_Token=fixture-value",
    "https://example.test/#%69d_token=fixture-value",
    "https://[invalid]#client_secret=fixture-value",
    "https://example.test/#to\tken=fixture-value",
    "https://example.test/#sig=fixture-value",
    "https://s3.test/#X-Amz-Signature=fixture-value",
    "https://example.test/#/callback?access_token=fixture-value",
    "https://example.test/#!/callback?%69d_token=fixture-value",
    "https://example.test/#/callback?X-Goog-Credential=fixture-value",
    "https://[invalid]#/callback?client_secret=fixture-value",
    "https://example.test/#/callback?to\tken=fixture-value",
    "https://example.test/#/callback?mode=dev&refresh_token=fixture-value",
    "https://example.test/#/callback?sig=fixture-value&mode=dev",
  ])("redacts URL fragment credentials under ordinary keys", (received) => {
    const schema = { APP_URL: string().pattern(/^http:/) };
    const options = { env: { APP_URL: received } };
    expect(() => validateEnv(schema, options)).toThrow('Received "[redacted]"');

    const result = safeValidateEnv(schema, options);
    if (result.success) throw new Error("Expected validation to fail.");
    expect(formatEnvIssues(result.issues)).not.toContain("fixture-value");
    expect(result.issues[0]?.received).toBe(received);
  });

  it.each([
    "https://example.test/?mode=dev",
    "https://example.test/?X-Amz-Algorithm=AWS4-HMAC-SHA256",
    "https://example.test/?signature_color=blue",
    "https://example.test/#section?token=label",
    "https://example.test/#/docs?section=token",
    "https://example.test/#/docs?note=look?token=label",
    "https://example.test/#note=look?token=label",
    "https://example.test/#/docs?token",
    "https://example.test/#!/docs?mode=dev",
    "https://example.test/#token",
    "https://example.test/#section",
    "https://example.test/#mode=dev",
    "https://example.test/#note=token%3Dlabel",
    "https://example.test/?note=token%3Dlabel",
    "https://example.test/?mo\tde=dev",
  ])("keeps non-sensitive URLs visible", (received) => {
    expect(() =>
      validateEnv(
        { APP_URL: string().pattern(/^http:/) },
        { env: { APP_URL: received } },
      ),
    ).toThrow('Received ' + JSON.stringify(received));
  });

  it("keeps ordinary URLs with an @ in the path visible", () => {
    const received = "https://example.test/users/@profile";
    expect(() =>
      validateEnv(
        { APP_URL: string().pattern(/^http:/) },
        { env: { APP_URL: received } },
      ),
    ).toThrow('Received "https://example.test/users/@profile"');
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

describe("EnvCheckError logging", () => {
  it.each([
    ["API_KEY", "synthetic-credential"],
    ["DATABASE_URL", "postgres://fixture:synthetic-credential@db.example.test/app"],
    ["DOWNLOAD_URL", "https://s3.test/?X-Amz-Signature=synthetic-credential"],
    ["CALLBACK_URL", "https://example.test/#/done?token=synthetic-credential"],
  ])("does not expose raw %s through default inspection or JSON", (key, raw) => {
    try {
      validateEnv({ [key]: string().pattern(/^accepted$/) }, { env: { [key]: raw } });
      throw new Error("Expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(EnvCheckError);
      const envError = error as EnvCheckError;
      expect(inspect(envError)).toContain('[redacted]');
      expect(inspect(envError)).not.toContain("synthetic-credential");
      expect(JSON.stringify(envError)).not.toContain("synthetic-credential");
      expect(Object.keys(envError)).not.toContain("issues");
      expect(envError.issues[0]?.received).toBe(raw);
    }
  });
});

describe("received value display safety", () => {
  function check(raw: string) {
    const result = safeValidateEnv(
      { VALUE: string().pattern(/^accepted$/) },
      { env: { VALUE: raw } },
    );
    if (result.success) throw new Error("Expected validation to fail");
    const message = formatEnvIssues(result.issues);
    expect(result.issues[0]?.received).toBe(raw);
    const line = message.split("\n").find(line => line.startsWith("- VALUE"))!;
    const literal = line.slice(line.indexOf("Received ") + "Received ".length, -1);
    expect(literal).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u206f]/);
    return JSON.parse(literal);
  }

  it.each([
    "before\u009b2Jafter",
    "before\u009d0;unexpected\u009cafter",
    "a\u007fb\u0085c",
    "a\u2028b\u2029c",
    "a\u202eb\u202cc",
    "a\u2066b\u2069c",
    "a\u061cb\u200ec\u200fd",
    "a\u206ab\u206fc",
  ])("escapes unsafe display controls while retaining raw diagnostics: %j", raw => {
    expect(check(raw)).toBe(raw);
  });

  it("preserves ordinary Unicode, emoji joining, quotes, and JSON escapes", () => {
    const raw = '中文 👩‍💻 café "quoted" \\ \n\t\u001b';
    expect(check(raw)).toBe(raw);
  });

  it("escapes controls in truncated values without changing the truncation policy", () => {
    const raw = "prefix\u009b" + "x".repeat(80);
    expect(check(raw)).toBe(raw.slice(0, 57) + "...");
  });
});
