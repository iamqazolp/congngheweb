# CollabStudio — Real-Time Collaborative Suite (Docs, PPTX, Whiteboard)

## Product Goal
A production-grade, local-first & Cloudflare Free-Tier ($0) deployable real-time collaborative workspace supporting:
1. **Rich User & Access Management** (Auth, Profiles, Personal Workspace, Folders, Starred, Recent, Trash/Restore, Templates, Granular RBAC per Document, Share Links, Activity Logs)
2. **Collaborative Document Editor (`doc`)** — TipTap + Yjs CRDT
3. **Collaborative Presentation / Slide Deck Editor (`pptx`)** — Yjs CRDT + 16:9 interactive stage + Fullscreen Present Mode + genuine `.pptx` export (`pptxgenjs`)
4. **Collaborative Infinite Canvas Whiteboard (`whiteboard`)** — Yjs CRDT + pan/zoom + shapes/pen/sticky/text/arrows + undo/redo + PNG/SVG export
5. **Cross-cutting Collaboration Features** — Live multi-user cursors & presence (`Yjs Awareness`), Offline-first persistence (`y-indexeddb`) with lossless CRDT merge on reconnect, Persistent Real-Time Room Chat, and Version History (named snapshots + live restore to all clients).

## Architecture (Cloudflare $0 Free Tier Compatible)
Monorepo managed with **Bun workspaces** (`bun` 1.4+):
- `packages/shared`: Shared TypeScript types, Zod schemas, constants, and Yjs protocol helpers.
- `apps/api`: **Cloudflare Workers** + **Hono** + **D1 (SQLite)** + **Durable Objects (`CollabRoom`) with SQLite storage**.
  - CRITICAL for Cloudflare Free Tier: `wrangler.toml` MUST use `[[migrations]]` with `new_sqlite_classes = ["CollabRoom"]`, and `CollabRoom` MUST use `this.ctx.storage.sql` (NOT KV storage) + WebSocket Hibernation API (`this.ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`).
  - Local dev runs cleanly via `wrangler dev --port 8787` using local Miniflare D1 + local SQLite Durable Objects.
- `apps/web`: **React 19 + TypeScript + Vite + Tailwind CSS v4** (builds to static SPA for **Cloudflare Pages**).
  - Dev server on `http://localhost:5173` with Vite proxy for `/api` and `/ws` -> `http://localhost:8787`.

## Toolchain Rules
- Use `bun` and `bunx` (NOTE: `npm` is NOT on PATH on this machine; `bun`, `bunx`, `node`, `npx` ARE on PATH).
- Run `wrangler` via `bunx wrangler` (installed in devDependencies).

## Database Schema (Cloudflare D1 — `apps/api/migrations/0001_init.sql`)
1. `users`: `id`, `email` (UNIQUE), `username` (UNIQUE), `display_name`, `password_hash`, `password_salt`, `avatar_color`, `bio`, `created_at`, `updated_at`
2. `sessions`: `id`, `user_id`, `token_hash` (UNIQUE), `expires_at`, `created_at`
3. `folders`: `id`, `owner_id`, `name`, `color`, `parent_id`, `created_at`, `updated_at`
4. `documents`: `id`, `title`, `type` (`'doc' | 'pptx' | 'whiteboard'`), `owner_id`, `folder_id`, `is_starred` (0/1), `share_mode` (`'off' | 'viewer' | 'editor'`), `share_token` (UNIQUE nullable), `deleted_at` (nullable), `created_at`, `updated_at`, `last_opened_at`
5. `document_permissions`: `id`, `document_id`, `user_id`, `role` (`'owner' | 'editor' | 'commenter' | 'viewer'`), `invited_by`, `created_at`, `updated_at`, UNIQUE(`document_id`, `user_id`)
6. `document_snapshots`: `id`, `document_id`, `label`, `created_by`, `yjs_state` (BLOB/base64), `preview_summary`, `created_at`
7. `chat_messages`: `id`, `document_id`, `user_id`, `content`, `created_at`
8. `activity_logs`: `id`, `user_id`, `document_id`, `action`, `metadata_json`, `created_at`

## REST & WebSocket API Contract
### Auth & Users
- `POST /api/auth/register` `{ email, username, displayName, password }`
- `POST /api/auth/login` `{ emailOrUsername, password }`
- `POST /api/auth/logout`
- `GET /api/auth/me` -> returns `{ user, stats }`
- `PATCH /api/auth/profile` `{ displayName?, bio?, avatarColor?, currentPassword?, newPassword? }`
- `GET /api/users/search?q=...` -> search users to invite (returns id, username, email, displayName, avatarColor)
- `GET /api/users/me/activity` -> recent user activity logs

### Folders
- `GET /api/folders`
- `POST /api/folders` `{ name, color? }`
- `PATCH /api/folders/:id` `{ name?, color? }`
- `DELETE /api/folders/:id` (moves contained docs to root, does not delete docs)

### Documents
- `GET /api/documents?scope=all|owned|shared|recent|starred|trash&type=doc|pptx|whiteboard&folderId=...&q=...`
- `POST /api/documents` `{ title, type, folderId?, template? }` -> creates document + owner permission + optional starter content
- `GET /api/documents/:id` -> returns `{ document, role, owner, collaborators }` (also supports `?shareToken=...`)
- `PATCH /api/documents/:id` `{ title?, folderId?, isStarred? }`
- `POST /api/documents/:id/duplicate`
- `DELETE /api/documents/:id` (soft delete -> trash; `?permanent=true` permanently deletes if owner)
- `POST /api/documents/:id/restore` (restore from trash)

### Sharing & RBAC Permissions
- `GET /api/documents/:id/permissions`
- `POST /api/documents/:id/permissions` `{ emailOrUsername, role }` (owner/editor can invite; only owner can grant/revoke/transfer)
- `PATCH /api/documents/:id/permissions/:userId` `{ role }`
- `DELETE /api/documents/:id/permissions/:userId`
- `POST /api/documents/:id/transfer-ownership` `{ targetUserId }`
- `PATCH /api/documents/:id/share-link` `{ shareMode: 'off'|'viewer'|'editor', regenerate?: boolean }`
- `GET /api/share/:token` -> resolves share token to document metadata & effective role

### Snapshots (Version History) & Chat
- `GET /api/documents/:id/snapshots`
- `POST /api/documents/:id/snapshots` `{ label? }` -> reads current live Yjs state from `CollabRoom` DO and saves snapshot to D1
- `POST /api/documents/:id/snapshots/:snapId/restore` -> pushes snapshot state into `CollabRoom` DO, replacing/merging and broadcasting live update to all connected clients (editor/owner only)
- `GET /api/documents/:id/chat`
- `POST /api/documents/:id/chat` `{ content }` -> saves in D1 AND broadcasts live via `CollabRoom` DO (`commenter`, `editor`, `owner` allowed; `viewer` read-only)

### Realtime WebSocket (`CollabRoom` Durable Object)
- `GET /ws/rooms/:documentId?token=<sessionToken>&shareToken=<optional>`
- Worker authenticates user & computes effective RBAC role (`owner | editor | commenter | viewer`), rejects unauthorized (401/403), then forwards upgrade request to `CollabRoom` DO with headers `X-User-Id`, `X-User-Name`, `X-User-Color`, `X-User-Role`.
- `CollabRoom` speaks binary Yjs sync + awareness protocol AND a custom message channel (or JSON/tagged binary frame) for:
  - Yjs Sync (messageType `0`): Step1/Step2/Update. **Server enforces RBAC**: if `role === 'viewer' || role === 'commenter'`, incoming Yjs document mutation updates are ignored (read-only), while SyncStep1 reads and Awareness still work!
  - Yjs Awareness (messageType `1`): live cursors, user name/color, active slide index (for PPTX), active selection (for Whiteboard).
  - Room Event (messageType `2`, UTF-8 JSON): `chat_message`, `snapshot_restored`, `role_changed`, `document_renamed`.
- Persistence inside `CollabRoom`: SQLite table `updates(seq INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB, created_at INTEGER)` compacted periodically into a single state row so reopening a room after hibernation or restart restores exact document state immediately.
- Internal DO endpoints called by Worker:
  - `GET /internal/state` -> returns current `Y.encodeStateAsUpdate(doc)` binary
  - `POST /internal/restore` -> restores snapshot binary & broadcasts state replacement/reload event to all active sockets
  - `POST /internal/broadcast` -> broadcasts JSON room event (chat message, rename, etc.)

## Design System (Impeccable Compliance)
- **MUST pass `/Users/iamqazolp/.impeccable/bin/0.1.49/impeccable detect`** with **0 primary findings** on both source files (`apps/web/src`) and live URLs (`1280x800` desktop & `390x844` mobile).
- Create `/Users/iamqazolp/Documents/Projects/cnweb/DESIGN.md` defining:
  - **Typography**: `IBM Plex Sans` (UI & body), `Bricolage Grotesque` (editorial display headings), `JetBrains Mono` (code, shortcuts, timestamps, coordinates). **NEVER** use Inter, Roboto, Geist, Plus Jakarta Sans, Space Grotesk, or Fraunces!
  - **Palette**: Crisp cool studio surface (`#F7F8FA` canvas, `#FFFFFF` elevated panels, `#ECEFF4` subtle tint, `#E2E8F0` hairline borders), deep ink `#0F172A`, secondary ink `#475569`, primary brand cobalt `#1D4ED8`, semantic document type accents: Doc Blue `#1D4ED8`, PPTX Vermilion `#C2410C`, Whiteboard Teal `#0F766E`. **NO** cream/beige backgrounds, **NO** purple/violet gradients, **NO** glowing shadows, **NO** gradient text, **NO** pulsing decorative dots, **NO** nested cards, **NO** icon-tile-above-heading cards, **NO** side-tab accent borders on rounded boxes, **NO** emoji icons (use `lucide-react` exclusively), **NO** UI text below `11px` (body >= `14px`).
  - **Clear type scale**: Strong >1.3x heading-to-body ratio, balanced headings (`text-wrap: balance`), proper heading rhythm (`margin-top > margin-bottom`).
