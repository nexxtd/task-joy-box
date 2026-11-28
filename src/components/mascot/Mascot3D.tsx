import React, { useCallback, useRef, useState } from 'react';
import type { MascotConfig, MascotMood, MascotSpecies, WearableItem } from '../../../shared/mascots';
import { DEFAULT_MASCOT, mascotName, mascotStage, wearableById } from '../../../shared/mascots';
import './mascot3d.css';

/*
 * Planora mascots as real 3D models built from CSS 3D primitives
 * (boxes, prisms, pyramids). No WebGL dependency: the model is a tree of
 * transformed divs, so it rotates in true 3D, can be dragged, and costs
 * nothing extra in the bundle. Coordinates are px with y pointing down and
 * the origin at the centre of the character's body.
 */

type CSS = React.CSSProperties;

export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

const P3: CSS = { position: 'absolute', left: 0, top: 0, transformStyle: 'preserve-3d' };

interface GProps { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number; className?: string; style?: CSS; children?: React.ReactNode }
/** Transform group. */
export const G: React.FC<GProps> = ({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, className, style, children }) => (
  <div className={className} style={{ ...P3, transform: 'translate3d(' + x + 'px,' + y + 'px,' + z + 'px) rotateX(' + rx + 'deg) rotateY(' + ry + 'deg) rotateZ(' + rz + 'deg) scale(' + s + ')', ...style }}>
    {children}
  </div>
);

/** A flat face centred on its group origin. */
const Face: React.FC<{ w: number; h: number; t: string; bg: string; style?: CSS; both?: boolean; children?: React.ReactNode }> = ({ w, h, t, bg, style, both, children }) => (
  <div style={{ position: 'absolute', left: -w / 2, top: -h / 2, width: w, height: h, background: bg, transform: t, backfaceVisibility: both ? 'visible' : 'hidden', ...style }}>{children}</div>
);

type FaceKey = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
const LIGHT: Record<FaceKey, number> = { front: 0, back: -0.32, left: -0.08, right: -0.24, top: 0.14, bottom: -0.4 };

interface BoxProps extends GProps {
  w: number; h: number; d: number; color: string;
  bg?: Partial<Record<FaceKey, string>>;
  content?: Partial<Record<FaceKey, React.ReactNode>>;
  radius?: number;
  hide?: FaceKey[];
}
/** Cuboid with simple directional shading. */
export const Box: React.FC<BoxProps> = ({ w, h, d, color, bg = {}, content = {}, radius = 0, hide = [], ...g }) => {
  const f = (k: FaceKey, fw: number, fh: number, t: string) => hide.includes(k) ? null : (
    <Face key={k} w={fw} h={fh} t={t} bg={bg[k] || shade(color, LIGHT[k])} style={radius ? { borderRadius: radius } : undefined}>{content[k]}</Face>
  );
  return (
    <G {...g}>
      {f('front', w, h, 'translateZ(' + d / 2 + 'px)')}
      {f('back', w, h, 'rotateY(180deg) translateZ(' + d / 2 + 'px)')}
      {f('right', d, h, 'rotateY(90deg) translateZ(' + w / 2 + 'px)')}
      {f('left', d, h, 'rotateY(-90deg) translateZ(' + w / 2 + 'px)')}
      {f('top', w, d, 'rotateX(90deg) translateZ(' + h / 2 + 'px)')}
      {f('bottom', w, d, 'rotateX(-90deg) translateZ(' + h / 2 + 'px)')}
    </G>
  );
};

interface CylProps extends GProps {
  r: number; h: number; color: string; sides?: number;
  /** Side face background (gets shading overlay). */
  sideBg?: (i: number, shaded: string) => string;
  topBg?: string; bottomBg?: string;
  topContent?: React.ReactNode;
  noCaps?: boolean; open?: boolean;
  clip?: string;
}
/** Prism with \`sides\` faces (a cylinder when sides is large). \`r\` is the apothem. */
export const Cyl: React.FC<CylProps> = ({ r, h, color, sides = 12, sideBg, topBg, bottomBg, topContent, noCaps, open, clip, ...g }) => {
  const fw = 2 * r * Math.tan(Math.PI / sides) + 0.8;
  const faces = [];
  for (let i = 0; i < sides; i++) {
    const a = (360 / sides) * i;
    const light = Math.cos(((a + 35) * Math.PI) / 180); // light from front-left
    const shaded = shade(color, -0.3 + 0.3 * Math.max(0, light) + (light > 0.9 ? 0.06 : 0));
    faces.push(<Face key={i} w={fw} h={h} t={'rotateY(' + a + 'deg) translateZ(' + r + 'px)'} bg={sideBg ? sideBg(i, shaded) : shaded} both={open} style={clip ? { clipPath: clip } : undefined} />);
  }
  const d = (2 * r) / Math.cos(Math.PI / sides);
  return (
    <G {...g}>
      {faces}
      {!noCaps && <Face w={d} h={d} t={'rotateX(90deg) translateZ(' + h / 2 + 'px)'} bg={topBg || shade(color, 0.12)} style={{ borderRadius: '50%' }}>{topContent}</Face>}
      {!noCaps && <Face w={d} h={d} t={'rotateX(-90deg) translateZ(' + h / 2 + 'px)'} bg={bottomBg || shade(color, -0.4)} style={{ borderRadius: '50%' }} />}
    </G>
  );
};

/** Pyramid / cone (sides >= 8 reads as a cone). Base sits at y = 0, tip at y = -h. */
export const Cone: React.FC<GProps & { r: number; h: number; color: string; sides?: number }> = ({ r, h, color, sides = 10, ...g }) => {
  const fw = 2 * r * Math.tan(Math.PI / sides) + 0.6;
  const L = Math.sqrt(h * h + r * r);
  const tilt = (Math.atan(r / h) * 180) / Math.PI;
  const faces = [];
  for (let i = 0; i < sides; i++) {
    const a = (360 / sides) * i;
    const light = Math.cos(((a + 35) * Math.PI) / 180);
    faces.push(
      <Face key={i} w={fw} h={L} bg={shade(color, -0.28 + 0.3 * Math.max(0, light))}
        t={'translateY(' + -h / 2 + 'px) rotateY(' + a + 'deg) translateZ(' + r / 2 + 'px) rotateX(' + tilt + 'deg)'}
        style={{ clipPath: 'polygon(50% 0, 100% 100%, 0 100%)' }} />,
    );
  }
  return <G {...g}>{faces}</G>;
};

/** A ball made of crossed discs (looks round from every angle). */
export const Ball: React.FC<GProps & { r: number; color: string }> = ({ r, color, ...g }) => (
  <G {...g}>
    {[0, 60, 120].map(a => (
      <Face key={a} w={r * 2} h={r * 2} both t={'rotateY(' + a + 'deg)'} bg={'radial-gradient(circle at 35% 30%, ' + shade(color, 0.35) + ', ' + color + ' 55%, ' + shade(color, -0.3) + ')'} style={{ borderRadius: '50%' }} />
    ))}
    <Face w={r * 2} h={r * 2} both t="rotateX(90deg)" bg={color} style={{ borderRadius: '50%' }} />
  </G>
);

/** A flat decal (always faces outward from the body). */
const Decal: React.FC<{ w: number; h: number; bg?: string; style?: CSS; children?: React.ReactNode } & GProps> = ({ w, h, bg = 'transparent', style, children, ...g }) => (
  <G {...g}><Face w={w} h={h} t="" bg={bg} style={style}>{children}</Face></G>
);

// ---------------------------------------------------------------- face

const INK = '#1f2937';
export const MascotFace: React.FC<{ w: number; mood: MascotMood; stage: number }> = ({ w, mood, stage }) => {
  const eyes = mood === 'cheer' ? (
    <g fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round"><path d="M22 28 Q32 16 42 28" /><path d="M58 28 Q68 16 78 28" /></g>
  ) : mood === 'sleepy' ? (
    <g fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round"><path d="M22 24 Q32 32 42 24" /><path d="M58 24 Q68 32 78 24" /></g>
  ) : (
    <g>
      <circle cx="32" cy="24" r="11" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <circle cx="68" cy="24" r="11" fill="#fff" stroke={INK} strokeWidth="1.5" />
      <g className="m3d-blink">
        <circle cx="33" cy="25" r="6.5" fill={INK} /><circle cx="69" cy="25" r="6.5" fill={INK} />
        <circle cx="35.5" cy="22" r="2.2" fill="#fff" /><circle cx="71.5" cy="22" r="2.2" fill="#fff" />
      </g>
      {mood === 'focus' && <g stroke={INK} strokeWidth="3.5" strokeLinecap="round"><path d="M20 9 L42 13" /><path d="M80 9 L58 13" /></g>}
    </g>
  );
  const mouth = mood === 'cheer' ? <path d="M38 42 Q50 60 62 42 Z" fill="#9f1239" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    : mood === 'focus' ? <path d="M42 47 L58 47" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    : mood === 'sleepy' ? <ellipse cx="50" cy="47" rx="4" ry="5" fill={INK} />
    : mood === 'calm' ? <path d="M42 45 Q50 51 58 45" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    : <path d="M38 43 Q50 56 62 43" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />;
  return (
    <svg viewBox="0 0 100 62" width={w} height={w * 0.62} style={{ display: 'block', overflow: 'visible' }} aria-hidden="true">
      {stage >= 2 && <g fill="#fb7185" opacity=".45"><ellipse cx="18" cy="42" rx="7" ry="4.5" /><ellipse cx="82" cy="42" rx="7" ry="4.5" /></g>}
      {eyes}
      {mouth}
    </svg>
  );
};

// ---------------------------------------------------------------- characters

export interface Anchors {
  halfW: number; halfD: number; topY: number; bottomY: number; torsoY: number;
  faceY: number; faceW: number; frontZ: number; shape: 'box' | 'cyl'; r?: number; sides?: number;
}

const GOLD = '#f5c542';
const lines = (paper: string, ink: string, gap = 6) => 'repeating-linear-gradient(0deg, ' + paper + ' 0 ' + (gap - 1) + 'px, ' + ink + ' ' + (gap - 1) + 'px ' + gap + 'px)';

function bookBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const w = 110, h = 140, d = 44, cover = '#c2410c';
  const a: Anchors = { halfW: w / 2, halfD: d / 2, topY: -h / 2, bottomY: h / 2, torsoY: 10, faceY: -26, faceW: 84, frontZ: d / 2, shape: 'box' };
  const pages = lines('#fdf6e3', '#e7dcc0', 4);
  const spine = stage >= 3
    ? 'linear-gradient(180deg, ' + shade(cover, -0.35) + ' 0 12%, ' + GOLD + ' 12% 15%, ' + shade(cover, -0.35) + ' 15% 85%, ' + GOLD + ' 85% 88%, ' + shade(cover, -0.35) + ' 88%)'
    : shade(cover, -0.35);
  const front = 'linear-gradient(160deg, ' + shade(cover, 0.12) + ', ' + cover + ' 60%, ' + shade(cover, -0.12) + ')';
  return {
    a,
    body: (
      <G>
        {/* pages block */}
        <Box w={w - 6} h={h - 6} d={d - 8} x={3} color="#fdf6e3" bg={{ right: lines('#fdf6e3', '#e7dcc0', 3), top: pages, bottom: pages }} hide={['front', 'back', 'left']} />
        {/* covers + spine */}
        <Box w={w} h={h} d={4} z={d / 2 - 2} color={cover} bg={{ front }} radius={3}
          content={{ front: stage >= 3 ? <div style={{ position: 'absolute', inset: 6, border: '2px solid ' + GOLD, borderRadius: 4, opacity: 0.8 }} /> : null }} />
        <Box w={w} h={h} d={4} z={-d / 2 + 2} color={shade(cover, -0.1)} radius={3} />
        <Box w={6} h={h} d={d} x={-w / 2 + 3} color={shade(cover, -0.3)} bg={{ left: spine }} />
        {stage >= 2 && <Box w={8} h={34} d={1} x={22} y={h / 2 + 14} z={-2} color="#dc2626" bg={{ front: 'linear-gradient(180deg,#dc2626 80%, transparent 80%)' }} className="m3d-sway" />}
        {stage >= 4 && <Decal w={46} h={14} y={40} z={d / 2 + 1} bg={GOLD} style={{ borderRadius: 3, boxShadow: '0 0 12px ' + GOLD }} />}
      </G>
    ),
  };
}

function notebookBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const w = 104, h = 134, d = 20, cover = '#0d9488';
  const a: Anchors = { halfW: w / 2, halfD: d / 2, topY: -h / 2, bottomY: h / 2, torsoY: 12, faceY: -24, faceW: 78, frontZ: d / 2, shape: 'box' };
  const rings = [];
  for (let i = 0; i < 8; i++) {
    rings.push(<G key={i} x={-w / 2 + 2} y={-h / 2 + 12 + i * 15.5}><Face w={d + 12} h={d + 12} both t="rotateX(90deg)" bg="transparent" style={{ border: '3px solid ' + (stage >= 3 ? GOLD : '#94a3b8'), borderRadius: '50%' }} /></G>);
  }
  return {
    a,
    body: (
      <G>
        <Box w={w} h={h} d={d} color={cover} radius={2}
          bg={{ right: lines('#ffffff', '#cbd5e1', 3), top: lines('#ffffff', '#cbd5e1', 3), bottom: lines('#ffffff', '#cbd5e1', 3), front: 'linear-gradient(165deg,' + shade(cover, 0.15) + ',' + cover + ')' }}
        />
        {rings}
        {stage >= 2 && <Box w={6} h={h + 1} d={d + 2} x={w / 2 - 14} color="#111827" hide={['top', 'bottom']} />}
        {stage >= 3 && <Cyl r={3} h={70} x={w / 2 + 3} y={-6} color="#1d4ed8" sides={6} />}
        {stage >= 4 && <Decal w={18} h={18} x={30} y={-52} z={d / 2 + 1} bg={GOLD} style={{ clipPath: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)' }} />}
      </G>
    ),
  };
}

function stickyBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const w = 124, h = 124, d = 10, c = '#fde047';
  const a: Anchors = { halfW: w / 2, halfD: d / 2, topY: -h / 2, bottomY: h / 2, torsoY: 14, faceY: -20, faceW: 86, frontZ: d / 2, shape: 'box' };
  const front = 'linear-gradient(315deg, transparent 0 13px, ' + shade(c, -0.25) + ' 13px 22px, ' + c + ' 22px)';
  return {
    a,
    body: (
      <G>
        {stage >= 4 && <Box w={w} h={h} d={d - 2} z={-8} x={6} y={-4} rz={6} color="#f9a8d4" />}
        <Box w={w} h={h} d={d} color={c} bg={{ front, top: shade(c, 0.2) }} />
        {stage >= 2 && <Decal w={60} h={3} x={-14} y={-50} z={d / 2 + 0.6} bg="#2563eb" style={{ borderRadius: 2, opacity: 0.6 }} />}
        {stage >= 3 && <G y={-h / 2 + 8} z={d / 2 + 6}><Cyl r={4} h={10} color="#94a3b8" rx={90} sides={8} /><Ball r={8} color="#dc2626" z={8} /></G>}
      </G>
    ),
  };
}

function pencilBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const r = 46, h = 140, c = '#facc15';
  const a: Anchors = { halfW: 50, halfD: r, topY: -h / 2 - 36, bottomY: h / 2, torsoY: 12, faceY: -28, faceW: 50, frontZ: r, shape: 'cyl', r, sides: 6 };
  return {
    a,
    body: (
      <G>
        <Cyl r={r} h={h} color={c} sides={6}
          sideBg={(_i, s) => stage >= 2 ? 'linear-gradient(180deg, ' + s + ' 0 70%, #15803d 70% 73%, ' + s + ' 73%)' : s} />
        <Cyl r={r - 1} h={16} y={-h / 2 - 8} color={stage >= 3 ? GOLD : '#cbd5e1'} sides={12} sideBg={(_i, s) => 'repeating-linear-gradient(0deg,' + s + ' 0 3px,' + shade(s, -0.2) + ' 3px 4px)'} />
        <Cyl r={r - 4} h={20} y={-h / 2 - 26} color="#f472b6" sides={12} />
        <Cyl r={r + 0.5} h={12} y={h / 2 - 6} color="#e8c39e" sides={6} />
      </G>
    ),
  };
}

function calendarBody(stage: number, day: number, month: string): { a: Anchors; body: React.ReactNode } {
  const w = 120, h = 128, d = 26, red = '#dc2626';
  const a: Anchors = { halfW: w / 2, halfD: d / 2, topY: -h / 2 - 10, bottomY: h / 2, torsoY: 18, faceY: -6, faceW: 72, frontZ: d / 2, shape: 'box' };
  const grid = stage >= 2 ? 'repeating-linear-gradient(90deg, transparent 0 16px, #e2e8f0 16px 17px), repeating-linear-gradient(0deg, #ffffff 0 16px, #e2e8f0 16px 17px)' : '#ffffff';
  return {
    a,
    body: (
      <G>
        <Box w={w} h={h} d={d} color="#f1f5f9" radius={4}
          bg={{ front: 'linear-gradient(180deg, ' + red + ' 0 30px, transparent 30px), ' + grid, top: red }}
          content={{ front: (
            <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px', color: '#fff', font: '800 13px/1 system-ui, sans-serif', letterSpacing: 1 }}>
              <span>{month}</span><span>{day}</span>
            </div>
          ) }} />
        {[-30, 30].map(x => <Cyl key={x} r={4} h={20} x={x} y={-h / 2 - 2} color={stage >= 3 ? GOLD : '#64748b'} sides={8} />)}
        {stage >= 4 && <Decal w={22} h={22} x={40} y={44} z={d / 2 + 1} bg={GOLD} style={{ clipPath: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)' }} />}
      </G>
    ),
  };
}

function hourglassBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const r = 40, h = 140, wood = stage >= 3 ? GOLD : '#92400e';
  const a: Anchors = { halfW: 46, halfD: r, topY: -h / 2, bottomY: h / 2, torsoY: 14, faceY: -24, faceW: 60, frontZ: r, shape: 'cyl', r, sides: 12 };
  return {
    a,
    body: (
      <G>
        <Cyl r={r - 18} h={34} y={36} color="#f59e0b" sides={10} />
        <Cone r={r - 14} h={22} y={-14} rx={180} color="#fbbf24" sides={8} />
        <Cyl r={r} h={h - 28} color="#bae6fd" sides={12} open noCaps sideBg={(_i, s) => 'linear-gradient(180deg, ' + s + 'cc, ' + s + '55)'} />
        <Cyl r={r + 10} h={14} y={-h / 2 + 7} color={wood} sides={12} />
        <Cyl r={r + 10} h={14} y={h / 2 - 7} color={wood} sides={12} />
        {stage >= 2 && [0, 120, 240].map(deg => (
          <G key={deg} ry={deg}><Cyl r={3} h={h - 28} z={r + 6} color={wood} sides={6} /></G>
        ))}
      </G>
    ),
  };
}

function clockBody(stage: number): { a: Anchors; body: React.ReactNode } {
  const r = 62, depth = 46, c = '#ef4444', bell = stage >= 3 ? GOLD : '#cbd5e1';
  const a: Anchors = { halfW: r, halfD: depth / 2, topY: -r - 4, bottomY: r, torsoY: 20, faceY: -14, faceW: 70, frontZ: depth / 2, shape: 'box' };
  const ticks = 'repeating-conic-gradient(from -1deg, #334155 0 2deg, transparent 2deg 30deg)';
  return {
    a,
    body: (
      <G>
        <G rx={-90}>
          <Cyl r={r} h={depth} color={c} sides={18}
            topBg={'radial-gradient(circle, #ffffff 0 62%, transparent 62.5%), ' + ticks + ', radial-gradient(circle, #fff 0 70%, ' + shade(c, -0.1) + ' 71%)'} />
        </G>
        {[-1, 1].map(s => (
          <G key={s} x={s * 40} y={-r + 6} rz={s * 28}>
            <Ball r={20} color={bell} y={-14} />
            <Cyl r={3} h={10} y={2} color="#475569" sides={6} />
          </G>
        ))}
        <Box w={10} h={14} d={6} y={-r - 6} color="#475569" />
        {stage >= 2 && <G z={depth / 2 + 1}><Decal w={4} h={30} y={-38} bg="#111827" style={{ borderRadius: 2 }} /></G>}
      </G>
    ),
  };
}

/**
 * The CSS mascot predates the animal roster and still draws the original
 * planner characters; `migrateSpeciesId` turns those saved ids into an animal,
 * so every current `MascotSpecies` falls through to the default body here.
 * Keep the legacy ids in the signature so old callers/branch values typecheck.
 */
type CharacterSpecies = MascotSpecies | 'book' | 'notebook' | 'sticky' | 'pencil' | 'calendar' | 'hourglass' | 'clock';

export function buildCharacter(species: CharacterSpecies, stage: number) {
  const now = new Date();
  switch (species) {
    case 'notebook': return notebookBody(stage);
    case 'sticky': return stickyBody(stage);
    case 'pencil': return pencilBody(stage);
    case 'calendar': return calendarBody(stage, now.getDate(), now.toLocaleDateString(undefined, { month: 'short' }).toUpperCase());
    case 'hourglass': return hourglassBody(stage);
    case 'clock': return clockBody(stage);
    case 'book':
    default: return bookBody(stage);
  }
}

// ---------------------------------------------------------------- limbs + wearables

const LIMB = '#334155';
export const LEG_LEN = 30;
const legX = (a: Anchors) => Math.max(16, a.halfW * 0.4);

/** Body band (shirt / belt) wrapping the body between y0 and y1. */
const Band: React.FC<{ a: Anchors; y0: number; y1: number; color: string; pad?: number; bg?: Partial<Record<FaceKey, string>>; sideBg?: (i: number, s: string) => string; content?: Partial<Record<FaceKey, React.ReactNode>> }> = ({ a, y0, y1, color, pad = 3, bg, sideBg, content }) => {
  const h = y1 - y0;
  if (a.shape === 'cyl') return <Cyl r={(a.r || a.halfW) + pad} h={h} y={y0 + h / 2} color={color} sides={a.sides || 12} noCaps sideBg={sideBg} />;
  return <Box w={a.halfW * 2 + pad * 2} h={h} d={a.halfD * 2 + pad * 2} y={y0 + h / 2} color={color} hide={['top', 'bottom']} bg={bg} content={content} />;
};

function Hat({ item, a }: { item: WearableItem; a: Anchors }) {
  const hr = Math.min(40, Math.max(28, a.halfW * 0.62));
  const y = a.topY;
  switch (item.id) {
    case 'beanie':
      return (<G y={y}>
        <Cyl r={hr + 2} h={10} y={-5} color={item.accent!} sides={14} noCaps sideBg={(_i, s) => 'repeating-linear-gradient(90deg,' + s + ' 0 3px,' + shade(s, -0.12) + ' 3px 5px)'} />
        <Cyl r={hr} h={20} y={-20} color={item.color} sides={14} />
        <Cyl r={hr * 0.7} h={6} y={-33} color={item.color} sides={14} />
        <Ball r={8} color={item.accent!} y={-42} />
      </G>);
    case 'cap':
      return (<G y={y}>
        <Cyl r={hr} h={18} y={-9} color={item.color} sides={14} />
        <Cyl r={hr * 0.72} h={6} y={-21} color={item.color} sides={14} />
        <Box w={hr * 1.5} h={3} d={hr * 1.2} y={-2} z={hr + hr * 0.4} rx={-8} color={item.accent!} radius={8} />
        <Ball r={3} color={item.accent!} y={-25} />
      </G>);
    case 'gradcap':
      return (<G y={y}>
        <Cyl r={hr * 0.8} h={16} y={-8} color={item.color} sides={12} />
        <Box w={hr * 2.4} h={4} d={hr * 2.4} y={-18} ry={45} color={item.color} />
        <Ball r={3} color={item.accent!} y={-22} />
        <G y={-20} x={hr * 1.1} z={hr * 0.4}><Box w={2} h={26} d={2} y={13} color={item.accent!} className="m3d-sway" /></G>
      </G>);
    case 'tophat':
      return (<G y={y}>
        <Cyl r={hr * 1.3} h={4} y={-2} color={item.color} sides={16} />
        <Cyl r={hr * 0.82} h={8} y={-8} color={item.accent!} sides={14} noCaps />
        <Cyl r={hr * 0.8} h={46} y={-27} color={item.color} sides={14} />
      </G>);
    case 'wizard':
      return (<G y={y}>
        <Cyl r={hr * 1.35} h={4} y={-2} color={item.color} sides={16} />
        <Cone r={hr * 0.85} h={80} y={-4} color={item.color} sides={12} />
        <Decal w={12} h={12} y={-40} z={hr * 0.42} bg={item.accent} style={{ clipPath: 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)' }} />
      </G>);
    case 'crown':
      return (<G y={y}>
        <Cyl r={hr * 0.8} h={28} y={-14} color={item.color} sides={10} noCaps open
          clip="polygon(0 100%, 0 38%, 50% 0, 100% 38%, 100% 100%)"
          sideBg={(i, s) => 'radial-gradient(circle at 50% 66%, ' + (i % 2 ? item.accent : '#2563eb') + ' 0 3.5px, transparent 4px), ' + s} />
      </G>);
    default:
      return null;
  }
}

function Top({ item, a, sleeves }: { item: WearableItem; a: Anchors; sleeves: (len: number, color: string) => React.ReactNode }) {
  const y0 = a.torsoY, y1 = a.bottomY - 14;
  const c = item.color, ac = item.accent || shade(c, -0.2);
  switch (item.id) {
    case 'tee':
      return <G><Band a={a} y0={y0} y1={y1} color={c} />{sleeves(14, c)}</G>;
    case 'hoodie':
      return (<G>
        <Band a={a} y0={y0} y1={y1} color={c} />
        {sleeves(40, c)}
        <Box w={a.halfW * 1.5} h={30} d={14} y={a.faceY - 4} z={-a.halfD - 8} color={ac} radius={10} />
        <Decal w={a.halfW} h={16} y={y1 - 14} z={a.frontZ + 3.5} bg={ac} style={{ borderRadius: '4px 4px 8px 8px' }} />
      </G>);
    case 'stripes': {
      const st = (s: string) => 'repeating-linear-gradient(0deg,' + s + ' 0 6px,' + shade(ac, LIGHT.front) + ' 6px 11px)';
      return <G><Band a={a} y0={y0} y1={y1} color={c} sideBg={(_i, s) => st(s)} bg={{ front: st(c), back: st(shade(c, -0.3)), left: st(shade(c, -0.08)), right: st(shade(c, -0.24)) }} />{sleeves(14, ac)}</G>;
    }
    case 'sweater': {
      const knit = (s: string) => 'repeating-linear-gradient(45deg,' + s + ' 0 4px,' + shade(s, -0.1) + ' 4px 8px)';
      return (<G>
        <Band a={a} y0={y0} y1={y1} color={c} sideBg={(_i, s) => knit(s)} bg={{ front: knit(c), back: knit(shade(c, -0.3)), left: knit(shade(c, -0.08)), right: knit(shade(c, -0.24)) }} />
        <Band a={a} y0={y0 - 2} y1={y0 + 5} color={ac} pad={4} />
        {sleeves(40, c)}
      </G>);
    }
    case 'blazer':
    case 'tux': {
      const vee = (base: string) => 'linear-gradient(to bottom right, transparent 49%, ' + base + ' 50%) left top / 50% 70% no-repeat, linear-gradient(to bottom left, transparent 49%, ' + base + ' 50%) right top / 50% 70% no-repeat, linear-gradient(' + base + ',' + base + ') left bottom / 100% 31% no-repeat, ' + ac;
      return (<G>
        <Band a={a} y0={y0} y1={y1} color={c} bg={{ front: vee(c) }} sideBg={(i, s) => (i === 0 ? vee(s) : s)} />
        {[0.78, 0.92].map(f => <Decal key={f} w={5} h={5} y={y0 + (y1 - y0) * f} z={a.frontZ + 4} bg={item.id === 'tux' ? '#fff' : GOLD} style={{ borderRadius: '50%' }} />)}
        {item.id === 'tux' && <G y={y1 - 6} z={-a.halfD - 3}><Box w={16} h={36} d={2} x={-10} y={14} rx={10} color={c} /><Box w={16} h={36} d={2} x={10} y={14} rx={10} color={c} /></G>}
        {sleeves(40, c)}
      </G>);
    }
    case 'cape':
      return (<G>
        <Band a={a} y0={y0 - 2} y1={y0 + 6} color={c} pad={4} />
        <Decal w={9} h={9} y={y0 + 2} z={a.frontZ + 5} bg={ac} style={{ borderRadius: '50%' }} />
        <G y={y0} z={-a.halfD - 6} className="m3d-cape">
          <Box w={a.halfW * 2 + 14} h={a.bottomY - y0 + 34} d={2} y={(a.bottomY - y0 + 34) / 2} rx={-8} color={c} bg={{ front: shade(c, -0.25), back: c }} radius={4} />
        </G>
      </G>);
    default:
      return null;
  }
}

function Bottom({ item, a, legs }: { item: WearableItem; a: Anchors; legs: (len: number, color: string, pad: number) => React.ReactNode }) {
  const c = item.color, ac = item.accent || shade(c, -0.2);
  const belt = <Band a={a} y0={a.bottomY - 14} y1={a.bottomY} color={c} pad={3.5} />;
  switch (item.id) {
    case 'shorts': return <G>{belt}{legs(14, c, 4)}</G>;
    case 'jeans': return <G>{belt}<Band a={a} y0={a.bottomY - 15} y1={a.bottomY - 11} color="#7c2d12" pad={4} />{legs(LEG_LEN - 6, c, 2.5)}</G>;
    case 'skirt':
      return (<G>
        {a.shape === 'cyl'
          ? <Cyl r={(a.r || a.halfW) + 10} h={26} y={a.bottomY + 2} color={c} sides={16} noCaps open sideBg={(i, s) => i % 2 ? s : shade(s, -0.12)} />
          : <Box w={a.halfW * 2 + 18} h={26} d={a.halfD * 2 + 18} y={a.bottomY + 2} color={c} hide={['top', 'bottom']}
              bg={{ front: 'repeating-linear-gradient(90deg,' + c + ' 0 8px,' + ac + ' 8px 10px)' }} />}
      </G>);
    case 'cargo':
      return (<G>{belt}{legs(LEG_LEN - 6, c, 3)}
        {[-1, 1].map(s => <Box key={s} w={4} h={10} d={10} x={s * (legX(a) + 10)} y={a.bottomY + 13} color={ac} />)}
      </G>);
    case 'suitpants': return <G>{belt}<Band a={a} y0={a.bottomY - 15} y1={a.bottomY - 11} color="#000000" pad={4} />{legs(LEG_LEN - 4, c, 2.5)}</G>;
    default: return null;
  }
}

function Shoes({ item, a }: { item: WearableItem | undefined; a: Anchors }) {
  const y = a.bottomY + LEG_LEN;
  return (<G>
    {[-1, 1].map(s => {
      const x = s * legX(a);
      if (!item) return <Box key={s} w={16} h={8} d={20} x={x} y={y + 2} z={4} color={LIMB} radius={4} />;
      switch (item.id) {
        case 'boots': return <G key={s}><Box w={20} h={16} d={24} x={x} y={y - 2} z={4} color={item.color} radius={3} /><Box w={21} h={4} d={25} x={x} y={y + 6} z={4} color={item.accent!} /></G>;
        case 'slippers': return <G key={s}><Box w={22} h={12} d={28} x={x} y={y + 1} z={5} color={item.color} radius={8} />{[-5, 5].map(e => <Box key={e} w={4} h={14} d={2} x={x + e} y={y - 10} z={14} rz={e} color={item.accent!} radius={3} />)}</G>;
        case 'rockets': return <G key={s}>
          <Box w={20} h={14} d={24} x={x} y={y} z={4} color={item.color} radius={3} bg={{ right: 'linear-gradient(90deg,' + shade(item.color, -0.24) + ' 60%, ' + item.accent + ' 60%)', left: 'linear-gradient(90deg,' + item.accent + ' 40%, ' + shade(item.color, -0.08) + ' 40%)' }} />
          <G x={x} y={y + 8} className="m3d-flame"><Cone r={7} h={16} rx={180} color={item.accent!} sides={8} /></G>
        </G>;
        case 'sneakers':
        default:
          return <G key={s}><Box w={20} h={11} d={26} x={x} y={y + 1} z={5} color={item.color} radius={5}
            bg={{ left: 'linear-gradient(170deg, transparent 50%, ' + item.accent + ' 50% 64%, ' + shade(item.color, -0.08) + ' 64%)', right: 'linear-gradient(190deg, transparent 50%, ' + item.accent + ' 50% 64%, ' + shade(item.color, -0.24) + ' 64%)' }} />
            <Box w={20.5} h={3} d={26.5} x={x} y={y + 6} z={5} color="#e5e7eb" /></G>;
      }
    })}
  </G>);
}

const STAR = 'polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%)';

function Accessory({ item, a }: { item: WearableItem; a: Anchors }) {
  const fz = a.frontZ + 2;
  const eyeDx = a.faceW * 0.18, eyeY = a.faceY - a.faceW * 0.62 * 0.5 + a.faceW * 0.62 * (24 / 62);
  const er = a.faceW * 0.13;
  switch (item.id) {
    case 'glasses':
      return (<G y={eyeY} z={fz + 1}>
        {[-1, 1].map(s => <Decal key={s} w={er * 2 + 4} h={er * 2 + 4} x={s * eyeDx} style={{ border: '2.5px solid ' + item.color, borderRadius: '50%', boxSizing: 'border-box', background: 'rgba(186,230,253,.25)' }} />)}
        <Decal w={eyeDx * 2 - er * 2 - 2} h={2.5} bg={item.color} />
        {[-1, 1].map(s => <Box key={s} w={2} h={2} d={a.frontZ} x={s * (eyeDx + er + 1)} z={-a.frontZ / 2} color={item.color} />)}
      </G>);
    case 'bowtie':
      return (<G y={a.torsoY + 1} z={fz + 3}>
        <Decal w={30} h={16} bg={item.color} style={{ clipPath: 'polygon(0 0, 50% 40%, 100% 0, 100% 100%, 50% 60%, 0 100%)' }} />
        <Decal w={7} h={8} bg={item.accent} style={{ borderRadius: 2 }} />
      </G>);
    case 'headphones': {
      const span = a.halfW + 8;
      const bandTop = a.topY - 6;
      const bh = a.faceY - bandTop;
      return (<G>
        <Decal w={span * 2} h={bh} y={bandTop + bh / 2} style={{ border: '6px solid ' + item.color, borderBottom: 'none', borderRadius: span + 'px ' + span + 'px 0 0 / ' + bh + 'px ' + bh + 'px 0 0', boxSizing: 'border-box' }} />
        {[-1, 1].map(s => <Cyl key={s} r={13} h={10} x={s * (a.halfW + 6)} y={a.faceY} rz={90} color={item.color} sides={12} topBg={item.accent} bottomBg={item.accent} />)}
      </G>);
    }
    case 'scarf':
      return (<G>
        <Band a={a} y0={a.torsoY - 8} y1={a.torsoY + 4} color={item.color} pad={5} sideBg={(_i, s) => 'repeating-linear-gradient(90deg,' + s + ' 0 6px,' + item.accent + ' 6px 9px)'} />
        <Box w={12} h={34} d={3} x={a.halfW * 0.45} y={a.torsoY + 18} z={a.frontZ + 7} rz={-6} color={item.color} bg={{ front: 'linear-gradient(180deg,' + item.color + ' 80%, ' + item.accent + ' 80%)' }} className="m3d-sway" />
      </G>);
    case 'backpack':
      return (<G>
        <Box w={Math.min(76, a.halfW * 1.5)} h={78} d={22} y={a.torsoY + 10} z={-a.halfD - 13} color={item.color} radius={8} />
        <Box w={Math.min(56, a.halfW * 1.1)} h={30} d={6} y={a.torsoY + 26} z={-a.halfD - 26} color={item.accent!} radius={6} />
        {[-1, 1].map(s => <Box key={s} w={7} h={46} d={2} x={s * a.halfW * 0.5} y={a.torsoY + 12} z={a.frontZ + 4.5} color={item.accent!} />)}
      </G>);
    case 'medal':
      return (<G y={a.torsoY} z={fz + 3}>
        <Decal w={8} h={30} x={-5} y={12} bg={item.accent} style={{ transform: 'rotate(-18deg)' }} />
        <Decal w={8} h={30} x={5} y={12} bg={item.accent} style={{ transform: 'rotate(18deg)' }} />
        <G y={30} z={1}><Decal w={20} h={20} bg={'radial-gradient(circle at 35% 35%, #fff7c2, ' + item.color + ' 55%, #b45309)'} style={{ borderRadius: '50%', boxShadow: '0 0 10px ' + item.color }} /></G>
      </G>);
    case 'aura':
      return (<G y={(a.topY + a.bottomY) / 2}>
        <G className="m3d-spin">
          {Array.from({ length: 8 }, (_, i) => (
            <G key={i} ry={i * 45}><Decal w={14} h={14} z={a.halfW + 34} y={Math.sin(i) * 40} bg={i % 2 ? item.color : item.accent} style={{ clipPath: STAR, filter: 'drop-shadow(0 0 4px ' + item.color + ')' }} /></G>
          ))}
        </G>
      </G>);
    default:
      return null;
  }
}

// ---------------------------------------------------------------- full model

export interface MascotModelProps {
  config: MascotConfig;
  level: number;
  mood: MascotMood;
  /** Hide the body (used to preview a single wearable). */
  only?: WearableItem;
}

export const MascotModel: React.FC<MascotModelProps> = ({ config, level, mood, only }) => {
  const stage = mascotStage(level).stage;
  const { a, body } = buildCharacter(config.species, stage);
  const hat = only ? (only.slot === 'hat' ? only : undefined) : wearableById(config.hat);
  const top = only ? (only.slot === 'top' ? only : undefined) : wearableById(config.top);
  const bottom = only ? (only.slot === 'bottom' ? only : undefined) : wearableById(config.bottom);
  const feet = only ? (only.slot === 'feet' ? only : undefined) : wearableById(config.feet);
  const acc = only ? (only.slot === 'accessory' ? only : undefined) : wearableById(config.accessory);
  const armLen = stage >= 2 ? 44 : 38;
  const shoulderY = a.torsoY + 2;
  const sleeves = (len: number, color: string) => (
    <G>{[-1, 1].map(s => (
      <G key={s} x={s * (a.halfW + 6)} y={shoulderY} rz={-s * 16} className={s > 0 ? 'm3d-arm-r' : 'm3d-arm-l'}>
        <Cyl r={8.5} h={len} y={len / 2} color={color} sides={8} />
      </G>
    ))}</G>
  );
  const legCover = (len: number, color: string, pad: number) => (
    <G>{[-1, 1].map(s => <Cyl key={s} r={7 + pad} h={len} x={s * legX(a)} y={a.bottomY + len / 2} color={color} sides={8} />)}</G>
  );
  const hideBody = !!only;
  return (
    <G>
      {!hideBody && body}
      {!hideBody && (
        <G x={0} y={a.faceY} z={a.frontZ + 0.8}>
          <Decal w={a.faceW} h={a.faceW * 0.62}><MascotFace w={a.faceW} mood={mood} stage={stage} /></Decal>
        </G>
      )}
      {/* arms */}
      {!hideBody && [-1, 1].map(s => (
        <G key={s} x={s * (a.halfW + 6)} y={shoulderY} rz={-s * 16} className={(s > 0 ? 'm3d-arm-r' : 'm3d-arm-l') + (mood === 'cheer' && s > 0 ? ' m3d-wave' : '')}>
          <Cyl r={6} h={armLen} y={armLen / 2} color={LIMB} sides={8} />
          <Ball r={8} y={armLen + 4} color="#f8fafc" />
        </G>
      ))}
      {/* legs */}
      {!hideBody && [-1, 1].map(s => <Cyl key={s} r={6.5} h={LEG_LEN} x={s * legX(a)} y={a.bottomY + LEG_LEN / 2} color={LIMB} sides={8} />)}
      {(!hideBody || feet) && <Shoes item={feet} a={a} />}
      {bottom && <Bottom item={bottom} a={a} legs={legCover} />}
      {top && <Top item={top} a={a} sleeves={sleeves} />}
      {hat && <Hat item={hat} a={a} />}
      {acc && <Accessory item={acc} a={a} />}
      {!hideBody && stage >= 4 && (
        <G y={a.bottomY + LEG_LEN + 8}><Face w={170} h={170} both t="rotateX(90deg)" bg="radial-gradient(circle, rgba(250,204,21,.45), transparent 65%)" style={{ borderRadius: '50%' }} /></G>
      )}
    </G>
  );
};

// ---------------------------------------------------------------- scene

export interface Mascot3DProps {
  config?: Partial<MascotConfig> | null;
  level?: number;
  size?: number;
  mood?: MascotMood;
  /** Drag to rotate. */
  interactive?: boolean;
  /** Starting yaw in degrees. */
  angle?: number;
  /** Gentle idle sway/bob. */
  animate?: boolean;
  /** Use the full-size growth scale (true) or always fill the box (false). */
  grow?: boolean;
  only?: WearableItem;
  className?: string;
  title?: string;
  floor?: boolean;
  /** Extra zoom on top of the fitted scale. */
  zoom?: number;
  /** Model-space y to centre in the frame (defaults to the whole character). */
  centerY?: number;
}

export const Mascot3D: React.FC<Mascot3DProps> = ({
  config, level = 1, size = 220, mood = 'happy', interactive = false, angle = -22, animate = true, grow = true,
  only, className = '', title, floor = true, zoom = 1, centerY,
}) => {
  const c: MascotConfig = { ...DEFAULT_MASCOT, ...(config || {}) } as MascotConfig;
  const [yaw, setYaw] = useState(angle);
  const [pitch, setPitch] = useState(-8);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);
  const onDown = useCallback((e: React.PointerEvent) => {
    if (!interactive) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, yaw, pitch };
    setDragging(true);
  }, [interactive, yaw, pitch]);
  const onMove = useCallback((e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setYaw(d.yaw + (e.clientX - d.x) * 0.6);
    setPitch(Math.max(-35, Math.min(20, d.pitch - (e.clientY - d.y) * 0.3)));
  }, []);
  const onUp = useCallback(() => { drag.current = null; setDragging(false); }, []);
  const onKey = useCallback((e: React.KeyboardEvent) => {
    if (!interactive) return;
    if (e.key === 'ArrowLeft') { setYaw(v => v - 15); e.preventDefault(); }
    if (e.key === 'ArrowRight') { setYaw(v => v + 15); e.preventDefault(); }
  }, [interactive]);

  const stageScale = grow ? mascotStage(level).scale : 1;
  const k = (size / 330) * stageScale * zoom;
  const label = title || mascotName(c);
  return (
    <div
      className={'m3d-scene ' + (interactive ? 'm3d-interactive ' : '') + (dragging ? 'm3d-dragging ' : '') + className}
      style={{ width: size, height: size, perspective: Math.round(size * 3.2) + 'px' }}
      role="img"
      aria-label={label + (interactive ? '. Drag or use the arrow keys to turn.' : '')}
      tabIndex={interactive ? 0 : undefined}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onKeyDown={onKey}
    >
      <div style={{ ...P3, left: '50%', top: '50%', transform: 'scale(' + k + ') translateY(' + (centerY == null ? 26 : -centerY) + 'px)' }}>
        <div className={animate && !dragging ? 'm3d-idle' : ''} style={P3}>
          <div style={{ ...P3, transform: 'rotateX(' + pitch + 'deg) rotateY(' + yaw + 'deg)', transition: dragging ? 'none' : 'transform .5s cubic-bezier(.2,.8,.3,1)' }}>
            {floor && !only && (
              <G y={110}><Face w={190} h={190} both t="rotateX(90deg)" bg="radial-gradient(circle, rgba(0,0,0,.22), rgba(0,0,0,0) 62%)" style={{ borderRadius: '50%' }} /></G>
            )}
            <div className={animate ? 'm3d-bob' + (mood === 'cheer' ? ' m3d-hop' : '') : ''} style={P3}>
              <MascotModel config={c} level={level} mood={mood} only={only} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Mascot3D;
