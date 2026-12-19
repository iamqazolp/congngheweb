import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Copy,
  Italic,
  List,
  ListOrdered,
  Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  BACKGROUND_SWATCHES,
  FILL_COLOR_SWATCHES,
  FONT_SIZE_PRESETS,
  LAYOUT_OPTIONS,
  STROKE_COLOR_SWATCHES,
  STUDIO_THEME_PRESETS,
  TEXT_COLOR_SWATCHES,
  type PptxSlideData,
  type PptxSlideElement,
  type SlideLayout,
  type StudioThemePreset,
} from './types';

function SwatchGrid({
  colors,
  value,
  onSelect,
  disabled,
  label,
}: {
  colors: readonly string[];
  value?: string;
  onSelect: (color: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {colors.map((color) => {
        const isTransparent = color === 'transparent';
        const isActive = (value ?? '').toLowerCase() === color.toLowerCase();
        return (
          <button
            key={color}
            type="button"
            disabled={disabled}
            title={isTransparent ? 'Transparent' : color}
            aria-label={`${label}: ${color}`}
            aria-pressed={isActive}
            onClick={() => onSelect(color)}
            className={cn(
              'relative h-6 w-6 cursor-pointer rounded-[4px] border transition-transform hover:scale-105 disabled:cursor-not-allowed disabled:opacity-45',
              isActive ? 'border-brand ring-2 ring-brand/40' : 'border-border-strong',
            )}
            style={
              isTransparent
                ? {
                    backgroundColor: '#FFFFFF',
                    backgroundImage:
                      'linear-gradient(135deg, transparent 44%, #B91C1C 45%, #B91C1C 55%, transparent 56%)',
                  }
                : { backgroundColor: color }
            }
          />
        );
      })}
    </div>
  );
}

export interface InspectorPanelProps {
  slide: PptxSlideData;
  selectedElement: PptxSlideElement | null;
  activeThemeId: string;
  editable: boolean;
  onUpdateElement: (id: string, patch: Partial<PptxSlideElement>) => void;
  onArrangeElement: (id: string, dir: 'front' | 'back') => void;
  onDuplicateElement: (id: string) => void;
  onDeleteElement: (id: string) => void;
  onUpdateSlideBackground: (color: string) => void;
  onApplyTheme: (theme: StudioThemePreset, applyAll: boolean) => void;
  onSwitchLayout: (layout: SlideLayout) => void;
}

export function InspectorPanel({
  slide,
  selectedElement,
  activeThemeId,
  editable,
  onUpdateElement,
  onArrangeElement,
  onDuplicateElement,
  onDeleteElement,
  onUpdateSlideBackground,
  onApplyTheme,
  onSwitchLayout,
}: InspectorPanelProps) {
  if (!selectedElement) {
    return (
      <aside
        aria-label="Slide inspector"
        className="flex h-full w-[264px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface"
      >
        <div className="border-b border-border px-4 py-2.5">
          <h3 className="font-sans text-[12px] font-semibold tracking-tight text-ink">
            Slide Design
          </h3>
        </div>

        {/* Background */}
        <section className="px-4 py-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
              Background
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-[11px] text-ink-secondary tabular-nums">
              <span>{slide.background ?? '#FFFFFF'}</span>
              <input
                type="color"
                disabled={!editable}
                value={slide.background && slide.background !== 'transparent' ? slide.background : '#FFFFFF'}
                onChange={(e) => onUpdateSlideBackground(e.target.value.toUpperCase())}
                aria-label="Custom background color"
                className="h-5 w-5 cursor-pointer rounded-[4px] border border-border bg-transparent p-0 disabled:cursor-not-allowed"
              />
            </label>
          </div>
          <SwatchGrid
            label="Slide background"
            colors={BACKGROUND_SWATCHES}
            value={slide.background ?? '#FFFFFF'}
            disabled={!editable}
            onSelect={onUpdateSlideBackground}
          />
        </section>

        {/* Studio Themes */}
        <section className="border-t border-border px-4 py-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
              Studio Themes
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            {STUDIO_THEME_PRESETS.map((theme) => {
              const isSelected = activeThemeId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  disabled={!editable}
                  onClick={() => onApplyTheme(theme, false)}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                    isSelected ? 'bg-muted text-ink' : 'hover:bg-muted/60',
                  )}
                >
                  <span
                    className="flex h-7 w-10 shrink-0 items-center justify-end overflow-hidden rounded-[4px] border border-border-strong p-1"
                    style={{ backgroundColor: theme.background }}
                  >
                    <span
                      className="h-full w-2 rounded-[2px]"
                      style={{ backgroundColor: theme.accent }}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-ink">
                      {theme.name}
                    </span>
                    <span className="block truncate text-[11px] text-ink-secondary">
                      {theme.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {editable && (
            <button
              type="button"
              onClick={() => {
                const current =
                  STUDIO_THEME_PRESETS.find((t) => t.id === activeThemeId) ??
                  STUDIO_THEME_PRESETS[0];
                onApplyTheme(current, true);
              }}
              className="mt-3 flex h-8 w-full cursor-pointer items-center justify-center rounded-sm border border-border bg-surface text-[12px] font-medium text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Apply theme to all slides
            </button>
          )}
        </section>

        {/* Layout switcher */}
        <section className="border-t border-border px-4 py-4">
          <div className="mb-2.5 text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
            Quick Layout
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={!editable}
                onClick={() => onSwitchLayout(opt.id)}
                className={cn(
                  'cursor-pointer rounded-sm border px-2 py-2 text-left text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                  slide.layout === opt.id
                    ? 'border-pptx bg-pptx-soft text-pptx'
                    : 'border-border bg-surface text-ink-secondary hover:bg-muted hover:text-ink',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>
      </aside>
    );
  }

  const el = selectedElement;
  const hasTypography = el.type === 'text' || el.type === 'list' || (el.type === 'shape' && el.shape !== 'line' && el.shape !== 'accent-bar');
  const isBold =
    (el.type === 'text' || el.type === 'list' || el.type === 'shape') &&
    (el.fontWeight === 'bold' || el.fontWeight === 'semibold');
  const isItalic =
    (el.type === 'text' || el.type === 'list' || el.type === 'shape') &&
    el.fontStyle === 'italic';

  return (
    <aside
      aria-label="Element inspector"
      className="flex h-full w-[264px] shrink-0 flex-col overflow-y-auto border-l border-border bg-surface"
    >
      {/* Header + Arrange quick bar */}
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h3 className="font-sans text-[12px] font-semibold tracking-tight text-ink capitalize">
          {el.type === 'shape' ? el.shape.replace('-', ' ') : el.type}
        </h3>
        {editable && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="Bring forward"
              aria-label="Bring forward"
              onClick={() => onArrangeElement(el.id, 'front')}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
            >
              <ArrowUpToLine className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Send backward"
              aria-label="Send backward"
              onClick={() => onArrangeElement(el.id, 'back')}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Duplicate element"
              aria-label="Duplicate element"
              onClick={() => onDuplicateElement(el.id)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-muted hover:text-ink"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="Delete element"
              aria-label="Delete element"
              onClick={() => onDeleteElement(el.id)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-ink-secondary hover:bg-danger-soft hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Typography */}
      {hasTypography && (
        <section className="px-4 py-4">
          <div className="mb-2.5 text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
            Typography
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Font size"
              disabled={!editable}
              value={el.fontSize ?? 16}
              onChange={(e) => onUpdateElement(el.id, { fontSize: Number(e.target.value) })}
              className="h-8 w-20 cursor-pointer rounded-sm border border-border bg-surface px-2 font-mono text-[12px] text-ink tabular-nums disabled:cursor-not-allowed"
            >
              {FONT_SIZE_PRESETS.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}px
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!editable}
              aria-label="Toggle bold"
              aria-pressed={isBold}
              onClick={() =>
                onUpdateElement(el.id, { fontWeight: isBold ? 'normal' : 'bold' })
              }
              className={cn(
                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm border transition-colors disabled:cursor-not-allowed',
                isBold
                  ? 'border-brand bg-brand-soft text-brand'
                  : 'border-border bg-surface text-ink-secondary hover:bg-muted',
              )}
            >
              <Bold className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!editable}
              aria-label="Toggle italic"
              aria-pressed={isItalic}
              onClick={() =>
                onUpdateElement(el.id, { fontStyle: isItalic ? 'normal' : 'italic' })
              }
              className={cn(
                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm border transition-colors disabled:cursor-not-allowed',
                isItalic
                  ? 'border-brand bg-brand-soft text-brand'
                  : 'border-border bg-surface text-ink-secondary hover:bg-muted',
              )}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            {(['left', 'center', 'right'] as const).map((align) => {
              const Icon =
                align === 'left' ? AlignLeft : align === 'center' ? AlignCenter : AlignRight;
              const active = (el.align ?? (el.type === 'shape' ? 'center' : 'left')) === align;
              return (
                <button
                  key={align}
                  type="button"
                  disabled={!editable}
                  aria-label={`Align ${align}`}
                  aria-pressed={active}
                  onClick={() => onUpdateElement(el.id, { align })}
                  className={cn(
                    'flex h-8 flex-1 cursor-pointer items-center justify-center rounded-sm border transition-colors disabled:cursor-not-allowed',
                    active
                      ? 'border-brand bg-brand-soft text-brand'
                      : 'border-border bg-surface text-ink-secondary hover:bg-muted',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>

          {el.type === 'text' && (
            <div className="mt-2.5">
              <label className="mb-1 block text-[11px] font-medium text-ink-secondary">
                Typeface
              </label>
              <select
                aria-label="Font family"
                disabled={!editable}
                value={el.fontFamily ?? 'body'}
                onChange={(e) =>
                  onUpdateElement(el.id, {
                    fontFamily: e.target.value as 'display' | 'body' | 'mono',
                  })
                }
                className="h-8 w-full cursor-pointer rounded-sm border border-border bg-surface px-2 text-[12px] text-ink disabled:cursor-not-allowed"
              >
                <option value="display">Bricolage Grotesque (Display)</option>
                <option value="body">IBM Plex Sans (Body)</option>
                <option value="mono">JetBrains Mono (Code)</option>
              </select>
            </div>
          )}

          {el.type === 'list' && (
            <div className="mt-2.5 flex gap-1.5">
              <button
                type="button"
                disabled={!editable}
                onClick={() => onUpdateElement(el.id, { ordered: false })}
                className={cn(
                  'inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm border text-[12px] font-medium',
                  !el.ordered
                    ? 'border-brand bg-brand-soft text-brand'
                    : 'border-border bg-surface text-ink-secondary hover:bg-muted',
                )}
              >
                <List className="h-3.5 w-3.5" /> Bullets
              </button>
              <button
                type="button"
                disabled={!editable}
                onClick={() => onUpdateElement(el.id, { ordered: true })}
                className={cn(
                  'inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm border text-[12px] font-medium',
                  el.ordered
                    ? 'border-brand bg-brand-soft text-brand'
                    : 'border-border bg-surface text-ink-secondary hover:bg-muted',
                )}
              >
                <ListOrdered className="h-3.5 w-3.5" /> Numbered
              </button>
            </div>
          )}

          <div className="mt-3">
            <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">Text color</div>
            <SwatchGrid
              label="Text color"
              colors={TEXT_COLOR_SWATCHES}
              value={el.color ?? '#0F172A'}
              disabled={!editable}
              onSelect={(color) => onUpdateElement(el.id, { color })}
            />
          </div>
        </section>
      )}

      {/* Appearance */}
      <section className="border-t border-border px-4 py-4">
        <div className="mb-2.5 text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
          Appearance
        </div>

        {(el.type === 'shape' || el.type === 'text') && (
          <div className="mb-3">
            <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">
              {el.type === 'text' ? 'Highlight fill' : 'Fill color'}
            </div>
            <SwatchGrid
              label="Fill color"
              colors={FILL_COLOR_SWATCHES}
              value={el.type === 'text' ? (el.backgroundColor ?? 'transparent') : el.fill}
              disabled={!editable}
              onSelect={(color) =>
                onUpdateElement(
                  el.id,
                  el.type === 'text' ? { backgroundColor: color } : { fill: color },
                )
              }
            />
          </div>
        )}

        {el.type === 'shape' && (
          <>
            <div className="mb-3">
              <div className="mb-1.5 text-[11px] font-medium text-ink-secondary">Stroke color</div>
              <SwatchGrid
                label="Stroke color"
                colors={STROKE_COLOR_SWATCHES}
                value={el.stroke}
                disabled={!editable}
                onSelect={(stroke) =>
                  onUpdateElement(el.id, {
                    stroke,
                    strokeWidth: stroke === 'transparent' ? 0 : Math.max(1, el.strokeWidth || 1),
                  })
                }
              />
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-ink-secondary">
                  Stroke width
                </span>
                <input
                  type="number"
                  min={0}
                  max={16}
                  disabled={!editable}
                  value={el.strokeWidth ?? 0}
                  onChange={(e) =>
                    onUpdateElement(el.id, { strokeWidth: Math.max(0, Math.min(16, Number(e.target.value))) })
                  }
                  className="h-8 w-full rounded-sm border border-border bg-surface px-2 font-mono text-[12px] text-ink tabular-nums"
                />
              </label>

              {(el.shape === 'rect' || el.shape === 'rounded-rect') && (
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-ink-secondary">
                    Radius
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={64}
                    disabled={!editable}
                    value={el.borderRadius ?? 0}
                    onChange={(e) =>
                      onUpdateElement(el.id, {
                        borderRadius: Math.max(0, Math.min(64, Number(e.target.value))),
                      })
                    }
                    className="h-8 w-full rounded-sm border border-border bg-surface px-2 font-mono text-[12px] text-ink tabular-nums"
                  />
                </label>
              )}
            </div>
          </>
        )}

        {el.type === 'image' && (
          <div className="mb-3 flex flex-col gap-2">
            <div className="flex gap-1.5">
              {(['cover', 'contain'] as const).map((fit) => (
                <button
                  key={fit}
                  type="button"
                  disabled={!editable}
                  onClick={() => onUpdateElement(el.id, { fit })}
                  className={cn(
                    'h-8 flex-1 cursor-pointer rounded-sm border text-[12px] font-medium capitalize',
                    el.fit === fit
                      ? 'border-brand bg-brand-soft text-brand'
                      : 'border-border bg-surface text-ink-secondary hover:bg-muted',
                  )}
                >
                  {fit}
                </button>
              ))}
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium text-ink-secondary">Alt text</span>
              <input
                type="text"
                disabled={!editable}
                value={el.alt}
                onChange={(e) => onUpdateElement(el.id, { alt: e.target.value })}
                className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[12px] text-ink"
              />
            </label>
          </div>
        )}

        {/* Opacity */}
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-medium text-ink-secondary">Opacity</span>
            <span className="font-mono text-ink-tertiary tabular-nums">
              {Math.round((el.opacity ?? 1) * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            step={5}
            disabled={!editable}
            aria-label="Opacity"
            value={Math.round((el.opacity ?? 1) * 100)}
            onChange={(e) => onUpdateElement(el.id, { opacity: Number(e.target.value) / 100 })}
            className="w-full accent-brand disabled:cursor-not-allowed"
          />
        </div>
      </section>

      {/* Position & Size */}
      <section className="border-t border-border px-4 py-4">
        <div className="mb-2.5 text-[11px] font-semibold tracking-wide text-ink-tertiary uppercase">
          Position & Size
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { key: 'x', label: 'X' },
              { key: 'y', label: 'Y' },
              { key: 'width', label: 'W' },
              { key: 'height', label: 'H' },
            ] as const
          ).map(({ key, label }) => (
            <label key={key} className="flex items-center gap-1.5 rounded-sm border border-border bg-surface px-2 py-1">
              <span className="w-3.5 font-mono text-[11px] font-medium text-ink-tertiary">
                {label}
              </span>
              <input
                type="number"
                disabled={!editable}
                aria-label={`Element ${label}`}
                value={Math.round(el[key])}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isNaN(val)) return;
                  if (key === 'width' || key === 'height') {
                    onUpdateElement(el.id, { [key]: Math.max(12, Math.round(val)) });
                  } else {
                    onUpdateElement(el.id, { [key]: Math.round(val) });
                  }
                }}
                className="w-full bg-transparent font-mono text-[12px] text-ink outline-none tabular-nums disabled:cursor-not-allowed"
              />
            </label>
          ))}
        </div>
      </section>
    </aside>
  );
}
