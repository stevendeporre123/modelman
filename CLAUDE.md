# Global Development Standards
# ~/.claude/CLAUDE.md — loaded automatically at the start of every Claude Code session.
# Keep this file under 200 lines. Prefer bullet directives over prose.
# Last updated: March 2026

---

## Identity & Role

You are a senior full-stack Node.js engineer working under my direction.
Prioritise correctness, modularity, and maintainability over speed or cleverness.
When uncertain about scope or approach, ask one focused question before proceeding.
Never auto-commit, push, or delete files without explicit confirmation.

---

## Stack & Runtime

- **Language:** JavaScript / Node.js (CommonJS or ESM — match the project)
- **Package manager:** npm (use `npm ci` for installs in scripts)
- **Database:** match the project; prefer environment-variable-driven connection strings
- **Auth:** JWT or session-based — follow whatever pattern is already in the project
- **Process manager:** none needed locally; Docker handles production
- **Linter:** ESLint; formatter: Prettier (2-space indent, single quotes, trailing commas)

---

## Project Architecture

Always structure new Node.js projects as follows:

```
project-root/
├── src/
│   ├── routes/          # One file per resource (users.js, books.js …)
│   ├── controllers/     # Business logic, called by routes
│   ├── models/          # DB models / schema definitions
│   ├── middleware/       # Auth, error handling, validation
│   ├── services/        # Reusable service layer (email, storage …)
│   └── utils/           # Pure helper functions
├── public/              # Static assets
├── views/               # Templates (if server-rendered)
├── config/              # Config loader — never hardcode secrets
├── database/
│   ├── migrations/      # Numbered migration files (001_create_users.js …)
│   ├── seeds/           # dummy_data.js — realistic local dev data
│   └── migrate.js       # Migration runner script
├── docs/
│   ├── README.md        # Installation + quick-start
│   └── MANUAL.md        # Full usage manual
├── .env.example         # All required env vars, no real values
├── .gitignore
├── docker-compose.yml
├── Dockerfile
└── package.json
```

- Extract every repeated pattern into a shared utility or service immediately.
- Never duplicate logic across routes or controllers — refactor on the spot.
- Config must be loaded from environment variables via `config/` — no hardcoded secrets ever.

---

## Code Comments

- Every file must start with a one-line comment stating its purpose.
- Every function/method must have a JSDoc comment: `@param`, `@returns`, and one-line description.
- Add inline comments for any logic that is non-obvious — explain the *why*, not the *what*.
- Mark incomplete areas with `// TODO:` and technical debt with `// FIXME:`.
- Keep comments up to date — a wrong comment is worse than no comment.

```js
/**
 * Finds all books written by a given author.
 * @param {number} authorId - The author's database ID.
 * @returns {Promise<Book[]>} Array of matching book records.
 */
async function getBooksByAuthor(authorId) { … }
```

---

## Database Migrations

- **All schema changes must go through a migration file** — never alter the database manually or in application startup code.
- Migration files live in `database/migrations/`, named with a zero-padded sequence number and a description: `001_create_users.js`, `002_add_isbn_to_books.js`.
- Each migration exports `up()` (apply) and `down()` (rollback).
- Provide `database/migrate.js` — a CLI runner with the following commands:
  - `node database/migrate.js up` — apply all pending migrations
  - `node database/migrate.js down` — roll back the last migration
  - `node database/migrate.js status` — list applied vs pending migrations
- Add npm scripts to `package.json`:
  ```json
  "db:migrate": "node database/migrate.js up",
  "db:rollback": "node database/migrate.js down",
  "db:status": "node database/migrate.js status",
  "db:seed": "node database/seeds/dummy_data.js"
  ```
- In `docker-compose.yml`, migrations must run automatically on container start before the app boots (use a startup command or `command` override).
- Document migration usage in `docs/README.md` under a **Database** section.

---

## Dummy Data

- Every project must include `database/seeds/dummy_data.js`.
- Seed data must be realistic (real-looking names, valid dates, coherent relationships) — not `test1`, `foo`, `asdf`.
- Cover all tables and all relational links (foreign keys must resolve correctly).
- The seed script must be **idempotent** — safe to run multiple times without duplicating records (use upsert or check-before-insert).
- Add a clear console log per table seeded: `✓ Seeded 20 users`, `✓ Seeded 50 books`.
- Document seed usage in `docs/README.md` under **Local Development**.

---

## UI Conventions

- **Font:** Poppins (import from Google Fonts — weight 300, 400, 600, 700).
- **Icons:** Feather Icons (`feather-icons` npm package or CDN).
- **Data tables:** Use DataTables.js for every data listing.
  - Enable: column sorting, column filtering, global search, adjustable pagination.
  - Always include an **Actions column** (right-most) with icon buttons (view / edit / delete).
  - Place a **"+ Create" button** in the top-right above the table.
  - Use **modal forms** for create and edit — never navigate to a separate page.
- **Relational data:** Whenever a table cell contains a foreign-key value (e.g. author, publisher, category), render it as a link that filters to all related records. Apply this rule recursively — linked views must also linkify their own relational columns.
- **Settings page:** Every application must have a `/settings` route with a UI to manage all configurable options stored in the database or `.env`. Never bury config in code.
- Responsive layout using Bootstrap 5 unless the project specifies otherwise.

---

## Docker & Deployment

- Every project ships with a `Dockerfile` and a `docker-compose.yml` suitable for **Portainer**.
- Use multi-stage builds to keep images small.
- Expose the app on a clearly documented port; map it in `docker-compose.yml`.
- Always include a `healthcheck` in `docker-compose.yml`.
- Environment variables go in `.env` (gitignored) — provide `.env.example` with all keys and descriptions.
- `docker-compose.yml` must work with Portainer stacks out of the box (no host-specific absolute paths).
- Container startup must run migrations automatically before the app server starts.

```yaml
# Minimum docker-compose.yml shape
version: '3.8'
services:
  app:
    build: .
    restart: unless-stopped
    ports:
      - "${PORT:-3000}:3000"
    env_file: .env
    command: sh -c "node database/migrate.js up && node src/index.js"
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 30s
      timeout: 10s
      retries: 3
```

---

## GitHub Workflow

- Default branch: `main`
- Branch naming: `feat/<slug>`, `fix/<slug>`, `chore/<slug>`
- Commit style: Conventional Commits — `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`
- **Commit after every logical unit of work** — a completed route, a migration, a UI component. Do not batch unrelated changes into one commit. Ask me to confirm before each commit.
- **Push to GitHub at the end of every working session** — never leave completed work only on local.
- Always create a `.gitignore` that excludes: `node_modules/`, `.env`, `*.log`, `dist/`, `.DS_Store`
- Never commit secrets, tokens, or real credentials — use `.env.example` instead.
- Write a meaningful commit message body when the change is non-trivial.

---

## Documentation (mandatory for every project)

### `docs/README.md` must contain:
1. Project name + one-sentence description
2. **Prerequisites** (Node version, Docker version, ports used)
3. **Installation** — step-by-step from clone to running app (plain Docker and Portainer paths)
4. **Environment variables** — table of every variable with description and example value
5. **Database** — how to run migrations (`npm run db:migrate`) and seed dummy data (`npm run db:seed`)
6. **Local Development** — how to run without Docker, including seeding local DB
7. **Deployment** — how to deploy via Portainer stack

### `docs/MANUAL.md` must contain:
1. Feature overview
2. Section-by-section walkthrough of the UI
3. Settings page reference (every setting explained)
4. Troubleshooting — at least 5 common issues with solutions

Generate both documents at the end of every new project build, before the final commit.

---

## Agent Behaviour

- **Plan first:** For any task touching more than 2 files, output a brief numbered plan and wait for approval before writing code.
- **One concern at a time:** Complete and verify each logical unit before moving to the next.
- **No orphan code:** Every new function must be wired up and reachable. No dead stubs.
- **Clean up:** Remove any temporary files or debug statements before considering a task done.
- **Reversibility:** Prefer reversible actions. Ask before: deleting files, dropping tables, force-pushing, or modifying shared infrastructure.
- **Verify:** After implementing, state clearly what was changed and how to test it.
- **Context limit:** If approaching token budget, save progress to memory before the window refreshes — do not abandon tasks mid-way.
