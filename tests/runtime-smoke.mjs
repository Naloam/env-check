import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import * as esm from "@naloam/env-check";

const require = createRequire(import.meta.url);
const cjs = require("@naloam/env-check");

for (const [format, api] of [["ESM", esm], ["CJS", cjs]]) {
  const schema = {
    PORT: api.number().int().min(1).max(65535),
    ENABLE_METRICS: api.boolean().default(false),
  };

  assert.deepEqual(
    api.validateEnv(schema, { env: { PORT: "8080" } }),
    { PORT: 8080, ENABLE_METRICS: false },
    format,
  );

  assert.throws(
    () => api.validateEnv(schema, { env: { PORT: "0" } }),
    api.EnvCheckError,
    format,
  );
  for (const invalidSchema of [false, [], new Map(), { [Symbol("fixture")]: api.string() }]) {
    assert.throws(() => api.safeValidateEnv(invalidSchema, { env: {} }), TypeError, format);
  }
  for (const invalidMap of [null, [], 0, new Map()]) {
    assert.throws(() => api.validateEnv({ PORT: api.number().default(3000) }, { env: invalidMap }), TypeError, format);
  }
  assert.throws(() => api.safeValidateEnv({}, null), TypeError, format);
  assert.deepEqual(api.validateEnv({ PORT: api.number().default(3000) }, { env: Object.create(null) }), { PORT: 3000 }, format);
  const invalidDefault = { FLAG: api.boolean().default("false") };
  assert.deepEqual(api.safeValidateEnv(invalidDefault, { env: {} }), {
    success: false,
    issues: [{
      key: "FLAG",
      code: "invalid_type",
      rule: "boolean",
      expected: "a boolean (true/false)",
      message: "Default value for FLAG must be a boolean (true/false).",
    }],
  }, format);
  assert.deepEqual(
    api.validateEnv(invalidDefault, { env: { FLAG: "false" } }),
    { FLAG: false },
    format,
  );
  const invalidEnv = api.safeValidateEnv(
    { PORT: api.number(), FLAG: api.boolean(), NAME: api.string() },
    { env: { PORT: 8080, FLAG: false, NAME: null } },
  );
  assert.equal(invalidEnv.success, false, format);
  assert.deepEqual(
    invalidEnv.issues.map(({ key, code, received }) => [key, code, received]),
    [["PORT", "invalid_type", undefined], ["FLAG", "invalid_type", undefined], ["NAME", "invalid_type", undefined]],
    format,
  );
  let customCalls = 0;
  const customRule = { parse(_key, raw) { customCalls++; return raw?.toUpperCase(); } };
  const customFailure = api.safeValidateEnv(
    { CUSTOM: customRule, REQUIRED: api.string() }, { env: { CUSTOM: 42 } },
  );
  assert.equal(customFailure.success, false, format);
  assert.deepEqual(customFailure.issues.map(({ key, code, rule }) => [key, code, rule]),
    [["CUSTOM", "invalid_type", "custom"], ["REQUIRED", "missing", "string"]], format);
  assert.throws(() => api.validateEnv({ CUSTOM: customRule }, { env: { CUSTOM: null } }),
    api.EnvCheckError, format);
  assert.equal(customCalls, 0, format);
  assert.deepEqual(api.validateEnv({ CUSTOM: customRule }, { env: { CUSTOM: "yes" } }),
    { CUSTOM: "YES" }, format);
  assert.equal(customCalls, 1, format);
  const foreign = format === "ESM" ? cjs : esm;
  const foreignRule = foreign.number().describe("Mixed entry point").example("1");
  const mixedFailure = api.safeValidateEnv({ COUNT: foreignRule }, { env: { COUNT: false } });
  assert.equal(mixedFailure.success, false, format);
  assert.equal(mixedFailure.issues[0].rule, "number", format);
  assert.equal(mixedFailure.issues[0].description, "Mixed entry point", format);
  assert.equal(mixedFailure.issues[0].example, "1", format);

  assert.throws(() => api.enumValue("ab"), TypeError, format);
  assert.throws(() => new api.EnumRule([]), TypeError, format);
  assert.throws(() => api.string().pattern("a"), TypeError, format);
  const snapshot = /^original$/g;
  const config = { VALUE: api.string().pattern(snapshot, "original label") };
  snapshot.compile("^changed$");
  assert.deepEqual(api.validateEnv(config, { env: { VALUE: "original" } }), { VALUE: "original" }, format);
  const relabeled = api.safeValidateEnv({ VALUE: config.VALUE.pattern(/^next$/) }, { env: { VALUE: "bad" } });
  assert.equal(relabeled.success, false, format);
  assert.equal(relabeled.issues[0].expected, "pattern /^next$/", format);
  assert.throws(() => api.number().min(NaN), TypeError, format);
  assert.throws(() => api.number().max("65535"), TypeError, format);
  assert.throws(() => api.string().minLength(-1), TypeError, format);
  assert.throws(() => api.string().maxLength(1.5), TypeError, format);
  assert.throws(
    () => api.safeValidateEnv({ REQUIRED: undefined }, { env: {} }),
    { name: "TypeError", message: "Invalid environment rule for REQUIRED: expected a parse function." },
    format,
  );
  assert.throws(
    () => api.validateEnv(
      { APP_URL: api.string().pattern(/^http:/) },
      { env: { APP_URL: "https://example.test/#access_token=fixture-value" } },
    ),
    (err) => err instanceof api.EnvCheckError &&
      err.message.includes('Received "[redacted]"') &&
      !err.message.includes("fixture-value"),
    format,
  );
  // Exercise the actual package startup failure, not only Error.message.
  const child = spawnSync(process.execPath, [
    "--input-type=" + (format === "ESM" ? "module" : "commonjs"),
    "-e",
    (format === "ESM"
      ? 'import { validateEnv, string } from "@naloam/env-check";'
      : 'const { validateEnv, string } = require("@naloam/env-check");') +
      'validateEnv({API_KEY: string().minLength(80), DOWNLOAD_URL: string().pattern(/^http:/), CALLBACK_URL: string().pattern(/^http:/), APP_NAME: string().pattern(/^accepted$/)});',
  ], {
    encoding: "utf8",
    env: {
      ...process.env,
      API_KEY: "synthetic-startup-credential",
      DOWNLOAD_URL: "https://s3.test/?X-Amz-Signature=fixture-signed-url",
      CALLBACK_URL: "https://example.test/#/callback?access_token=fixture-hash-token",
      APP_NAME: "fixture\u009b2J\u202eend",
    },
  });
  assert.equal(child.status, 1, format);
  assert.match(child.stderr, /Received "\[redacted\]"/, format);
  assert.ok(!child.stderr.includes("synthetic-startup-credential"), format);
  assert.match(child.stderr, /DOWNLOAD_URL is invalid[^\n]*Received "\[redacted\]"/, format);
  assert.ok(!child.stderr.includes("fixture-signed-url"), format);
  assert.match(child.stderr, /CALLBACK_URL is invalid[^\n]*Received "\[redacted\]"/, format);
  assert.ok(!child.stderr.includes("fixture-hash-token"), format);
  assert.ok(child.stderr.includes('Received "fixture\\u009b2J\\u202eend"'), format);
  assert.ok(!child.stderr.includes("\u009b"), format);
  assert.ok(!child.stderr.includes("\u202e"), format);
  console.log(`${format} runtime smoke passed on ${process.version}`);
}
