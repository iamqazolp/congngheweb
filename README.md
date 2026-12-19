# CollabStudio

Real-time, local-first collaborative workspace for **documents**, **16:9 slide decks**, and **infinite whiteboards** — engineered to run completely on the **Cloudflare Free Tier ($0)**.

Built with React 19, Vite, Tailwind CSS v4, TipTap, Yjs CRDT + IndexedDB, Hono on Cloudflare Workers, D1 (SQLite), and SQLite-backed Durable Objects (`CollabRoom`).

---

## Features

- **User Management & Granular RBAC**
  - Email/username registration & sign-in, session persistence (Bearer token + HttpOnly cookie), PBKDF2 password hashing
  - Profile management (display name, bio, avatar color), password change, workspace stats, and activity log (`/account`)
  - Role-based access control: **Owner**, **Editor**, **Commenter**, and **Viewer** enforced on REST API routes, WebSocket upgrades, and live Yjs update frames
  - Live user search invitations, live `role_changed` enforcement without page reload, and regenerable public share links (`/share/:token`) for link-view or link-edit access
- **Workspace & Folder Organization**
  - Scoped views: All Files, My Files, Shared with me, Recent, Starred, and Trash
  - Folders with custom colors (deleting a folder preserves documents and moves them to root)
  - Search, file-type filter chips (`Doc`, `PPTX`, `Whiteboard`), list/grid toggle, rename, duplicate, move, soft delete & restore
- **Collaborative Document Editor (`doc`)**
  - TipTap rich prose with headings, formatting, task lists, tables, alignment, highlight, and document outline
  - Live remote cursors & collaborator presence stack
  - Clean exports: Markdown (`.md`), HTML (`.html`), and Print/Save PDF
- **Collaborative Presentation Editor (`pptx`)**
  - Slide filmstrip with layout presets, reorder/duplicate/delete, and live per-slide collaborator presence badges
  - 16:9 editing stage with text boxes, shapes, bullet/numbered lists, images, remote cursors, and drag/resize controls
  - Slide Design & Element Inspector (Studio Themes, background swatches, typography, position/size, arrange)
  - Live-synced Speaker Notes drawer, fullscreen Present mode (`ArrowLeft`/`ArrowRight`/`Escape`), JSON backup/import, and native PowerPoint export (`.pptx`)
- **Collaborative Infinite Whiteboard (`whiteboard`)**
  - Infinite dot-grid canvas with pan/zoom, Fit to Content, Select/Hand/Pen/Rectangle/Ellipse/Diamond/Arrow/Line/Sticky Note/Text tools
  - Live collaborator cursors, element property popover (fill, stroke, opacity, z-order, duplicate, delete), and undo/redo
  - Crisp vector (`.svg`) and raster (`.png`) exports
- **Offline-First CRDT Sync**
  - Local `y-indexeddb` persistence keeps every edit intact when disconnected and merges automatically on reconnect via Yjs CRDT protocol
- **Room Chat & Version History**
  - Persistent per-document Room Chat with live WebSocket broadcast, read-only enforcement for viewers, and unread count badge
  - Named Version History snapshots with live restore that reverts all connected clients and persists cleanly to both Durable Object SQLite and client IndexedDB

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser (Cloudflare Pages)"]
    UI["React 19 + Vite SPA\n(Doc / PPTX / Whiteboard)"]
    YDoc["Yjs Y.Doc\n+ y-indexeddb (offline)"]
    UI <--> YDoc
  end

  subgraph Edge["Cloudflare Edge ($0 Free Tier)"]
    API["Hono API Worker\n(collabstudio-api)"]
    D1[("Cloudflare D1\nSQLite Metadata")]
    DO["Durable Object: CollabRoom\n(SQLite-backed WebSocket Hub)"]
    API <--> D1
    API -- "REST /api/* & WS upgrade /ws/rooms/:id" --> DO
  end

  UI -- "HTTPS /api/*" --> API
  YDoc <-- "WSS /ws/rooms/:id\n(Yjs sync + awareness + room events)" --> DO
```

| Package | Path | Responsibility |
| --- | --- | --- |
| `@collabstudio/shared` | `packages/shared` | Shared TypeScript types, Zod schemas, RBAC helpers, wire-frame codecs |
| `@collabstudio/api` | `apps/api` | Hono REST API, auth middleware, D1 migrations, `CollabRoom` SQLite Durable Object |
| `@collabstudio/web` | `apps/web` | React 19 SPA, Yjs/IndexedDB sync engine, Doc/PPTX/Whiteboard editors, UI kit |

---

## Local Development

### Prerequisites
- [Bun](https://bun.sh/) (v1.2+)
- Python 3 + Playwright Chromium (only required for running `scripts/e2e-verify.py`)

### Setup & Run

```bash
# 1. Install workspace dependencies
bun install

# 2. Apply local D1 database migrations
bun run db:migrate:local

# 3. Start both API Worker (127.0.0.1:8787) and Vite dev server (localhost:5173)
bun run dev
```

Or run each server separately in two terminals:

```bash
bun run dev:api   # wrangler dev --port 8787 --ip 127.0.0.1
bun run dev:web   # vite --port 5173
```

Vite automatically proxies `/api/*` and `/ws/*` to `http://127.0.0.1:8787` (configured in `apps/web/vite.config.ts`), so authentication cookies and WebSockets work on a single local origin (`http://localhost:5173`).

---

## Verification

Run the full quality and regression suite locally:

```bash
# Typecheck all workspaces
bun run typecheck

# Unit & API tests (Vitest)
bun run test

# Production build check (web bundle + wrangler dry-run)
bun run build

# End-to-end multi-user Playwright suite (requires dev servers running on 8787 & 5173)
python3 scripts/e2e-verify.py

# Impeccable UI audit (source regex check + live browser check)
impeccable detect apps/web/src
impeccable detect --viewport 1280x800 http://127.0.0.1:5173/auth
impeccable detect --viewport 390x844 http://127.0.0.1:5173/auth
```

---

## Cloudflare Free Tier ($0) Deployment Guide

CollabStudio is designed so the entire stack runs within Cloudflare's free quotas:
- **Cloudflare Workers**: REST API & WebSocket entry point (`collabstudio-api`)
- **Cloudflare D1**: Relational metadata (users, sessions, folders, documents, permissions, chat, snapshots, activity logs)
- **Durable Objects (SQLite-backed)**: `CollabRoom` real-time Yjs rooms (uses `new_sqlite_classes`, eligible on the Free plan)
- **Cloudflare Pages**: Static React SPA (`apps/web/dist`)

### 1. Authenticate with Cloudflare
```bash
bunx wrangler login
```

### 2. Create the Production D1 Database
```bash
bunx wrangler d1 create collabstudio-db
```
Copy the printed `database_id` UUID from the command output.

### 3. Update `apps/api/wrangler.toml`
Replace `database_id = "local-dev-db"` with your real D1 UUID:
```toml
[[d1_databases]]
binding = "DB"
database_name = "collabstudio-db"
database_id = "<YOUR_D1_DATABASE_ID>"
migrations_dir = "migrations"
```

### 4. Apply Remote D1 Migrations
```bash
cd apps/api
bunx wrangler d1 migrations apply collabstudio-db --remote
```

### 5. Deploy the API & Durable Object Worker
```bash
cd apps/api
bunx wrangler deploy
```
This publishes `collabstudio-api` along with the `v1` SQLite Durable Object migration for `CollabRoom`.

### 6. Build & Deploy the Frontend to Cloudflare Pages
```bash
cd apps/web
bun run build
bunx wrangler pages deploy dist --project-name collabstudio
```

### 7. Route `/api/*` and `/ws/*` to the Worker (Same Origin)
Because the web app uses relative URLs (`/api/...` and `/ws/rooms/...`), connect your custom domain (recommended on Cloudflare) or add Worker Routes in the Cloudflare Dashboard:
1. Attach your domain (e.g. `app.yourdomain.com`) to the `collabstudio` Pages project.
2. Under **Workers & Pages → `collabstudio-api` → Settings → Domains & Routes**, add routes:
   - `app.yourdomain.com/api/*` → `collabstudio-api`
   - `app.yourdomain.com/ws/*` → `collabstudio-api`

All REST requests, HttpOnly auth cookies, and collaborative WebSockets now share a single HTTPS origin with zero CORS configuration required.

> **Free-tier tip:** To avoid storing large binaries in D1, uploaded images on slides/documents are kept inline in Yjs state with validation; consider Cloudflare R2 if you later want multi-megabyte media libraries.
