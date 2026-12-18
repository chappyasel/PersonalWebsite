# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Read `AGENTS.md` for repository-owned skill guidance. In particular, changes to the Book Notes schema, Notion mapping, sync behavior, tag taxonomy, or query workflow must be reviewed against `.agents/skills/book-notes/SKILL.md` in the same change.

## Agent skills

### Issue tracker

Issues and PRDs are tracked in this repository's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Domain docs

This repository uses a multi-context domain map. See `docs/agents/domain.md`.

## Commands

### Development

```bash
pnpm verify           # Code gate: types, lint, unit suite, meadow check
pnpm verify:artifacts # Artifact gate: committed generated files still fresh
pnpm dev              # Start development server (http://localhost:3000)
pnpm build            # Build the application for production
pnpm fix              # Run ESLint with auto-fix (no Prettier: format only the lines you change)
pnpm lint             # Run ESLint
pnpm typecheck        # next typegen, then tsc --noEmit
pnpm typegen          # Write next-env.d.ts and .next/types without a build
```

Two gates, because they fail for different reasons and want different fixes.

`pnpm verify` is the code gate and the one CI runs: `next typegen`, `tsc`,
`eslint --max-warnings 0`, the unit suite, and `pnpm check:meadow`. Everything
in it is deterministic and needs no credentials, so red means someone broke the
code.

`pnpm verify:artifacts` strictly checks whether committed generated files still
match the sources they were made from. That includes the room OG cards: the
homepage card and one card each for `/projects`, `/musings`, `/talks`, and
`/golf`, all captured from the live room in screenshot mode
(`scripts/generate/room-og-config.mjs`). Each card's manifest hashes the files
its shelf is built from, and regenerating a card needs a production build with
database credentials. `.github/workflows/refresh-home-og.yml` reports stale
cards as warnings. Keeping artifact freshness out of `pnpm verify` is
deliberate: a code gate that can never go green is a code gate people learn to
ignore.

A changed hash is a proxy, and usually a wrong one: most edits to a watched
file do not move the picture. The real check runs after a local `pnpm build`.
`postbuild` serves the new build, renders every card whose hashes moved, and
compares the pixels with the committed JPEG. When they match, it restamps the
card and its manifest without a warning. When they differ, it leaves the
committed card alone, writes the new render to `.next/cache/room-og/<slug>.jpg`,
and prints the command that adopts it. It never runs on Vercel or in CI and
never fails the build, and `ROOM_OG_POSTBUILD=0` skips it for one build. Each
card it renders costs a few minutes of software WebGL.

`pnpm install` configures `.githooks/pre-commit` unless another
`core.hooksPath` is already in use. The hook checks the Git index, not the
working tree, so partial commits are safe. It does not report hash staleness.
It warns only when a staged card is not the capture its manifest describes,
such as a JPEG replaced by hand. To refresh cards on purpose, run
`pnpm generate:room-og:local` for every card or add `--unit <slug>` for one,
then stage the JPEG and manifest it writes. `pnpm generate:home-og:local` is
the About card alone.

Neither gate measures bundle size, and nothing else does either. The homepage
first load matters: it is the boot path for the 3D room, and one value import
of three.js on the page's static graph adds about 98 KB gzipped before first
paint. `initialGraph.test.ts` guards that one case by walking the import graph.
There is deliberately no byte ceiling. A gzipped first-load budget used to run
on `postbuild` and it failed production builds after merges, so it was removed
on 2026-09-04. Do not add it back in any form that can fail `pnpm build`. If a
change is likely to grow the homepage first load by a lot, say so in the PR and
let the owner decide.

Run `pnpm typegen` before `pnpm exec tsc --noEmit` or `pnpm lint` in a fresh
worktree. `next-env.d.ts` and `.next/types` are gitignored, and without them
the `public/images/...` imports in About and Projects fail to resolve.
TypeScript reports eight phantom TS2307s, and the type-aware lint rules turn
the same imports into `no-unsafe-assignment` errors. `pnpm verify` and
`pnpm typecheck` generate them first; `pnpm exec tsc` on its own does not.

### Database Management

```bash
./start-database.sh   # Start local PostgreSQL in Docker
pnpm db:generate      # Generate Drizzle migrations from schema changes
pnpm db:migrate:dev   # Runs on PRODUCTION unless .env.development.local sets DATABASE_URL
pnpm db:migrate:prod  # Run migrations on production database
```

## Architecture

### Tech Stack

- **Next.js 16** with App Router and TypeScript, shadcn/ui
- **tRPC v11** for type-safe APIs with React Query
- **Drizzle ORM** with PostgreSQL
- **NextAuth.js** for authentication
- **Tailwind CSS** with custom warm color palette
- **Framer Motion** for animations
- **PostHog** for analytics
- **State**: React Query (via tRPC) for server state

### Project Structure

```
/src
├── app/              # Next.js App Router pages and components
│   ├── api/         # API routes (auth, trpc, custom endpoints)
│   └── components/  # Main UI components (About, Projects, BlogPosts, etc.)
├── server/          # Backend logic
│   ├── api/         # tRPC routers and configuration
│   ├── auth.ts      # NextAuth configuration
│   └── db/          # Database connection and Drizzle schema
└── lib/             # Shared utilities
```

### Key Patterns

- **Path Aliases**: Use `~/*` for src imports (e.g., `~/server/db`), `~~/*` for public assets (configured in tsconfig.json)
- **Type Safety**: End-to-end types from database through tRPC to frontend using SuperJSON transformer
- **Static Data**: Projects and blog posts stored in `/public/data/` JSON files.
  The three Notion documents (`manual.json`, `routine.json`, `systems.json`)
  are synced by `pnpm generate:manual`, `generate:routine`, and
  `generate:systems`; each has a `*.data.test.ts` that pins the shape the
  page, OG card, search index, and homepage card depend on.
  `github.json` is the committed snapshot of GitHub activity behind the Projects
  placard; `pnpm generate:github` refreshes it, and with `GITHUB_TOKEN` set the
  page fetches live data instead (`src/server/queries/github.ts`)
- **HDR accent**: Safari shows HDR only in video, so the blinker's block carries
  a tiny looping video plate over its CSS or shader fill (`HdrFill`), loaded only
  on an HDR screen. `pnpm generate:hdr-accent` rebuilds `public/hdr/` from
  `CROSSING_TOKENS`; rerun it when the accent changes. Small flat solid marks
  take a plate, and glows and gradients stay SDR. Hide a plate with
  `visibility: hidden`, because a video under opacity 0 still holds the screen in
  HDR mode.
- **tRPC Setup**: Uses v11 RC with React Query integration, batch streaming, and development timing middleware
- **API Routes**: All new API endpoints MUST be created as tRPC routers in `/src/server/api/routers/`
  - Do NOT create new REST endpoints in `/src/app/api/` (except webhooks or third-party integrations)
  - Use `publicProcedure` for unauthenticated endpoints and `ownerProcedure` for the owner's Google session (`OWNER_EMAIL`, signed in at `/weight-log/edit`). Dad's Journal and YouTube use `cookieProtectedProcedure` (ADR 0003)
  - Use `.query()` for GET-like operations (cacheable), `.mutation()` for POST/PUT/DELETE
  - Register new routers in `/src/server/api/root.ts`

### Database Schema

Uses Drizzle ORM with PostgreSQL. Main tables:

- NextAuth tables (users, accounts, sessions, verification_tokens)
- Custom posts table for content management

Schema changes workflow:

1. Edit `src/server/db/schema.ts`
2. Run `pnpm db:generate` to create a migration
3. To apply it locally, run `./start-database.sh`, set `DATABASE_URL` in `.env.development.local`, then run `pnpm db:migrate:dev`. With that line commented out, as it is by default, the command migrates the production database ([facts](docs/facts.md))

### Styling

- Neutral color palette: background `rgb(245, 245, 245)`, text/title `rgb(115, 115, 115)`
- Tailwind utilities with `tailwindcss-motion` and `tailwindcss-intersect` plugins
- SF Pro Display font (via Geist package) for sans-serif, Georgia for serif
- Body text uses serif font (font-serif class)

## Build wave

- Plans live in `docs/plans/<topic>.md`, and each build review lives beside its
  plan as `docs/plans/<topic>-build-review.md`.
- The OpenAI review Action (`.github/workflows/openai-review.yml`) comments on
  every PR, and the lead answers each finding before merge. The deep review is Codex, then a fresh Claude reviewer.
- A slice waits for the deep review when it touches access control, database
  migrations or imports, or writes to an outside service. Otherwise it is
  on-screen.
- Work lands as a squash-merged PR. Merging to `main` deploys production
  through Vercel; a finished PR merges by default once its checks pass and its
  findings are answered (owner, 2026-12-09), as AGENTS.md "Reviews and merging" says.
- UI checks run on the worker Mac and are shown to the owner on a ParaDev page.

## Development Philosophy

- Worry minimally about backwards compatibility since this is a web app for our internal team
- Remember to get IDE diagnostics if available to test for linter errors in your implementation
- You may run `pnpm dev` to reproduce bugs or verify changes. Prefer running it in the background and stopping the server when finished. Avoid `pnpm build` unless explicitly requested because it is slow.
