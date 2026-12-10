# AGENTS

## Project

- Node.js 24
- TypeScript
- Jest
- ESLint and Prettier
- Source code lives in `src/`.
- Tests live in `tests/`.
- Compiled output is written to `dist/`.

## Commands

- Run all development lifecycle commands inside the Docker container.
- Prefer `make` targets when they are available.
- Use raw Docker commands only when `make` is unavailable or a task is not exposed by the `Makefile`.
- Docker Compose is configured in `./docker-compose.yml`; the application service is `app`.
- Build and start the long-running containers with `make docker-build` and `make docker-up` before running commands that execute in the `app` container.
- Raw command pattern:
  `docker compose exec -u "$(id -u)" app npm run {{command}}`

| Task | Command |
| --- | --- |
| Build containers | `make docker-build` |
| Start containers | `make docker-up` |
| Stop containers | `make docker-down` |
| Restart containers | `make docker-restart` |
| Follow container logs | `make docker-logs` |
| Install dependencies | `make install` |
| Add package | `make install-package LIBRARY={{LIBRARY}}` |
| Add dev package | `make install-package-dev LIBRARY={{LIBRARY}}` |
| Remove package | `make remove-package LIBRARY={{LIBRARY}}` |
| Build | `make build` |
| Start application | `make start` |
| Run pending database migrations | `make migrate` |
| Roll back all database migrations and rerun them | `make migrate-refresh` |
| Install dependencies and watch TypeScript compilation | `make watch` |
| Fix lint and formatting | `make fixer` |
| Check formatting and lint | `make linter` |
| Check architecture dependency boundaries | `make architecture` |
| Run unit and integration tests | `make test` |
| Run unit tests | `make test-unit` |
| Run integration tests against PostgreSQL | `make test-integration` |
| Watch unit tests | `make test-watch` |
| Run unit tests with coverage | `make test-coverage` |
| Mutation testing | `make test-mutation` |
| Mutation testing dry run | `make test-mutation-dry` |
| Check formatting, lint, architecture, build, and all tests | `make verify` |
| Shell | `make shell` |

## Workflow

- Keep changes focused and follow existing project patterns.
- Add or update Jest tests for behavior changes; production code changes must be covered by unit tests.
- Avoid new dependencies unless clearly justified. If dependencies change, use the commands above and keep the lockfile in sync.
- Prefer running `make verify` to perform all non-mutating checks in one command.
- If checking separately, run `make fixer`, then `make linter`, then `make architecture`, then `make test`.
- If any verification step fails, stop and fix the issue before continuing.
- Run mutation testing at the very end with `make test-mutation`, only after `make verify` is passing, and always ask for the user's confirmation before running it.
- `make fixer` can modify files; inspect the diff afterward before finalizing changes.

## Code conventions

### Coding

- Prefer simplicity and readability.

### Contracts and implementations

- Contracts, interfaces, and shared data types live under `src/Contracts/`.
- Concrete implementations live outside `src/Contracts/`.
- Keep public contracts small and UI-agnostic; put specific behavior in implementation modules.

### TypeScript

- Use `.js` extensions for local ESM imports in TypeScript files.
- Create branded values, such as `Id`, through their factory functions instead of direct type assertions outside the defining module.

### Persistence

- Add repository contracts and tokens under `src/Contracts/Domain/`; register implementations in `src/Persistence/createEntityManager.ts`.
- Keep migrations, Kysely table types, and `KyselyDatabase.ts` in sync. Use timestamp-prefixed migration filenames with `up`/`down` functions.

### Configuration

- Load config through `getApplicationConfig()` (cached, requires `.config/storyteller.json`, loads dotenv). Add new fields to `ApplicationConfig`.

### Testing

- Unit tests live in `tests/unit/`.
- Integration tests live in `tests/integration/`.
- Shared test helpers live in `tests/helper/`.
- Do not create tests of any kind for migrations (`src/Migrates/*.ts`).
- Do not create tests of any kind for prompts (`prompts/*.liquid`).
- Do not create tests for entry points (`src/index.ts`, `src/migrate.ts`).
- For Kysely repositories (`src/Persistence/Kysely/**/*Repository.ts`), create integration tests only; do not create unit tests.
- Use `useTestDatabase()` for per-test rollback. Repositories owning transactions need committed fixtures, scoped cleanup, and connection disposal.
- Reuse `tests/helper/` utilities: `createInsertHelper`, `createSelectHelper`, `createDeleteHelper`, and `createTestLogger`.
- Group all tests by a related method name.

## Guardrails

- Do not revert or overwrite unrelated user changes.
- Check the existing diff before making broad edits.
- Keep unrelated refactors out of task-focused changes.
- Mention any verification command that was not run.
