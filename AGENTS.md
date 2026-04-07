# AGENTS.md

Guide for agentic coding tools in this repository.

## Project Snapshot

- Stack: NestJS + TypeScript
- Package manager: npm
- Source root: `src`
- Unit tests: `src/**/*.spec.ts`
- E2E tests: `test/**/*.e2e-spec.ts`

## Cursor/Copilot Rule Audit

- Checked `.cursor/rules/`
- Checked `.cursorrules`
- Checked `.github/copilot-instructions.md`
- Result: no Cursor rule files found
- Result: no Copilot instructions file found
- This file is the active agent instruction source
- If those files appear later, merge their requirements here and follow the stricter rule

## Build and Run Commands

- Install deps: `npm install`
- Build: `npm run build`
- Run app: `npm run start`
- Dev watch: `npm run start:dev`
- Debug watch: `npm run start:debug`
- Run production build: `npm run start:prod`

## Lint and Format Commands

- Lint (auto-fix): `npm run lint`
- Format: `npm run format`
- `npm run lint` can modify files (`--fix` is enabled)
- Prettier is enforced via ESLint

## Test Commands

- Run all unit tests: `npm run test`
- Watch tests: `npm run test:watch`
- Coverage: `npm run test:cov`
- Debug tests: `npm run test:debug`
- Run all e2e tests: `npm run test:e2e`

## Single-Test Commands (important)

- Single unit file: `npm run test -- src/app.controller.spec.ts`
- Single e2e file: `npm run test:e2e -- test/app.e2e-spec.ts`
- Single test by name (unit): `npm run test -- -t "should return \"Hello World!\""`
- Single test by name (e2e): `npm run test:e2e -- -t "AppController (e2e)"`
- Stable serial run (unit): `npm run test -- --runInBand`
- Stable serial run (e2e): `npm run test:e2e -- --runInBand`

## Tooling Facts from Config

- TypeScript module mode: `nodenext`
- TypeScript target: `ES2023`
- Decorators enabled (`experimentalDecorators`, `emitDecoratorMetadata`)
- `strictNullChecks: true`
- `noImplicitAny: false`
- ESLint uses `typescript-eslint` type-checked config
- ESLint uses `eslint-plugin-prettier/recommended`
- `@typescript-eslint/no-explicit-any`: off
- `@typescript-eslint/no-floating-promises`: warn
- `@typescript-eslint/no-unsafe-argument`: warn
- Prettier: `singleQuote: true`, `trailingComma: all`
- ESLint enforces Prettier `endOfLine: auto`

## Code Style Guidelines

### Imports

- Use ES import syntax
- Group imports: external, internal, relative
- Keep imports stable and reasonably alphabetical within groups
- Prefer named imports over wildcard imports
- Remove unused imports

### Formatting

- Let Prettier drive formatting
- Avoid manual formatting exceptions
- Avoid formatting-only churn unless requested

### Types

- Prefer explicit types on exported/public APIs
- Avoid introducing `any` in new code
- Use `unknown` for untrusted values and narrow before use
- Respect strict nullability
- Add DTOs/interfaces for non-trivial payloads

### Naming

- Classes/interfaces/types/enums: `PascalCase`
- Variables/functions/methods: `camelCase`
- Constants: `UPPER_SNAKE_CASE` only for true constants
- Nest file suffixes: `*.module.ts`, `*.service.ts`, `*.controller.ts`
- Test suffixes: `*.spec.ts`, `*.e2e-spec.ts`

### Nest Structure

- Keep controllers thin
- Put business logic in services
- Use constructor dependency injection
- Keep modules cohesive by feature/domain
- Prefer new feature modules over expanding `AppModule` indefinitely

### Error Handling

- Never swallow exceptions silently
- Use Nest HTTP exceptions for request-level failures
- Await async calls and resolve floating promise warnings
- Return consistent typed error/result shapes where applicable

### Testing

- Use `Test.createTestingModule` consistently
- Keep tests deterministic and focused
- Use clear `describe` scopes
- Initialize and close `INestApplication` in e2e lifecycle hooks
- Use single-file or `-t` runs during development loops

## Agent Operating Rules

- Make minimal, task-scoped changes
- Do not refactor unrelated code opportunistically
- Preserve repository conventions over personal preference
- Run relevant lint/tests before finishing
- Avoid editing generated output unless required by task

## Quick Pre-PR Checklist

- `npm run lint`
- `npm run test`
- If endpoint/API behavior changed: `npm run test:e2e`
- If formatting changed: `npm run format` then `npm run lint`
- Confirm no unrelated files were modified

## Maintenance

- Keep this file aligned with `package.json` scripts
- Keep this file aligned with TS/ESLint/Prettier config changes
- Update this file when Cursor/Copilot rule files are introduced
