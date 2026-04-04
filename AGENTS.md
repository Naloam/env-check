# env-check Repository Guidelines

## Project Purpose

- `env-check` is a minimal Node library for validating environment variables at application startup.
- The library must fail fast with human-readable error messages before the app continues booting.
- The repo name is `env-check`; the package name should stay publishable, so use the scoped package name `@naloam/env-check` unless the owner later frees the unscoped name.

## Product Scope

- MVP focuses on startup validation for required and optional variables, defaults, type parsing, format validation, and readable aggregated errors.
- First-class validators should cover string, number, boolean, enum, URL, and email.
- Numeric guards should cover min, max, and integer-only checks.
- String guards should stay lightweight and useful, such as min length, max length, and regex pattern matching.
- Do not add framework integrations, file loading, CLI features, or schema generation in the MVP unless `PROJECT_PLAN.md` changes.

## Repository Structure

- `src/` contains the runtime library and all public exports.
- `tests/` contains Vitest coverage for public behavior.
- `examples/` contains small usage examples with fake values only.
- `.github/workflows/` contains CI only.
- `.ai/` is for local prompts or AI scratch files and must remain gitignored.

## Engineering Rules

- Use TypeScript with strict settings and explicit public return types.
- Keep the runtime dependency footprint minimal. Prefer zero runtime dependencies unless a dependency materially improves correctness without bloating the package.
- Public modules should be side-effect free.
- Public APIs should feel small and stable; avoid clever abstractions that make type inference hard to understand.
- Error messages should be direct, actionable, and readable in a terminal.
- Prefer immutable builder patterns over mutating shared config.

## Testing Rules

- Add or update tests for every public behavior change.
- Test failure cases as thoroughly as success cases.
- Keep tests readable with inline schemas and inline env objects.
- Run `npm run check` before finishing major work.

## Git And Release Hygiene

- Keep commits scoped to one logical feature or milestone.
- The requested workflow for this repo is one commit per completed feature increment.
- Never commit secrets, `.env` files, local prompt files, or AI scratch files.
- Use `gh` for GitHub repository creation and pushing.
- Example env values must stay obviously fake.

## Current Roadmap

- Treat `PROJECT_PLAN.md` as the source of truth for scope, sequencing, and acceptance criteria.
