# CollabStudio

Real-time, local-first collaborative workspace for **documents**, **16:9 slide decks**, and **infinite whiteboards** — engineered to run completely on the **Cloudflare Free Tier ($0)**.

Built with React 19, Vite, Tailwind CSS v4, TipTap, Yjs CRDT + IndexedDB, Hono on Cloudflare Workers, D1 (SQLite), and SQLite-backed Durable Objects (`CollabRoom`).

---

## Features

- **Authentication, Teams & Granular RBAC**
  - Gmail/email registration with 6-digit OTP & link verification (Resend API when `RESEND_API_KEY` is configured, local dev preview fallback otherwise)
  - Optional **Google OAuth 2.0** ("Continue with Google" via `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`)
  - **Forgot & Reset Password** with 6-digit OTP verification and automatic session revocation
  - **Guest / No-Account Mode** backed by D1 with 1-click in-place upgrade to a full account preserving all files and folders
  - **Teams / Organizations** (`/api/orgs`): create teams, switch between Personal & Team workspaces, manage members (`owner`, `admin`, `member`), and share team folders/documents
  - **Active Sessions Management** (`/account`): inspect signed-in devices, revoke individual sessions, or sign out all other devices
  - Role-based access control (**Owner**, **Editor**, **Commenter**, **Viewer**) enforced across REST API, WebSocket upgrades, and live Yjs update frames
  - **Advanced Share Links** (`/share/:token`): link-view/link-edit modes, link regeneration, configurable expiration (`24h`, `7d`, `30d`, `never`), and optional password protection with unlock UI
- **Workspace, Productivity & Multi-Language**
  - Scoped views: All Files, My Files, Shared with me, Recent, Starred, and Trash; custom-colored folders
  - **Command Palette (`Cmd/Ctrl + K`)** and **Keyboard Shortcuts Cheat Sheet (`?`)**
  - **In-App Notifications** (Notification Bell + Inbox) triggered on document invites, role changes, team invites, comment replies, and `@username` mentions in chat/comments
  - **Custom Personal & Team Templates**: save any document/deck/board as a reusable template and start new files from it
  - **File Import** (Word, Markdown and text → Doc, PowerPoint → slides, images → Whiteboard; PDF and Excel are attached), **Make a copy** including attached files, and **EN / VI language toggle** persisted in `localStorage`
- **Collaborative Document Editor (`doc`)**
  - TipTap rich prose with headings, formatting, task lists, tables, alignment, highlight, and document outline
  - Image drag-and-drop, clipboard paste, and file upload via Cloudflare R2 (`/api/media/upload`, automatic inline fallback when R2 is unbound)
  - Live remote cursors & collaborator presence stack
  - Clean exports: **Word (`.docx`)**, Markdown (`.md`), HTML (`.html`), and Print/Save PDF
- **Collaborative Presentation Editor (`pptx`)**
  - Slide filmstrip with layout presets, reorder/duplicate/delete, and live per-slide collaborator presence badges
  - 16:9 editing stage with text boxes, shapes, bullet/numbered lists, images, remote cursors, and drag/resize controls
  - Slide Design & Element Inspector (Studio Themes, background swatches, typography, position/size, arrange)
  - Live-synced Speaker Notes drawer, fullscreen Present mode (`ArrowLeft`/`ArrowRight`/`Escape`), JSON backup/import, and native PowerPoint export (`.pptx`)
- **Collaborative Infinite Whiteboard (`whiteboard`)**
  - Infinite dot-grid canvas with pan/zoom, Fit to Content, Select/Hand/Pen/**Eraser (`E`)**/Rectangle/Ellipse/Diamond/Arrow/Line/Sticky Note/Text tools
  - HTML overlay inline text editing for Textbox, Sticky Notes, and Shape labels + drag-and-drop / paste image elements
  - Live collaborator cursors, element property popover (fill, stroke, opacity, z-order, duplicate, delete), and undo/redo
  - Crisp vector (`.svg`) and raster (`.png`) exports
- **System Administration Console (`/admin`)**
  - Role-gated admin panel (`system_role = 'admin'`, auto-bootstrapped for the first registered account or configured via `ADMIN_EMAILS`)
  - **System Overview & Health**: real-time KPIs for users, guests, active sessions, documents by type, public share links, teams, and Cloudflare edge integration status (D1, Durable Objects, R2, Google OAuth, Resend)
  - **Users Management**: search & filter (`All`, `Admins`, `Guests`, `Unverified`, `Suspended`), verify emails, promote/demote administrators, revoke active sessions, suspend/unsuspend accounts with immediate lockout, and delete accounts
  - **Documents & Teams Moderation**: audit all files and teams, filter active public share links, immediately disable public shares, or permanently remove documents and organizations
  - **Global Audit Logs**: searchable, category-filtered timeline of administrative, auth, document, permission, and team events
- **Offline-First CRDT Sync, Inline Comments, Chat & Version History**
  - Local `y-indexeddb` persistence keeps every edit intact when disconnected and merges automatically on reconnect via Yjs CRDT protocol
  - **Inline Comments Drawer** with quoted anchors, threaded replies, resolve/reopen, and real-time room broadcast
  - Persistent per-document Room Chat with live WebSocket broadcast, `@username` mentions, and unread count badge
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
python3 scripts/e2e-recovery.py   # offline, restore and deletion cases
python3 scripts/e2e-files.py      # attached files, import, copies
python3 scripts/e2e-large.py      # content above 1 MiB, slow connections

# Impeccable UI audit (source regex check + live browser check)
impeccable detect apps/web/src
impeccable detect --viewport 1280x800 http://127.0.0.1:5173/auth
impeccable detect --viewport 390x844 http://127.0.0.1:5173/auth
```

---

## Cloudflare Free Tier ($0) Deployment Guide

CollabStudio is designed so the entire stack runs within Cloudflare's free quotas on a **single Worker** (no custom domain required — works out of the box on `https://collabstudio-api.<your-subdomain>.workers.dev`):
- **Cloudflare Workers + Static Assets**: Serves the React SPA (`apps/web/dist`), REST API (`/api/*`), and WebSocket upgrades (`/ws/*`) on the same origin
- **Cloudflare D1**: Relational metadata (users, sessions, folders, documents, permissions, chat, snapshots, activity logs)
- **Durable Objects (SQLite-backed)**: `CollabRoom` real-time Yjs rooms (uses `new_sqlite_classes`, eligible on the Free plan)

### 1. Authenticate with Cloudflare
```bash
bun run cf:login
```

### 2. Create the Production D1 Database
```bash
bun run cf:d1:create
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
bun run db:migrate:remote
```

### 5. Build & Deploy Everything (Frontend + API + Durable Object)
```bash
bun run deploy
```
This builds `apps/web/dist` and deploys `collabstudio-api` with Workers Static Assets (`not_found_handling = "single-page-application"`, `run_worker_first = ["/api/*", "/ws/*"]`) and the `v1` SQLite Durable Object migration for `CollabRoom`.

All static assets, REST requests, HttpOnly auth cookies, and collaborative WebSockets share a single HTTPS origin with zero CORS configuration required. You can optionally attach a custom domain under **Workers & Pages → `collabstudio-api` → Settings → Domains & Routes**.

> **Optional production secrets & R2:** Configure `RESEND_API_KEY` + `MAIL_FROM` for real OTP emails, `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` for Google OAuth, `ADMIN_EMAILS` (comma-separated emails granted admin role on registration), and uncomment the `[[r2_buckets]]` (`MEDIA`) binding in `apps/api/wrangler.toml` for multi-megabyte image uploads (falls back to inline data URLs automatically when unset).

### 6. Promote an Existing User to System Admin (Optional)
The first registered user automatically receives `system_role = 'admin'` (or any email listed in `ADMIN_EMAILS`). To promote an existing user on remote D1:
```bash
bunx wrangler d1 execute collabstudio-db --remote \
  --command "UPDATE users SET system_role = 'admin' WHERE email = 'you@example.com';"
```

**Status:** v3 complete — includes System Admin Console (`/admin`), full collaboration suite, and production deployment on Cloudflare Workers + D1 + Durable Objects.
