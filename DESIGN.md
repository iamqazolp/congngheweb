# CollabStudio Design System

> Architectural, cool-studio visual language for real-time collaborative documents, slide decks, and whiteboards.

## 1. Principles
- **Canvas-first clarity**: The chrome steps back so documents, slides, and boards hold the visual weight.
- **Crisp hairline elevation**: Prefer `1px` structural borders and calm surface shifts over heavy shadows or nested cards.
- **Honest live presence**: Multi-user state uses solid, high-contrast color coding and clear labels — no pulsing decorative dots or glowing halos.
- **Tabular precision**: Timestamps, zoom percentages, slide counts, keyboard shortcuts, and coordinates use monospace tabular numerals.
- **Zero visual slop**: No warm cream/beige backgrounds, no purple/violet gradients, no gradient text, no dark glows, no side-tab accent stripes on rounded containers, no emoji icons (use `lucide-react` exclusively), and no stacked icon tiles above card headings.

## 2. Typography
All fonts are loaded from Google Fonts in `apps/web/index.html`.

| Role | Family | Fallback | Usage |
| --- | --- | --- | --- |
| Display | `Bricolage Grotesque` | `system-ui, sans-serif` | Page titles, hero headings, modal titles, empty-state titles |
| UI & Body | `IBM Plex Sans` | `system-ui, -apple-system, sans-serif` | Navigation, controls, paragraphs, form inputs, tables, chat |
| Mono | `JetBrains Mono` | `ui-monospace, SFMono-Regular, monospace` | Keyboard shortcuts, timestamps, zoom/slide indicators, coordinates, code |

### Forbidden Fonts
Never reference or install Inter, Roboto, Geist, Plus Jakarta Sans, Space Grotesk, or Fraunces.

### Type Ramp
Every step above body increases by more than `1.3x` for clear visual hierarchy. Functional UI text is strictly `>= 11px`; body copy is `>= 14px`.

| Token | Size | Line Height | Weight | Tracking | Role |
| --- | --- | --- | --- | --- | --- |
| `--text-display` | `40px` (`2.5rem`) | `1.1` | `700` | `-0.025em` | Auth/hero display headings |
| `--text-h1` | `28px` (`1.75rem`) | `1.2` | `700` | `-0.02em` | Primary page headings |
| `--text-h2` | `20px` (`1.25rem`) | `1.3` | `600` | `-0.015em` | Section titles, modal headings |
| `--text-h3` | `16px` (`1rem`) | `1.4` | `600` | `-0.01em` | Subsection headings, panel titles |
| `--text-body` | `14px` (`0.875rem`) | `1.55` | `400` | `0em` | Default UI text, descriptions, chat |
| `--text-body-lg` | `15px` (`0.9375rem`) | `1.65` | `400` | `0em` | Long-form document prose |
| `--text-ui-sm` | `13px` (`0.8125rem`) | `1.4` | `500` | `0em` | Buttons, inputs, list items, tabs |
| `--text-meta` | `12px` (`0.75rem`) | `1.4` | `500` | `0.01em` | Secondary metadata, badges, table headers |
| `--text-micro` | `11px` (`0.6875rem`) | `1.3` | `600` | `0.04em` | Compact uppercase labels, keyboard keycaps |

### Typography Rules
- Apply `text-wrap: balance` to display and section headings.
- Apply `text-wrap: pretty` to body paragraphs.
- Maintain heading rhythm: space above a heading must exceed space below it (`margin-top > margin-bottom`).
- Never use `text-align: justify` in narrow columns.

## 3. Color Palette
Cool neutral studio surfaces paired with cobalt primary controls and distinct semantic accents per document modality.

### Surfaces & Ink
| Token | Hex | Usage |
| --- | --- | --- |
| `--color-canvas` | `#F7F8FA` | App shell background, workspace floor |
| `--color-surface` | `#FFFFFF` | Elevated panels, sheets, popovers, inputs, document page |
| `--color-muted` | `#ECEFF4` | Subtle control hover, toolbar wells, sidebar active tint |
| `--color-border` | `#E2E8F0` | Primary hairline borders and dividers |
| `--color-border-strong` | `#CBD5E1` | Input hover/focus baseline, active panel divider |
| `--color-ink` | `#0F172A` | Primary headings, body text, strong icons |
| `--color-ink-secondary` | `#475569` | Secondary text, labels, metadata, inactive icons |
| `--color-ink-tertiary` | `#64748B` | Placeholders, disabled labels, subtle timestamps |

### Brand & Document Type Accents
| Token | Hex | Tint Surface | Usage |
| --- | --- | --- | --- |
| `--color-brand` | `#1D4ED8` | `#EFF6FF` | Primary actions, active focus rings, links |
| `--color-brand-hover` | `#1E40AF` | — | Primary button hover state |
| `--color-doc` | `#1D4ED8` | `#EFF6FF` | Documents (`doc`) badge, icon, accent |
| `--color-pptx` | `#C2410C` | `#FFF7ED` | Slide decks (`pptx`) badge, icon, accent |
| `--color-whiteboard` | `#0F766E` | `#F0FDFA` | Whiteboards (`whiteboard`) badge, icon, accent |

### Semantic Status
| Token | Hex | Tint Surface | Usage |
| --- | --- | --- | --- |
| `--color-success` | `#15803D` | `#F0FDF4` | Synced state, saved confirmations, online indicator |
| `--color-warning` | `#B45309` | `#FFFBEB` | Offline/reconnecting status, unsaved state, read-only hints |
| `--color-danger` | `#B91C1C` | `#FEF2F2` | Destructive actions, errors, trash/permanent delete |

### Collaborator Avatar & Cursor Palette
Deterministic, high-contrast user hues (no neon cyan/violet pairs):
`#1D4ED8` (Cobalt), `#0F766E` (Teal), `#C2410C` (Vermilion), `#15803D` (Forest), `#B45309` (Amber), `#BE123C` (Crimson), `#334155` (Slate), `#0369A1` (Cerulean).

## 4. Spacing Rhythm
Use deliberate contrast between tight internal groupings and generous section gaps on a `4px` base grid:
- **Micro (tight coupling)**: `4px`, `6px`, `8px` (icon-to-label, compact toolbar button gaps)
- **Component padding**: `12px`, `16px` (inputs, compact cards, dropdown items, sidebar rows)
- **Container & panel padding**: `20px`, `24px` (modals, side drawers, document cards)
- **Section separation**: `32px`, `40px`, `48px` (dashboard groups, auth layout padding, vertical rhythm)

## 5. Border Radius
Strict scale — avoid arbitrary intermediate radii:
| Token | Value | Usage |
| --- | --- | --- |
| `--radius-xs` | `4px` | Keycaps, micro-tags, tiny swatches |
| `--radius-sm` | `6px` | Buttons, inputs, compact menu items |
| `--radius-md` | `8px` | Dropdowns, toast notifications, thumbnails |
| `--radius-lg` | `12px` | Modals, slide cards, document tiles, elevated panels |
| `--radius-full` | `9999px` | Avatars, pill badges, icon circles |

## 6. Elevation & Shadows
Neutral shadows only (never colored glows):
- `--shadow-none`: Default for flat panels with `1px solid #E2E8F0` border.
- `--shadow-sm`: `0 1px 2px rgba(15, 23, 42, 0.05)` — subtle buttons, active tabs, sheet pages.
- `--shadow-md`: `0 4px 12px rgba(15, 23, 42, 0.08), 0 1px 2px rgba(15, 23, 42, 0.04)` — dropdown menus, floating toolbars, popovers.
- `--shadow-lg`: `0 16px 36px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06)` — modals, fullscreen overlays.

## 7. Motion
- Transition duration: `140ms`–`200ms` for interactive state changes; `240ms` for panel/modal entrance.
- Easing: `cubic-bezier(0.22, 1, 0.36, 1)` (exponential ease-out). No bounce or elastic easing.
- Respect `prefers-reduced-motion: reduce`.

## 8. Layout & Component Rules
- **App Shell**: Persistent hairline top header (`52px`–`56px`) and collapsible sidebar (`240px`) on desktop; responsive drawer/compact header on mobile (`390px`).
- **No nested cards**: Inside a bordered card or modal, separate subsections with whitespace and single-pixel horizontal dividers (`border-t border-border`), not additional bordered rounded boxes.
- **No side-tab accent borders**: Never put a thick `border-left` accent bar on a rounded card or toast; use full hairline borders, subtle tint fills, or leading icons/badges.
- **Iconography**: `lucide-react` at `1.75px` stroke width (`14px`–`18px` in UI controls, `20px`–`24px` in empty states).
- **Focus States**: Always provide visible focus rings (`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`).
- **Contrast**: Maintain WCAG AA (`>= 4.5:1`) for all readable text against its effective background surface.
