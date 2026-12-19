import { memo, type CSSProperties, type PointerEvent, type MouseEvent } from 'react';
import { ImageOff } from 'lucide-react';
import {
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  getSlideFontFamily,
  type PptxImageElement,
  type PptxListElement,
  type PptxShapeElement,
  type PptxSlideData,
  type PptxSlideElement,
  type PptxTextElement,
} from './types';

function fontWeightToCss(weight?: string): number {
  switch (weight) {
    case 'bold':
      return 700;
    case 'semibold':
      return 600;
    case 'medium':
      return 500;
    default:
      return 400;
  }
}

function justifyForVAlign(valign?: 'top' | 'middle' | 'bottom'): CSSProperties['justifyContent'] {
  if (valign === 'middle') return 'center';
  if (valign === 'bottom') return 'flex-end';
  return 'flex-start';
}

function renderShapeSvg(el: PptxShapeElement) {
  const fill = el.fill || 'transparent';
  const stroke = el.strokeWidth > 0 && el.stroke ? el.stroke : 'none';
  const sw = Math.max(0, el.strokeWidth || 0);
  const w = Math.max(1, el.width);
  const h = Math.max(1, el.height);

  if (el.shape === 'line') {
    const isVertical = h > w;
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="block overflow-visible"
      >
        <line
          x1={isVertical ? w / 2 : 0}
          y1={isVertical ? 0 : h / 2}
          x2={isVertical ? w / 2 : w}
          y2={isVertical ? h : h / 2}
          stroke={stroke === 'none' ? '#0F172A' : stroke}
          strokeWidth={Math.max(1, sw || 2)}
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (el.shape === 'triangle') {
    const pad = sw / 2;
    const pts = `${w / 2},${pad} ${w - pad},${h - pad} ${pad},${h - pad}`;
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="block overflow-visible"
      >
        <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
      </svg>
    );
  }

  if (el.shape === 'arrow') {
    const pad = sw / 2;
    const shaftTop = h * 0.27;
    const shaftBottom = h * 0.73;
    const headStart = Math.max(w * 0.55, w - h * 0.72);
    const pts = [
      `${pad},${shaftTop}`,
      `${headStart},${shaftTop}`,
      `${headStart},${pad}`,
      `${w - pad},${h / 2}`,
      `${headStart},${h - pad}`,
      `${headStart},${shaftBottom}`,
      `${pad},${shaftBottom}`,
    ].join(' ');
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        className="block overflow-visible"
      >
        <polygon points={pts} fill={fill} stroke={stroke} strokeWidth={sw} strokeLinejoin="round" />
      </svg>
    );
  }

  const radius =
    el.shape === 'ellipse'
      ? '50%'
      : el.shape === 'rounded-rect'
        ? `${el.borderRadius ?? 12}px`
        : el.shape === 'accent-bar'
          ? '2px'
          : `${el.borderRadius ?? 0}px`;

  return (
    <div
      className="h-full w-full"
      style={{
        backgroundColor: fill,
        border: sw > 0 && stroke !== 'none' ? `${sw}px solid ${stroke}` : undefined,
        borderRadius: radius,
        boxSizing: 'border-box',
      }}
    />
  );
}

function TextContent({ el }: { el: PptxTextElement }) {
  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      style={{
        justifyContent: justifyForVAlign(el.verticalAlign),
        backgroundColor:
          el.backgroundColor && el.backgroundColor !== 'transparent'
            ? el.backgroundColor
            : undefined,
        padding: '2px 4px',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="w-full whitespace-pre-wrap break-words"
        style={{
          fontSize: `${el.fontSize}px`,
          fontFamily: getSlideFontFamily(el.fontFamily),
          fontWeight: fontWeightToCss(el.fontWeight),
          fontStyle: el.fontStyle === 'italic' ? 'italic' : 'normal',
          color: el.color,
          textAlign: el.align ?? 'left',
          lineHeight: el.fontSize >= 32 ? 1.16 : 1.38,
        }}
      >
        {el.text}
      </div>
    </div>
  );
}

function ListContent({ el }: { el: PptxListElement }) {
  const Tag = el.ordered ? 'ol' : 'ul';
  return (
    <div className="h-full w-full overflow-hidden" style={{ padding: '2px 4px' }}>
      <Tag
        className="m-0 h-full w-full"
        style={{
          listStyleType: el.ordered ? 'decimal' : 'disc',
          paddingLeft: '1.35em',
          fontSize: `${el.fontSize}px`,
          fontFamily: getSlideFontFamily('body'),
          fontWeight: fontWeightToCss(el.fontWeight),
          fontStyle: el.fontStyle === 'italic' ? 'italic' : 'normal',
          color: el.color,
          textAlign: el.align ?? 'left',
          lineHeight: el.lineHeight ?? 1.6,
        }}
      >
        {el.items.map((item, idx) => (
          <li key={idx} className="mb-1.5 whitespace-pre-wrap break-words">
            {item}
          </li>
        ))}
      </Tag>
    </div>
  );
}

function ImageContent({ el }: { el: PptxImageElement }) {
  if (!el.src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-muted text-ink-tertiary">
        <ImageOff className="h-8 w-8" />
      </div>
    );
  }
  return (
    <img
      src={el.src}
      alt={el.alt || 'Slide image'}
      draggable={false}
      className="block h-full w-full select-none"
      style={{
        objectFit: el.fit === 'contain' ? 'contain' : 'cover',
      }}
    />
  );
}

export interface SlideElementViewProps {
  element: PptxSlideElement;
  hidden?: boolean;
  interactive?: boolean;
  onPointerDown?: (e: PointerEvent<HTMLDivElement>, el: PptxSlideElement) => void;
  onDoubleClick?: (e: MouseEvent<HTMLDivElement>, el: PptxSlideElement) => void;
}

const SlideElementView = memo(function SlideElementView({
  element,
  hidden,
  interactive,
  onPointerDown,
  onDoubleClick,
}: SlideElementViewProps) {
  const style: CSSProperties = {
    position: 'absolute',
    left: `${element.x}px`,
    top: `${element.y}px`,
    width: `${element.width}px`,
    height: `${element.height}px`,
    opacity: hidden ? 0 : (element.opacity ?? 1),
    zIndex: element.zIndex ?? 1,
    transform: element.rotation ? `rotate(${element.rotation}deg)` : undefined,
    transformOrigin: 'center center',
    userSelect: 'none',
    cursor: interactive ? 'move' : 'default',
  };

  return (
    <div
      data-element-id={element.id}
      style={style}
      onPointerDown={interactive && onPointerDown ? (e) => onPointerDown(e, element) : undefined}
      onDoubleClick={interactive && onDoubleClick ? (e) => onDoubleClick(e, element) : undefined}
    >
      {element.type === 'text' && <TextContent el={element} />}
      {element.type === 'list' && <ListContent el={element} />}
      {element.type === 'image' && <ImageContent el={element} />}
      {element.type === 'shape' && (
        <div className="relative h-full w-full">
          {renderShapeSvg(element)}
          {element.shape !== 'line' && element.text && (
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden p-2 whitespace-pre-wrap break-words"
              style={{
                fontSize: `${element.fontSize ?? 16}px`,
                fontFamily: getSlideFontFamily('body'),
                fontWeight: fontWeightToCss(element.fontWeight),
                fontStyle: element.fontStyle === 'italic' ? 'italic' : 'normal',
                color: element.color ?? '#0F172A',
                textAlign: element.align ?? 'center',
                lineHeight: 1.25,
              }}
            >
              {element.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export interface SlideCanvasProps {
  slide: PptxSlideData;
  editingElementId?: string | null;
  interactive?: boolean;
  onElementPointerDown?: (e: PointerEvent<HTMLDivElement>, el: PptxSlideElement) => void;
  onElementDoubleClick?: (e: MouseEvent<HTMLDivElement>, el: PptxSlideElement) => void;
  className?: string;
}

export const SlideCanvas = memo(function SlideCanvas({
  slide,
  editingElementId,
  interactive = false,
  onElementPointerDown,
  onElementDoubleClick,
  className,
}: SlideCanvasProps) {
  const ordered = [...slide.elements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  return (
    <div
      className={className}
      style={{
        position: 'relative',
        width: `${SLIDE_WIDTH}px`,
        height: `${SLIDE_HEIGHT}px`,
        backgroundColor: slide.background ?? '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      {ordered.map((el) => (
        <SlideElementView
          key={el.id}
          element={el}
          hidden={editingElementId === el.id}
          interactive={interactive}
          onPointerDown={onElementPointerDown}
          onDoubleClick={onElementDoubleClick}
        />
      ))}
    </div>
  );
});
