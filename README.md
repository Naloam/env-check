# env-check

Minimal startup validation for Node environment variables.

`env-check` is for one job: validate `process.env` before your app does real work. It keeps the API small, returns typed values, and throws one readable error instead of letting config problems explode halfway through boot.

The GitHub repo is `env-check`. The npm package is currently scoped as `@naloam/env-check` because the unscoped `env-check` name is already taken on npm.

## Install

```bash
npm install @naloam/env-check
```

If you use `dotenv`, load it first and validate immediately after:

```ts
import "dotenv/config";
import {
  boolean,
  email,
  enumValue,
  number,
  url,
  validateEnv,
} from "@naloam/env-check";

export const env = validateEnv(
  {
    ADMIN_EMAIL: email().optional(),
    API_BASE_URL: url().describe("Primary upstream API base URL."),
    APP_ENV: enumValue(["development", "test", "production"]),
    ENABLE_METRICS: boolean().default(false),
    PORT: number().int().min(1).max(65535).default(3000),
  },
  {
    env: process.env,
    source: ".env",
  },
);
```

## API

Core validators:

- `string()`
- `number()`
- `boolean()`
- `url()`
- `email()`
- `enumValue([...])`: requires a non-empty array of strings; sparse arrays and non-arrays are invalid.

Shared modifiers:

- `.optional()`
- `.default(value)` (defaults are validated with the same rule constraints)
- `.describe(text)`
- `.example(value)`

String guards:

- `.minLength(value)`
- `.maxLength(value)`
- `.pattern(regex, label?)`: requires a RegExp and snapshots its source and flags. Replacing a pattern without a label clears the previous label.

Number guards:

- `.min(value)`
- `.max(value)`
- `.int()`: accepts exact safe integers (from `-Number.MAX_SAFE_INTEGER` to `Number.MAX_SAFE_INTEGER`). Rejects fractional text even if JavaScript would round it to an integer; supported radix and scientific integer syntax still works. For larger identifiers, use `string()` to preserve the original digits.

Length bounds must be non-negative safe integers, and numeric bounds must be finite numbers. Invalid bounds throw `TypeError` when defining the rule.

Entry points:

- `validateEnv(schema, options)` throws `EnvCheckError` on failure
- `safeValidateEnv(schema, options)` returns `{ success, data | issues }`
- `formatEnvIssues(issues, options)` renders a readable error string

Both validation entry points require record objects for the schema, options, and any supplied `options.env` map; invalid containers (including arrays and `null`) and enumerable symbol schema keys throw `TypeError`. Only an omitted or `undefined` env map uses `process.env`; an explicit empty map stays empty. Both entry points also throw `TypeError` for an invalid explicitly supplied schema rule (such as `undefined` or an object without a callable `parse`). Use `.optional()` for variables that may be absent. Non-string values other than `undefined` in an explicit environment map produce aggregated `invalid_type` issues without coercion or invoking custom parsers.

## Error Output

When validation fails, startup gets one aggregated error:

```text
Environment validation failed.

- API_BASE_URL is invalid. Expected a valid URL. Received "localhost:3000".
- APP_ENV is invalid. Expected one of: development, test, production. Received "staging".
- API_KEY is invalid. Expected a lowercase slug. Received "[redacted]".

Fix the variables above in .env, then restart the app.
```

Formatted error messages redact received values for sensitive-looking keys such as `API_KEY`, `TOKEN`, or `PASSWORD`, and for URLs with credentials before the host or sensitive query parameters such as `token`, `api_key`, `sig`, or AWS/GCS signed-URL parameters (`X-Amz-Signature`, `X-Goog-Signature`, and their credential fields), or form-style fragment parameters such as `access_token=...` and slash-prefixed hash-route queries such as `#/callback?access_token=...`. Ordinary fragment anchors are left visible. Displayed received values use JSON string escaping plus visible Unicode escapes for terminal control characters, line separators, and bidirectional formatting controls; ordinary Unicode is preserved. The raw structured issues remain available through `safeValidateEnv(...).issues` on failure or `EnvCheckError.issues`. On the thrown error, `issues` is non-enumerable so default Node error logging and JSON serialization do not expose raw values. Explicit access (including inspection with hidden properties enabled) can still reveal them; do not log raw issues without filtering.

## Non-Goals

- loading `.env` files for you
- framework-specific integrations
- async validation
- a CLI or config generator

## Development

```bash
npm install
npm run check
```

The main local example lives at [`examples/basic.ts`](examples/basic.ts).
