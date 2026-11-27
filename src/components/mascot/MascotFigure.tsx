import React from 'react';
import type { MascotConfig, MascotLook, MascotMood, MascotSpecies } from '../../../shared/mascots';
import { DEFAULT_MASCOT } from '../../../shared/mascots';
import './mascot.css';

function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
}

export interface MascotProps {
  config?: Partial<MascotConfig> | null;
  size?: number;
  /** Overrides the configured mood for a moment (e.g. 'cheer' after a completion). */
  mood?: MascotMood;
  className?: string;
  title?: string;
}

const INK = '#2b2118';

function Ears({ species, body, dark, inner }: { species: MascotSpecies; body: string; dark: string; inner: string }) {
  switch (species) {
    case 'fox':
      return (<g>
        <path className="mascot-ear-l" d="M34 36 L30 8 L54 26 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M36 32 L34 15 L48 26 Z" fill={INK} opacity=".75" />
        <path d="M86 36 L90 8 L66 26 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M84 32 L86 15 L72 26 Z" fill={INK} opacity=".75" />
      </g>);
    case 'cat':
      return (<g>
        <path className="mascot-ear-l" d="M33 34 L34 10 L54 26 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M37 30 L38 17 L48 26 Z" fill={inner} />
        <path d="M87 34 L86 10 L66 26 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M83 30 L82 17 L72 26 Z" fill={inner} />
      </g>);
    case 'bunny':
      return (<g>
        <ellipse className="mascot-ear-l" cx="46" cy="10" rx="7" ry="20" fill={body} stroke={dark} strokeWidth="1.5" transform="rotate(-10 46 22)" />
        <ellipse cx="46" cy="11" rx="3.5" ry="14" fill={inner} transform="rotate(-10 46 22)" />
        <ellipse cx="74" cy="10" rx="7" ry="20" fill={body} stroke={dark} strokeWidth="1.5" transform="rotate(10 74 22)" />
        <ellipse cx="74" cy="11" rx="3.5" ry="14" fill={inner} transform="rotate(10 74 22)" />
      </g>);
    case 'panda':
      return (<g>
        <circle className="mascot-ear-l" cx="37" cy="26" r="10" fill={INK} />
        <circle cx="83" cy="26" r="10" fill={INK} />
      </g>);
    case 'owl':
    default:
      return (<g>
        <path className="mascot-ear-l" d="M36 32 L32 14 L50 26 Z" fill={dark} />
        <path d="M84 32 L88 14 L70 26 Z" fill={dark} />
      </g>);
  }
}

function Eyes({ mood, species }: { mood: MascotMood; species: MascotSpecies }) {
  const big = species === 'owl';
  if (mood === 'cheer') {
    return (<g fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round">
      <path d="M42 50 Q48 43 54 50" /><path d="M66 50 Q72 43 78 50" />
    </g>);
  }
  if (mood === 'sleepy') {
    return (<g fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round">
      <path d="M42 50 Q48 54 54 50" /><path d="M66 50 Q72 54 78 50" />
    </g>);
  }
  const r = big ? 6.5 : 4.4;
  return (<g>
    {big && (<g><circle cx="48" cy="49" r="11" fill="#fff" /><circle cx="72" cy="49" r="11" fill="#fff" /></g>)}
    <g className="mascot-blink">
      <circle cx="48" cy="49" r={r} fill={INK} />
      <circle cx="72" cy="49" r={r} fill={INK} />
      <circle cx={48 + r * 0.35} cy={49 - r * 0.4} r={r * 0.32} fill="#fff" />
      <circle cx={72 + r * 0.35} cy={49 - r * 0.4} r={r * 0.32} fill="#fff" />
    </g>
    {mood === 'focus' && (<g stroke={INK} strokeWidth="2.4" strokeLinecap="round">
      <path d="M41 39 L54 42" /><path d="M79 39 L66 42" />
    </g>)}
  </g>);
}

function Mouth({ mood, species }: { mood: MascotMood; species: MascotSpecies }) {
  if (species === 'owl') {
    return <path d="M56 58 L64 58 L60 66 Z" fill="#f59e0b" stroke="#b45309" strokeWidth="1" strokeLinejoin="round" />;
  }
  const nose = <ellipse cx="60" cy="58" rx="3.6" ry="2.6" fill={INK} />;
  if (mood === 'cheer') return (<g>{nose}<path d="M54 62 Q60 71 66 62 Z" fill="#7f1d1d" stroke={INK} strokeWidth="1.5" strokeLinejoin="round" /></g>);
  if (mood === 'calm' || mood === 'sleepy') return (<g>{nose}<path d="M56 63 Q60 65.5 64 63" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" /></g>);
  if (mood === 'focus') return (<g>{nose}<path d="M56 64 L64 64" stroke={INK} strokeWidth="2" strokeLinecap="round" /></g>);
  return (<g>{nose}<path d="M53 62 Q56.5 66 60 62 Q63.5 66 67 62" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" /></g>);
}

function Accessory({ look }: { look: MascotLook; color?: string }) {
  switch (look) {
    case 'scarf':
      return (<g>
        <path d="M36 76 Q60 86 84 76 L84 83 Q60 93 36 83 Z" fill="#dc2626" />
        <path d="M72 82 L78 100 L70 100 L66 84 Z" fill="#b91c1c" />
      </g>);
    case 'cap':
      return (<g>
        <path d="M36 30 Q60 4 84 30 Z" fill="#2563eb" />
        <path d="M60 28 Q84 22 98 30 Q84 34 60 31 Z" fill="#1d4ed8" />
        <circle cx="60" cy="14" r="2.5" fill="#1e3a8a" />
      </g>);
    case 'glasses':
      return (<g fill="none" stroke={INK} strokeWidth="2.2">
        <circle cx="48" cy="49" r="9" /><circle cx="72" cy="49" r="9" /><path d="M57 49 L63 49" />
      </g>);
    case 'flower':
      return (<g transform="translate(84 28)">
        {[0, 72, 144, 216, 288].map(a => <ellipse key={a} cx="0" cy="-6" rx="4" ry="6" fill="#f9a8d4" transform={'rotate(' + a + ')'} />)}
        <circle r="3.5" fill="#facc15" />
      </g>);
    case 'headphones':
      return (<g>
        <path d="M30 50 Q30 14 60 14 Q90 14 90 50" fill="none" stroke="#334155" strokeWidth="5" strokeLinecap="round" />
        <rect x="24" y="44" width="11" height="18" rx="5" fill="#475569" />
        <rect x="85" y="44" width="11" height="18" rx="5" fill="#475569" />
      </g>);
    case 'bowtie':
      return (<g>
        <path d="M60 80 L46 73 L46 87 Z" fill="#7c3aed" /><path d="M60 80 L74 73 L74 87 Z" fill="#7c3aed" />
        <circle cx="60" cy="80" r="3.2" fill="#5b21b6" />
      </g>);
    case 'crown':
      return (<g>
        <path d="M44 24 L46 8 L54 17 L60 5 L66 17 L74 8 L76 24 Z" fill="#facc15" stroke="#ca8a04" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="60" cy="16" r="2" fill="#ef4444" />
      </g>);
    default:
      return null;
  }
}

/** Planora: an original SVG animal mascot animated with CSS. */
export const Mascot: React.FC<MascotProps> = ({ config, size = 72, mood, className = '', title }) => {
  const c = { ...DEFAULT_MASCOT, ...(config || {}) } as MascotConfig;
  const m: MascotMood = mood || c.mood;
  const species = c.species;
  const body = species === 'panda' ? '#f8fafc' : c.color;
  const dark = species === 'panda' ? INK : shade(c.color, -0.28);
  const belly = species === 'panda' ? c.color : shade(c.color, 0.72);
  const inner = shade(c.color, 0.5);
  return (
    <span className={'mascot mascot-' + m + ' ' + className} style={{ width: size, height: size }} role="img" aria-label={title || c.name}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
        <ellipse cx="60" cy="114" rx="30" ry="4" fill="currentColor" opacity=".08" />
        <g className="mascot-bob">
          {/* tail */}
          {species === 'fox' && (<g className="mascot-tail">
            <path d="M80 100 Q112 96 106 66 Q100 82 84 86 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M106 66 Q108 76 101 82 Q99 72 106 66 Z" fill="#fff" />
          </g>)}
          {species === 'cat' && (<path className="mascot-tail" d="M80 102 Q104 100 100 76" fill="none" stroke={dark} strokeWidth="6" strokeLinecap="round" />)}
          {species === 'bunny' && (<circle className="mascot-tail" cx="86" cy="100" r="7" fill="#fff" stroke={dark} strokeWidth="1.2" />)}
          {/* body */}
          <path d="M34 112 Q28 78 60 74 Q92 78 86 112 Z" fill={body} stroke={dark} strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M46 112 Q44 88 60 86 Q76 88 74 112 Z" fill={belly} opacity=".95" />
          {species === 'owl' && (<g fill={dark} opacity=".85">
            <path d="M34 90 Q24 98 32 110 Q38 100 40 92 Z" /><path d="M86 90 Q96 98 88 110 Q82 100 80 92 Z" />
          </g>)}
          {species === 'panda' && (<g fill={INK}>
            <ellipse cx="38" cy="96" rx="7" ry="11" /><ellipse cx="82" cy="96" rx="7" ry="11" />
          </g>)}
          <ellipse cx="48" cy="112" rx="8" ry="3.5" fill={species === 'panda' ? INK : dark} />
          <ellipse cx="72" cy="112" rx="8" ry="3.5" fill={species === 'panda' ? INK : dark} />
          {/* head */}
          <Ears species={species} body={body} dark={dark} inner={inner} />
          <ellipse cx="60" cy="50" rx="30" ry="27" fill={body} stroke={dark} strokeWidth="1.5" />
          {species === 'fox' && <path d="M36 56 Q48 50 60 60 Q72 50 84 56 Q78 76 60 76 Q42 76 36 56 Z" fill="#fff" />}
          {species === 'cat' && <ellipse cx="60" cy="62" rx="12" ry="8" fill={belly} />}
          {species === 'bunny' && <ellipse cx="60" cy="62" rx="11" ry="8" fill="#fff" />}
          {species === 'panda' && (<g fill={INK}>
            <ellipse cx="47" cy="50" rx="8" ry="10" transform="rotate(-20 47 50)" /><ellipse cx="73" cy="50" rx="8" ry="10" transform="rotate(20 73 50)" />
          </g>)}
          {species === 'owl' && <path d="M60 30 Q66 38 60 42 Q54 38 60 30 Z" fill={dark} opacity=".6" />}
          <g style={species === 'panda' ? { filter: 'invert(1)' } : undefined}>
            <Eyes mood={m} species={species} />
          </g>
          <Mouth mood={m} species={species} />
          {species === 'cat' && (<g stroke={INK} strokeWidth="1" opacity=".55" strokeLinecap="round">
            <path d="M40 60 L28 58" /><path d="M40 64 L28 66" /><path d="M80 60 L92 58" /><path d="M80 64 L92 66" />
          </g>)}
          <circle cx="40" cy="62" r="4" fill="#fb7185" opacity=".35" />
          <circle cx="80" cy="62" r="4" fill="#fb7185" opacity=".35" />
          <Accessory look={c.look} color={c.color} />
        </g>
      </svg>
    </span>
  );
};

export default Mascot;
