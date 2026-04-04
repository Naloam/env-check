# env-check Project Plan

## 1. Vision

Build a tiny, well-typed Node library that validates environment variables at startup and fails fast with readable error messages. The library should cover the most common application boot-time checks without pulling users into a large schema framework.

## 2. Problem Statement

Applications often read `process.env` lazily. Missing or malformed values then surface mid-request or deep inside service startup, which produces poor error messages and slower debugging. `env-check` should move those failures to the beginning of boot and explain exactly what is wrong.

## 3. Product Goals

- Validate env input at startup with a minimal API.
- Return fully typed output for validated values.
- Support required and optional variables plus defaults.
- Support format checks for URL and email.
- Support numeric parsing and range constraints.
- Produce a single aggregated error with actionable messages.
- Stay small enough to understand in one sitting.

## 4. Non-Goals

- Loading `.env` files directly.
- Framework-specific adapters for Next.js, NestJS, Fastify, or others.
- Async validation.
- Secret redaction tooling beyond not echoing sensitive values by default.
- A CLI, code generator, or config file format.

## 5. API Direction

Proposed primary API:

```ts
import {
  validateEnv,
  string,
  number,
  boolean,
  email,
  url,
  enumValue,
} from "@naloam/env-check";

const env = validateEnv({
  NODE_ENV: enumValue(["development", "test", "production"]),
  PORT: number().int().min(1).max(65535).default(3000),
  DATABASE_URL: url(),
  ADMIN_EMAIL: email().optional(),
  LOG_LEVEL: string().default("info"),
  METRICS_ENABLED: boolean().default(false),
});
```

Supporting API:

- `safeValidateEnv(schema, options)` for non-throwing flows.
- `formatEnvIssues(issues, options)` for custom logging or testing.
- `EnvCheckError` to expose structured validation details.

## 6. Validation Scope

MVP validators:

- `string()`
- `number()`
- `boolean()`
- `url()`
- `email()`
- `enumValue([...])`

MVP modifiers and guards:

- `.optional()`
- `.default(value)`
- `.min(...)` and `.max(...)` for numbers
- `.int()` for numbers
- `.minLength(...)`, `.maxLength(...)`, `.pattern(...)` for strings
- `.describe(...)` and `.example(...)` for friendlier error hints

## 7. Error Reporting Direction

Errors should aggregate all failures into one exception instead of stopping at the first invalid key. The formatted output should:

- lead with a short summary
- list each broken variable on its own line
- say whether the variable is missing or invalid
- explain the expected type or rule
- avoid dumping full secrets when values look sensitive
- end with one clear remediation hint

## 8. Technical Approach

- Language: TypeScript
- Package format: dual ESM and CJS
- Build: `tsup`
- Tests: `vitest`
- Package manager: `npm`
- Runtime dependency policy: zero runtime dependencies unless correctness would clearly benefit

Suggested file layout:

- `src/rules.ts` for rule factories and shared builder logic
- `src/validate.ts` for schema execution
- `src/error.ts` for issue types and formatter
- `src/index.ts` for public exports
- `tests/*.test.ts` for public behavior coverage

## 9. Implementation Sequence

### Phase 0: Repository Initialization

- create the repo under `~/Projects/env-check`
- create `AGENTS.md`
- create this project plan
- create a local AI prompt file under `.ai/`
- set strict ignore rules for secrets and AI artifacts

### Phase 1: Tooling Scaffold

- initialize `package.json`
- configure TypeScript, build, and test scripts
- configure package exports for ESM, CJS, and types

### Phase 2: Core Rule DSL

- implement rule builders with immutable chaining
- implement schema inference types
- cover required, optional, and default behavior

### Phase 3: Validation Engine And Errors

- implement startup validation execution
- add aggregated issue collection
- add readable error formatting and `EnvCheckError`
- add safe and throwing validation entry points

### Phase 4: Docs, Examples, And CI

- add README with positioning, usage, and API notes
- add examples
- add CI workflow
- run final quality checks

## 10. Commit Plan

- Commit 1: initialize repository scaffolding and local operating rules
- Commit 2: add package tooling scaffold
- Commit 3: implement rule builders and validation engine
- Commit 4: add human-readable error formatting, tests, and examples
- Commit 5: add README, CI, and release-ready polish

## 11. GitHub And Security Rules

- create the remote repo with `gh repo create`
- push only tracked source, docs, and workflow files
- keep `.ai/`, prompt files, `.env*`, and key material ignored
- do not store real secrets in tests, examples, screenshots, or docs

## 12. Acceptance Criteria

The project is complete when:

- the package builds cleanly
- tests pass
- the public API is documented
- example usage shows startup validation clearly
- Git history is split into logical feature commits
- the repo is pushed to GitHub with ignored sensitive and AI files excluded
