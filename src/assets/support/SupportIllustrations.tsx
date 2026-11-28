import React from 'react';
import Mascot from '@/components/mascot/MascotFigure';
import './supportIllustrations.css';

/**
 * Illustrations for the Support centre. Flat SVG drawings of the app's own UI
 * (boards, timers, widgets…) coloured only with theme variables, so they follow
 * light/dark mode and the user's accent automatically.
 */

export type IllustrationKey =
  | 'welcome' | 'dashboard' | 'kanban' | 'taskDetail' | 'notes' | 'projects' | 'calendar'
  | 'deepFocus' | 'mascot' | 'streak' | 'referrals' | 'creator' | 'plans' | 'codes'
  | 'integrations' | 'security' | 'organizations' | 'ai' | 'support';

const W = 320;
const H = 200;

interface FrameProps { label: string; children: React.ReactNode; className?: string }
const Frame: React.FC<FrameProps> = ({ label, children, className = '' }) => (
  <svg viewBox={'0 0 ' + W + ' ' + H} className={'si-svg ' + className} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
    <rect className="si-bg" x="0" y="0" width={W} height={H} rx="18" />
    <g opacity="0.6">
      {Array.from({ length: 9 }).map((_, i) => <circle key={'d' + i} className="si-line-soft" cx={20 + i * 36} cy={186} r="1.6" />)}
    </g>
    {children}
  </svg>
);

/** A rounded bar used as a placeholder line of text. */
const L: React.FC<{ x: number; y: number; w: number; h?: number; c?: string }> = ({ x, y, w, h = 5, c = 'si-line' }) => (
  <rect className={c} x={x} y={y} width={w} height={h} rx={h / 2} />
);

/** App window with a title bar. */
const Win: React.FC<{ x: number; y: number; w: number; h: number; children?: React.ReactNode; title?: boolean }> = ({ x, y, w, h, children, title = true }) => (
  <g className="si-shadow">
    <rect className="si-card" x={x} y={y} width={w} height={h} rx="12" />
    {title && (
      <>
        <path className="si-chrome" d={'M' + (x + 12) + ' ' + y + 'h' + (w - 24) + 'a12 12 0 0 1 12 12v8h-' + w + 'v-8a12 12 0 0 1 12-12z'} />
        <circle className="si-red" cx={x + 12} cy={y + 10} r="2.6" />
        <circle className="si-yellow" cx={x + 20} cy={y + 10} r="2.6" />
        <circle className="si-green" cx={x + 28} cy={y + 10} r="2.6" />
      </>
    )}
    {children}
  </g>
);

const Check: React.FC<{ x: number; y: number; done?: boolean; c?: string }> = ({ x, y, done, c = 'si-green' }) => (
  <g>
    <rect className={done ? c : 'si-card'} x={x} y={y} width="9" height="9" rx="2.5" />
    {done && <path d={'M' + (x + 2) + ' ' + (y + 4.6) + 'l2.2 2.2 3.4-4'} stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
  </g>
);

const MiniTask: React.FC<{ x: number; y: number; w: number; tone: string; done?: boolean; lines?: number }> = ({ x, y, w, tone, done, lines = 1 }) => (
  <g>
    <rect className="si-card" x={x} y={y} width={w} height={16 + lines * 7} rx="6" />
    <rect className={tone} x={x + 6} y={y + 6} width="16" height="4" rx="2" />
    <L x={x + 6} y={y + 14} w={w - 16} h={4} c={done ? 'si-line-soft' : 'si-line'} />
    {lines > 1 && <L x={x + 6} y={y + 21} w={(w - 16) * 0.6} h={4} c="si-line-soft" />}
    {done && <Check x={x + w - 15} y={y + 4} done />}
  </g>
);

const Kanban: React.FC = () => (
  <Frame label="Kanban board with To Do, In Progress and Done columns">
    <Win x={22} y={20} w={276} h={160}>
      <L x={36} y={38} w={70} h={7} c="si-ink" />
      <rect className="si-primary" x={242} y={34} width={42} height={14} rx="7" />
      <L x={250} y={39} w={26} h={4} c="si-on-primary" />
      {[0, 1, 2].map(i => {
        const cx = 34 + i * 88;
        const tone = ['si-blue-soft', 'si-orange-soft', 'si-green-soft'][i];
        const dot = ['si-blue', 'si-orange', 'si-green'][i];
        return (
          <g key={i}>
            <rect className="si-col" x={cx} y={56} width={80} height={114} rx="9" />
            <circle className={dot} cx={cx + 10} cy={66} r="3" />
            <L x={cx + 17} y={63.5} w={34} h={5} c="si-ink" />
            <rect className={tone} x={cx + 60} y={61} width={14} height={10} rx="5" />
          </g>
        );
      })}
      <MiniTask x={40} y={76} w={68} tone="si-red" lines={2} />
      <MiniTask x={40} y={109} w={68} tone="si-yellow" />
      <MiniTask x={40} y={135} w={68} tone="si-blue" />
      <g className="si-float">
        <MiniTask x={128} y={76} w={68} tone="si-orange" lines={2} />
      </g>
      <MiniTask x={128} y={109} w={68} tone="si-purple" />
      <MiniTask x={216} y={76} w={68} tone="si-green" done />
      <MiniTask x={216} y={102} w={68} tone="si-blue" done />
      <path className="si-muted-stroke" d="M112 92 q8 -14 14 -4" strokeWidth="1.5" strokeDasharray="3 3" />
    </Win>
  </Frame>
);

const TaskDetail: React.FC = () => (
  <Frame label="Task detail with sub-tasks, checklist and progress">
    <Win x={46} y={16} w={228} h={168}>
      <rect className="si-red-soft" x={60} y={34} width={40} height={11} rx="5.5" />
      <L x={66} y={38} w={28} h={3.5} c="si-red" />
      <rect className="si-blue-soft" x={104} y={34} width={46} height={11} rx="5.5" />
      <L x={110} y={38} w={34} h={3.5} c="si-blue" />
      <L x={60} y={53} w={150} h={8} c="si-ink" />
      <L x={60} y={67} w={190} h={4} />
      <L x={60} y={75} w={130} h={4} />
      <text className="si-text-muted" x={60} y={96} fontSize="8">SUB-TASKS 2/3</text>
      <rect className="si-line-soft" x={140} y={91} width={110} height={5} rx="2.5" />
      <rect className="si-green" x={140} y={91} width={73} height={5} rx="2.5" />
      {[0, 1, 2].map(i => (
        <g key={i}>
          <Check x={60} y={104 + i * 15} done={i < 2} />
          <L x={76} y={106 + i * 15} w={[110, 84, 120][i]} h={5} c={i < 2 ? 'si-line-soft' : 'si-line'} />
        </g>
      ))}
      <rect className="si-primary" x={60} y={152} width={92} height={20} rx="10" />
      <circle className="si-on-primary" cx={73} cy={162} r="5" opacity="0.9" />
      <L x={82} y={160} w={60} h={4} c="si-on-primary" />
      <rect className="si-card" x={158} y={152} width={92} height={20} rx="10" />
      <L x={170} y={160} w={68} h={4} />
    </Win>
    <g className="si-float">
      <rect className="si-card si-shadow" x={232} y={118} width={70} height={32} rx="10" />
      <text className="si-text" x={244} y={138} fontSize="12">+5 XP</text>
      <circle className="si-yellow" cx={290} cy={134} r="5" />
    </g>
  </Frame>
);

const Notes: React.FC = () => {
  const cards: Array<[number, number, number, string]> = [
    [24, 24, 84, 'si-yellow-soft'], [116, 24, 60, 'si-blue-soft'], [208, 24, 96, 'si-pink-soft'],
    [24, 116, 60, 'si-green-soft'], [116, 92, 92, 'si-purple-soft'], [208, 128, 48, 'si-orange-soft'],
  ];
  return (
    <Frame label="Notes in a colourful masonry grid with tags and a pinned note">
      {cards.map(([x, y, h, tone], i) => (
        <g key={i} className="si-shadow">
          <rect className="si-card" x={x} y={y} width={88} height={h} rx="10" />
          <rect className={tone} x={x} y={y} width={88} height={h} rx="10" />
          <L x={x + 10} y={y + 12} w={52} h={6} c="si-ink" />
          {Array.from({ length: Math.max(1, Math.floor((h - 34) / 10)) }).map((_, j) => (
            <L key={j} x={x + 10} y={y + 26 + j * 10} w={[64, 56, 68, 40, 60, 50][j % 6]} h={4} />
          ))}
          {i === 0 && (
            <g>
              <circle className="si-red" cx={x + 76} cy={y + 14} r="5" />
              <rect className="si-red" x={x + 75} y={y + 17} width="2" height="7" rx="1" />
            </g>
          )}
          {(i === 1 || i === 4) && (
            <g>
              <rect className="si-card" x={x + 10} y={y + h - 16} width={30} height={9} rx="4.5" />
              <L x={x + 15} y={y + h - 13.5} w={20} h={4} c={i === 1 ? 'si-blue' : 'si-purple'} />
            </g>
          )}
          {i === 4 && (
            <g>
              <rect className="si-green" x={x + 50} y={y + h - 17} width={30} height={11} rx="5.5" />
              <path d={'M' + (x + 56) + ' ' + (y + h - 11.5) + 'l2.5 2.5 4-4.5'} stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              <L x={x + 66} y={y + h - 13} w={10} h={3.5} c="si-on-primary" />
            </g>
          )}
        </g>
      ))}
    </Frame>
  );
};

const Avatar: React.FC<{ cx: number; cy: number; r?: number; c: string }> = ({ cx, cy, r = 9, c }) => (
  <g>
    <circle className={c} cx={cx} cy={cy} r={r} />
    <circle cx={cx} cy={cy - r * 0.25} r={r * 0.36} fill="#fff" opacity="0.9" />
    <path d={'M' + (cx - r * 0.6) + ' ' + (cy + r * 0.6) + 'a' + r * 0.6 + ' ' + r * 0.5 + ' 0 0 1 ' + r * 1.2 + ' 0'} fill="#fff" opacity="0.9" />
  </g>
);

const Projects: React.FC = () => (
  <Frame label="Shared project board with team members and an invite code">
    <Win x={22} y={28} w={190} h={146}>
      <L x={36} y={46} w={80} h={7} c="si-ink" />
      <g>
        <Avatar cx={162} cy={49} r={7} c="si-blue" />
        <Avatar cx={174} cy={49} r={7} c="si-pink" />
        <Avatar cx={186} cy={49} r={7} c="si-green" />
      </g>
      {[0, 1].map(i => (
        <g key={i}>
          <rect className="si-col" x={34 + i * 88} y={64} width={80} height={98} rx="9" />
          <L x={44 + i * 88} y={72} w={36} h={5} c="si-ink" />
        </g>
      ))}
      <MiniTask x={40} y={84} w={68} tone="si-orange" lines={2} />
      <MiniTask x={40} y={117} w={68} tone="si-blue" />
      <MiniTask x={128} y={84} w={68} tone="si-purple" />
      <Avatar cx={102} cy={135} r={5} c="si-pink" />
    </Win>
    <g className="si-float">
      <rect className="si-card si-shadow" x={196} y={58} width={106} height={70} rx="12" />
      <text className="si-text-muted" x={208} y={76} fontSize="8">INVITE CODE</text>
      <rect className="si-blue-soft" x={208} y={83} width={82} height={22} rx="7" />
      <text className="si-text" x={216} y={98} fontSize="11" letterSpacing="2">PX7-K2Q</text>
      <L x={208} y={113} w={50} h={4} c="si-line-soft" />
    </g>
    <Avatar cx={262} cy={152} r={12} c="si-orange" />
    <path className="si-muted-stroke" d="M250 146 q-18 -6 -30 -2" strokeWidth="1.5" strokeDasharray="3 3" />
  </Frame>
);

const Calendar: React.FC = () => (
  <Frame label="Week calendar with scheduled task blocks">
    <Win x={22} y={20} w={276} h={160}>
      <L x={36} y={38} w={60} h={7} c="si-ink" />
      {['Day', 'Week', 'Month'].map((t, i) => (
        <g key={t}>
          <rect className={i === 1 ? 'si-primary' : 'si-chrome'} x={196 + i * 30} y={34} width={28} height={13} rx="6.5" />
          <text className={i === 1 ? 'si-text-white' : 'si-text-muted'} x={210 + i * 30} y={43.5} fontSize="6.5" textAnchor="middle" style={i === 1 ? { fill: 'hsl(var(--primary-foreground))' } : undefined}>{t}</text>
        </g>
      ))}
      {Array.from({ length: 7 }).map((_, d) => (
        <g key={d}>
          <text className="si-text-muted" x={58 + d * 34} y={64} fontSize="7" textAnchor="middle">{['M', 'T', 'W', 'T', 'F', 'S', 'S'][d]}</text>
          <line className="si-grid" x1={41 + d * 34} y1={70} x2={41 + d * 34} y2={170} />
        </g>
      ))}
      {[0, 1, 2, 3].map(r => <line key={r} className="si-grid" x1={36} y1={74 + r * 25} x2={284} y2={74 + r * 25} />)}
      <rect className="si-blue-soft" x={44} y={78} width={28} height={30} rx="5" /><rect className="si-blue" x={44} y={78} width={3} height={30} rx="1.5" />
      <rect className="si-orange-soft" x={78} y={102} width={28} height={40} rx="5" /><rect className="si-orange" x={78} y={102} width={3} height={40} rx="1.5" />
      <rect className="si-red-soft" x={146} y={80} width={28} height={22} rx="5" /><rect className="si-red" x={146} y={80} width={3} height={22} rx="1.5" />
      <rect className="si-green-soft" x={180} y={120} width={28} height={36} rx="5" /><rect className="si-green" x={180} y={120} width={3} height={36} rx="1.5" />
      <g className="si-float">
        <rect className="si-purple-soft" x={112} y={128} width={28} height={30} rx="5" /><rect className="si-purple" x={112} y={128} width={3} height={30} rx="1.5" />
      </g>
      <rect className="si-red" x={36} y={113} width={248} height={1.5} />
      <circle className="si-red" cx={38} cy={113.7} r="3" />
    </Win>
  </Frame>
);

const DeepFocus: React.FC = () => {
  const r = 50;
  const circ = 2 * Math.PI * r;
  return (
    <Frame label="Deep Focus timer with the mascot keeping you company">
      <rect className="si-card si-shadow" x={40} y={16} width={240} height={168} rx="16" />
      <L x={108} y={30} w={104} h={6} c="si-ink" />
      <circle className="si-line-soft" cx={160} cy={102} r={r} fill="none" strokeWidth="9" style={{ stroke: 'hsl(var(--muted-foreground) / 0.16)', fill: 'none' }} />
      <circle cx={160} cy={102} r={r} fill="none" strokeWidth="9" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * 0.32} transform="rotate(-90 160 102)" style={{ stroke: 'hsl(var(--label-purple))' }} />
      <text className="si-text" x={160} y={106} fontSize="21" textAnchor="middle">17:04</text>
      <text className="si-text-muted" x={160} y={120} fontSize="7.5" textAnchor="middle">+17 XP so far</text>
      <circle className="si-primary" cx={160} cy={168} r="0" />
      <g>
        <circle className="si-chrome" cx={132} cy={168} r="9" />
        <rect className="si-ink" x={128.5} y={164} width="2.5" height="8" rx="1" /><rect className="si-ink" x={133} y={164} width="2.5" height="8" rx="1" />
        <circle className="si-primary" cx={160} cy={168} r="11" />
        <path d="M157 162.5 l8 5.5 -8 5.5z" style={{ fill: 'hsl(var(--primary-foreground))' }} />
        <circle className="si-chrome" cx={188} cy={168} r="9" />
        <rect className="si-ink" x={184} y={164} width="8" height="8" rx="1.5" />
      </g>
      <rect className="si-green-soft" x={226} y={30} width={44} height={14} rx="7" />
      <text x={248} y={40} fontSize="7" textAnchor="middle" className="si-text" style={{ fill: 'hsl(var(--label-green))' }}>+10 bonus</text>
    </Frame>
  );
};

const Dashboard: React.FC = () => (
  <Frame label="Dashboard made of widgets you can add, resize and rearrange">
    <Win x={18} y={14} w={284} h={172}>
      <L x={32} y={32} w={80} h={7} c="si-ink" />
      <rect className="si-chrome" x={220} y={28} width={68} height={14} rx="7" />
      <L x={230} y={33} w={48} h={4} />
      {/* Widget 1: progress ring */}
      <rect className="si-col" x={30} y={50} width={84} height={62} rx="10" />
      <circle cx={56} cy={81} r={15} strokeWidth="6" style={{ stroke: 'hsl(var(--muted-foreground) / 0.18)', fill: 'none' }} />
      <circle cx={56} cy={81} r={15} strokeWidth="6" strokeLinecap="round" strokeDasharray={94} strokeDashoffset={30} transform="rotate(-90 56 81)" style={{ stroke: 'hsl(var(--label-green))', fill: 'none' }} />
      <L x={78} y={74} w={28} h={6} c="si-ink" /><L x={78} y={85} w={22} h={4} />
      {/* Widget 2: bar chart */}
      <rect className="si-col" x={122} y={50} width={168} height={62} rx="10" />
      <L x={132} y={58} w={50} h={5} c="si-ink" />
      {[22, 34, 18, 40, 28, 44, 30, 36, 20, 42].map((h, i) => (
        <rect key={i} className={i === 5 ? 'si-blue' : 'si-blue-soft'} x={134 + i * 15} y={104 - h} width={9} height={h} rx="3" />
      ))}
      {/* Widget 3: list */}
      <rect className="si-col" x={30} y={120} width={130} height={56} rx="10" />
      <L x={40} y={128} w={50} h={5} c="si-ink" />
      {[0, 1, 2].map(i => (
        <g key={i}><Check x={40} y={139 + i * 12} done={i === 0} /><L x={54} y={141 + i * 12} w={[80, 64, 90][i]} h={4} /></g>
      ))}
      {/* Widget 4: streak */}
      <rect className="si-col" x={168} y={120} width={78} height={56} rx="10" />
      <path className="si-orange" d="M186 166 c-10 -4 -10 -16 -2 -24 c0 6 4 8 6 8 c-2 -8 2 -14 8 -18 c-1 8 8 12 8 22 c0 8 -8 14 -20 12z" />
      <text className="si-text" x={210} y={148} fontSize="15">12</text>
      <text className="si-text-muted" x={210} y={160} fontSize="7">days</text>
      {/* empty slot: add a widget */}
      <g className="si-float">
        <rect x={252} y={120} width={38} height={56} rx="10" style={{ fill: 'hsl(var(--label-blue) / 0.08)', stroke: 'hsl(var(--label-blue))', strokeDasharray: '4 3', strokeWidth: 1.2 }} />
        <path d="M271 140 v16 M263 148 h16" strokeWidth="2" strokeLinecap="round" style={{ stroke: 'hsl(var(--label-blue))' }} />
      </g>
    </Win>
  </Frame>
);

const Welcome: React.FC = () => (
  <Frame label="App layout: sidebar navigation, dashboard and your mascot">
    <Win x={18} y={14} w={284} h={172} title={false}>
      <path className="si-chrome" d="M30 14h46v172h-46a12 12 0 0 1 -12 -12v-148a12 12 0 0 1 12 -12z" />
      <rect className="si-primary" x={30} y={26} width={22} height={22} rx="7" />
      {[0, 1, 2, 3, 4, 5, 6].map(i => (
        <g key={i}>
          <rect className={i === 0 ? 'si-card' : 'si-line-soft'} x={28} y={60 + i * 16} width={38} height={10} rx="5" />
          <circle className={i === 0 ? 'si-ink' : 'si-line'} cx={35} cy={65 + i * 16} r="2.5" />
        </g>
      ))}
      <L x={90} y={30} w={110} h={8} c="si-ink" />
      <L x={90} y={44} w={150} h={4} />
      <rect className="si-blue-soft" x={90} y={60} width={98} height={52} rx="10" />
      <L x={100} y={70} w={40} h={5} c="si-blue" />
      <text className="si-text" x={100} y={98} fontSize="18">8</text>
      <L x={118} y={92} w={50} h={4} />
      <rect className="si-purple-soft" x={196} y={60} width={94} height={52} rx="10" />
      <L x={206} y={70} w={40} h={5} c="si-purple" />
      <text className="si-text" x={206} y={98} fontSize="18">45m</text>
      <rect className="si-col" x={90} y={120} width={200} height={54} rx="10" />
      {[0, 1, 2].map(i => (<g key={i}><Check x={100} y={130 + i * 13} done={i === 0} /><L x={114} y={132 + i * 13} w={[120, 90, 140][i]} h={4} /></g>))}
    </Win>
  </Frame>
);

const MascotScene: React.FC<{ streak?: boolean }> = ({ streak }) => (
  <div>
    <Frame label={streak ? 'Daily streak with freezes and best streak' : 'Your mascot with level and XP progress'}>
      <rect className="si-card si-shadow" x={128} y={30} width={170} height={140} rx="16" />
      {!streak ? (
        <>
          <text className="si-text" x={144} y={56} fontSize="13">Level 7</text>
          <text className="si-text-muted" x={144} y={70} fontSize="8">260 XP to level 8</text>
          <rect className="si-line-soft" x={144} y={78} width={138} height={9} rx="4.5" />
          <rect className="si-orange" x={144} y={78} width={86} height={9} rx="4.5" />
          {[['Task done', '+10', 'si-blue'], ['Sub-task', '+5', 'si-purple'], ['Focus 25 min', '+35', 'si-green']].map(([t, v, c], i) => (
            <g key={t}>
              <circle className={c} cx={150} cy={104 + i * 20} r="4" />
              <text className="si-text-muted" x={160} y={107 + i * 20} fontSize="8.5">{t}</text>
              <text className="si-text" x={282} y={107 + i * 20} fontSize="9" textAnchor="end">{v} XP</text>
            </g>
          ))}
        </>
      ) : (
        <>
          <path className="si-orange" d="M152 82 c-12 -5 -12 -20 -2 -30 c0 7 5 10 7 10 c-2 -10 2 -17 10 -22 c-1 10 10 15 10 27 c0 10 -10 17 -25 15z" />
          <text className="si-text" x={186} y={64} fontSize="22">12</text>
          <text className="si-text-muted" x={186} y={78} fontSize="8">day streak</text>
          {Array.from({ length: 7 }).map((_, i) => (
            <g key={i}>
              <rect className={i === 4 ? 'si-blue-soft' : i < 6 ? 'si-orange-soft' : 'si-line-soft'} x={144 + i * 20} y={96} width={16} height={22} rx="6" />
              {i === 4 ? (
                <path d={'M' + (152 + i * 20) + ' 100 v14 M' + (146 + i * 20) + ' 107 h12 M' + (148 + i * 20) + ' 102 l8 10 M' + (156 + i * 20) + ' 102 l-8 10'} strokeWidth="1.4" strokeLinecap="round" style={{ stroke: 'hsl(var(--label-blue))' }} />
              ) : i < 6 ? (
                <circle className="si-orange" cx={152 + i * 20} cy={107} r="3.5" />
              ) : null}
              <text className="si-text-muted" x={152 + i * 20} y={130} fontSize="7" textAnchor="middle">{['M', 'T', 'W', 'T', 'F', 'S', 'S'][i]}</text>
            </g>
          ))}
          <rect className="si-blue-soft" x={144} y={140} width={64} height={18} rx="9" />
          <text x={176} y={152} fontSize="8" textAnchor="middle" className="si-text" style={{ fill: 'hsl(var(--label-blue))' }}>2 freezes</text>
          <rect className="si-yellow-soft" x={214} y={140} width={68} height={18} rx="9" />
          <text x={248} y={152} fontSize="8" textAnchor="middle" className="si-text" style={{ fill: 'hsl(var(--label-yellow))' }}>Best 21</text>
        </>
      )}
      <ellipse className="si-line-soft" cx={72} cy={162} rx={40} ry={7} />
      <foreignObject x={8} y={40} width={128} height={128}>
        <div className="si-float" style={{ width: 128, height: 128 }}>
          <Mascot size={128} title="Mascot" />
        </div>
      </foreignObject>
    </Frame>
  </div>
);

const Gift: React.FC<{ x: number; y: number; s?: number }> = ({ x, y, s = 1 }) => (
  <g transform={'translate(' + x + ' ' + y + ') scale(' + s + ')'}>
    <rect className="si-pink" x={0} y={14} width={48} height={36} rx="6" />
    <rect className="si-pink" x={-4} y={4} width={56} height={14} rx="5" style={{ filter: 'brightness(1.08)' }} />
    <rect x={20} y={4} width={8} height={46} fill="#fff" opacity="0.85" />
    <path d="M24 4 c-6 -10 -18 -8 -14 0z M24 4 c6 -10 18 -8 14 0z" fill="#fff" opacity="0.9" />
  </g>
);

const Referrals: React.FC = () => (
  <Frame label="Referral program: friends get 10% off, you earn credits to redeem for free plan time">
    <Avatar cx={58} cy={70} r={22} c="si-blue" />
    <text className="si-text-muted" x={58} y={108} fontSize="8" textAnchor="middle">You</text>
    <path className="si-muted-stroke" d="M86 70 C120 40, 160 40, 196 70" strokeWidth="1.8" strokeDasharray="4 4" />
    <rect className="si-card si-shadow" x={104} y={30} width={76} height={22} rx="11" />
    <text className="si-text" x={142} y={45} fontSize="9" textAnchor="middle">10% off</text>
    <Avatar cx={224} cy={70} r={22} c="si-green" />
    <text className="si-text-muted" x={224} y={108} fontSize="8" textAnchor="middle">Friend</text>
    <path className="si-muted-stroke" d="M196 84 C160 118, 120 118, 86 84" strokeWidth="1.8" strokeDasharray="4 4" />
    <g className="si-float">
      <rect className="si-card si-shadow" x={102} y={100} width={80} height={24} rx="12" />
      <circle className="si-yellow" cx={118} cy={112} r="6" />
      <text className="si-text" x={128} y={115.5} fontSize="9">+10 credits</text>
    </g>
    <rect className="si-card si-shadow" x={30} y={134} width={260} height={40} rx="12" />
    {[['20', '7 days Premium'], ['50', '1 month Premium'], ['100', '1 month Pro']].map(([c, t], i) => (
      <g key={c}>
        <rect className={['si-blue-soft', 'si-purple-soft', 'si-orange-soft'][i]} x={38 + i * 84} y={141} width={78} height={26} rx="8" />
        <text className="si-text" x={46 + i * 84} y={152} fontSize="8.5">{c} credits</text>
        <text className="si-text-muted" x={46 + i * 84} y={162} fontSize="6.5">{t}</text>
      </g>
    ))}
    <Gift x={262} y={18} s={0.7} />
  </Frame>
);

const Creator: React.FC = () => (
  <Frame label="Creator dashboard with link clicks, sign-ups and earnings">
    <Win x={22} y={20} w={276} h={160}>
      <L x={36} y={38} w={90} h={7} c="si-ink" />
      <rect className="si-green-soft" x={226} y={33} width={60} height={15} rx="7.5" />
      <text x={256} y={43.5} fontSize="7.5" textAnchor="middle" className="si-text" style={{ fill: 'hsl(var(--label-green))' }}>10% · 12 mo</text>
      {[['Clicks', '1,284', 'si-blue'], ['Sign-ups', '96', 'si-purple'], ['Earned', '$212', 'si-green']].map(([t, v, c], i) => (
        <g key={t}>
          <rect className="si-col" x={34 + i * 86} y={56} width={78} height={44} rx="9" />
          <circle className={c} cx={46 + i * 86} cy={68} r="4" />
          <text className="si-text-muted" x={54 + i * 86} y={71} fontSize="7.5">{t}</text>
          <text className="si-text" x={44 + i * 86} y={91} fontSize="14">{v}</text>
        </g>
      ))}
      <rect className="si-col" x={34} y={108} width={250} height={62} rx="9" />
      <path d="M44 160 L72 150 L100 154 L128 138 L156 142 L184 126 L212 130 L240 116 L272 120" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: 'hsl(var(--label-green))', fill: 'none' }} />
      <path d="M44 160 L72 150 L100 154 L128 138 L156 142 L184 126 L212 130 L240 116 L272 120 V166 H44z" style={{ fill: 'hsl(var(--label-green) / 0.12)' }} />
    </Win>
  </Frame>
);

const Plans: React.FC = () => {
  const plans: Array<[string, string, string, string]> = [
    ['Free', '$0', '', 'si-line-soft'],
    ['Premium', '$4.99', '/mo', 'si-blue'],
    ['Pro', '$7.99', '/mo', 'si-purple'],
  ];
  return (
    <Frame label="Free, Premium and Pro plans side by side">
      {plans.map(([n, p, per, c], i) => {
        const x = 24 + i * 96;
        const hi = i === 2;
        return (
          <g key={n} className={hi ? 'si-float' : undefined}>
            <rect className="si-card si-shadow" x={x} y={hi ? 18 : 30} width={84} height={hi ? 158 : 146} rx="14" style={hi ? { stroke: 'hsl(var(--label-purple))', strokeWidth: 1.8 } : undefined} />
            <rect className={c} x={x + 12} y={(hi ? 18 : 30) + 14} width={24} height={6} rx="3" />
            <text className="si-text" x={x + 12} y={(hi ? 18 : 30) + 38} fontSize="11">{n}</text>
            <text className="si-text" x={x + 12} y={(hi ? 18 : 30) + 60} fontSize="16">{p}<tspan className="si-text-muted" fontSize="7">{per}</tspan></text>
            {[0, 1, 2, 3].map(j => (
              <g key={j}>
                <circle className={i === 0 && j > 1 ? 'si-line-soft' : 'si-green'} cx={x + 15} cy={(hi ? 18 : 30) + 76 + j * 13} r="3" />
                <L x={x + 22} y={(hi ? 18 : 30) + 74 + j * 13} w={[48, 40, 52, 36][j]} h={4} c={i === 0 && j > 1 ? 'si-line-soft' : 'si-line'} />
              </g>
            ))}
            <rect className={hi ? 'si-primary' : 'si-chrome'} x={x + 12} y={(hi ? 18 : 30) + (hi ? 134 : 122)} width={60} height={14} rx="7" />
          </g>
        );
      })}
    </Frame>
  );
};

const Codes: React.FC = () => (
  <Frame label="Applying a discount code at checkout">
    <Win x={46} y={20} w={228} h={160}>
      <L x={62} y={40} w={80} h={7} c="si-ink" />
      <rect className="si-chrome" x={62} y={56} width={196} height={18} rx="9" />
      <rect className="si-primary" x={86} y={59} width={84} height={12} rx="6" />
      <text x={128} y={68} fontSize="7" textAnchor="middle" style={{ fill: 'hsl(var(--primary-foreground))', fontWeight: 700 }}>Yearly · save 33%</text>
      <text className="si-text-muted" x={196} y={68} fontSize="7" textAnchor="middle">Monthly</text>
      <rect className="si-card" x={62} y={84} width={140} height={22} rx="8" style={{ stroke: 'hsl(var(--label-green))' }} />
      <text className="si-text" x={72} y={98.5} fontSize="9" letterSpacing="1.5">FRIEND10</text>
      <rect className="si-primary" x={208} y={84} width={50} height={22} rx="8" />
      <text x={233} y={98.5} fontSize="8" textAnchor="middle" style={{ fill: 'hsl(var(--primary-foreground))', fontWeight: 700 }}>Apply</text>
      <circle className="si-green" cx={192} cy={95} r="5" />
      <path d="M189.5 95 l2 2 3 -3.5" stroke="#fff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      {[['Pro yearly', '$64.99'], ['Code FRIEND10', '-$6.50']].map(([a, b], i) => (
        <g key={a}>
          <text className="si-text-muted" x={62} y={126 + i * 14} fontSize="8">{a}</text>
          <text className={i === 1 ? 'si-text' : 'si-text-muted'} x={258} y={126 + i * 14} fontSize="8" textAnchor="end" style={i === 1 ? { fill: 'hsl(var(--label-green))' } : undefined}>{b}</text>
        </g>
      ))}
      <line className="si-grid" x1={62} y1={148} x2={258} y2={148} />
      <text className="si-text" x={62} y={164} fontSize="10">Total today</text>
      <text className="si-text" x={258} y={164} fontSize="11" textAnchor="end">$58.49</text>
    </Win>
  </Frame>
);

const Integrations: React.FC = () => (
  <Frame label="Import from Trello and ClickUp and sync with Google Calendar">
    {[['Trello', 'si-blue', 40], ['ClickUp', 'si-purple', 88], ['Google Calendar', 'si-green', 136]].map(([n, c, y]) => (
      <g key={n as string} className="si-shadow">
        <rect className="si-card" x={22} y={(y as number) - 16} width={104} height={34} rx="10" />
        <rect className={c as string} x={30} y={(y as number) - 8} width={18} height={18} rx="5" />
        {n === 'Trello' && <g><rect x={34} y={(y as number) - 4} width={4} height={10} rx="1" fill="#fff" /><rect x={40} y={(y as number) - 4} width={4} height={6} rx="1" fill="#fff" /></g>}
        {n === 'ClickUp' && <path d={'M33 ' + ((y as number) + 5) + ' l6 -6 6 6'} stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
        {n === 'Google Calendar' && <text x={39} y={(y as number) + 5} fontSize="9" textAnchor="middle" fill="#fff" fontWeight="800">31</text>}
        <text className="si-text" x={54} y={(y as number) + 4} fontSize={n === 'Google Calendar' ? 7.5 : 9}>{n}</text>
      </g>
    ))}
    <path className="si-blue-stroke" d="M128 40 C160 40, 168 88, 196 92" strokeWidth="1.8" strokeDasharray="4 4" />
    <path className="si-purple-stroke" d="M128 88 C160 88, 168 96, 196 96" strokeWidth="1.8" strokeDasharray="4 4" />
    <path className="si-green-stroke" d="M128 136 C160 136, 168 104, 196 100" strokeWidth="1.8" strokeDasharray="4 4" />
    <path className="si-green-stroke" d="M196 108 C170 116, 166 134, 132 142" strokeWidth="1.8" />
    <Win x={196} y={46} w={104} h={104}>
      <rect className="si-col" x={204} y={72} width={40} height={68} rx="7" />
      <rect className="si-col" x={250} y={72} width={42} height={68} rx="7" />
      <MiniTask x={207} y={78} w={34} tone="si-blue" />
      <MiniTask x={207} y={104} w={34} tone="si-purple" />
      <MiniTask x={253} y={78} w={36} tone="si-green" />
    </Win>
    <g className="si-spin" style={{ transformOrigin: '248px 162px' }}>
      <circle className="si-card" cx={248} cy={170} r="10" />
      <path d="M243 168 a5 5 0 0 1 9 -2 M253 172 a5 5 0 0 1 -9 2" strokeWidth="1.6" strokeLinecap="round" style={{ stroke: 'hsl(var(--label-green))', fill: 'none' }} />
    </g>
  </Frame>
);

const Security: React.FC = () => (
  <Frame label="Account security with two-factor email codes">
    <g className="si-shadow">
      <path className="si-card" d="M90 28 l52 18 v40 c0 34 -24 58 -52 68 c-28 -10 -52 -34 -52 -68 v-40z" />
      <path className="si-green-soft" d="M90 40 l40 14 v32 c0 26 -18 46 -40 54 c-22 -8 -40 -28 -40 -54 v-32z" />
      <path d="M74 90 l11 11 22 -24" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: 'hsl(var(--label-green))', fill: 'none' }} />
    </g>
    <Win x={160} y={36} w={140} h={128}>
      <L x={174} y={56} w={80} h={6} c="si-ink" />
      <L x={174} y={68} w={110} h={4} />
      {Array.from({ length: 6 }).map((_, i) => (
        <g key={i}>
          <rect className="si-card" x={174 + i * 19} y={82} width={15} height={20} rx="5" style={i === 4 ? { stroke: 'hsl(var(--primary))', strokeWidth: 1.6 } : undefined} />
          {i < 4 && <text className="si-text" x={181.5 + i * 19} y={96} fontSize="10" textAnchor="middle">{[4, 8, 1, 7][i]}</text>}
        </g>
      ))}
      <rect className="si-primary" x={174} y={114} width={112} height={18} rx="9" />
      <L x={206} y={121} w={48} h={4} c="si-on-primary" />
      <rect className="si-chrome" x={174} y={140} width={56} height={14} rx="7" />
      <circle className="si-green" cx={182} cy={147} r="3" />
      <L x={188} y={145} w={34} h={4} />
    </Win>
  </Frame>
);

const Organizations: React.FC = () => (
  <Frame label="Family and School organisations with private member workspaces">
    <g className="si-shadow">
      <rect className="si-card" x={22} y={28} width={128} height={146} rx="14" />
      <text className="si-text" x={36} y={52} fontSize="11">Family</text>
      <text className="si-text-muted" x={36} y={64} fontSize="7.5">5 Pro seats</text>
      <path className="si-orange-soft" d="M58 130 v-30 l28 -22 28 22 v30z" />
      <path className="si-orange" d="M50 102 l36 -28 36 28" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: 'hsl(var(--label-orange))', fill: 'none' }} />
      <Avatar cx={72} cy={118} r={8} c="si-blue" />
      <Avatar cx={92} cy={114} r={9} c="si-pink" />
      <Avatar cx={102} cy={124} r={6} c="si-green" />
      {[0, 1, 2, 3, 4].map(i => <circle key={i} className={i < 4 ? 'si-orange' : 'si-line-soft'} cx={44 + i * 16} cy={154} r="5" />)}
    </g>
    <g className="si-shadow">
      <rect className="si-card" x={162} y={28} width={136} height={146} rx="14" />
      <text className="si-text" x={176} y={52} fontSize="11">School</text>
      <text className="si-text-muted" x={176} y={64} fontSize="7.5">10 – 1000 seats</text>
      {[['Year 7', 'si-blue-soft', 'si-blue'], ['Year 8', 'si-purple-soft', 'si-purple'], ['Staff', 'si-green-soft', 'si-green']].map(([t, s, c], i) => (
        <g key={t}>
          <rect className={s} x={176} y={76 + i * 28} width={108} height={22} rx="7" />
          <circle className={c} cx={188} cy={87 + i * 28} r="4" />
          <text className="si-text" x={198} y={90 + i * 28} fontSize="8">{t}</text>
          {[0, 1, 2].map(j => <circle key={j} className={c} cx={250 + j * 9} cy={87 + i * 28} r="3.5" opacity={0.5 + j * 0.2} />)}
        </g>
      ))}
      <path className="si-ink" d="M270 40 l14 6 -14 6 -14 -6z" />
      <path d="M262 49 v6 c4 4 12 4 16 0 v-6" strokeWidth="1.6" className="si-ink-stroke" />
    </g>
  </Frame>
);

const AIChat: React.FC = () => (
  <Frame label="AI assistant chat that creates tasks for you">
    <Win x={36} y={18} w={248} h={164}>
      <rect className="si-chrome" x={150} y={40} width={120} height={28} rx="12" />
      <L x={160} y={48} w={96} h={4} />
      <L x={160} y={56} w={70} h={4} />
      <circle className="si-purple" cx={58} cy={84} r="9" />
      <path d="M58 79 l1.6 3.4 3.4 1.6 -3.4 1.6 -1.6 3.4 -1.6 -3.4 -3.4 -1.6 3.4 -1.6z" fill="#fff" />
      <rect className="si-purple-soft" x={72} y={76} width={150} height={44} rx="12" />
      <L x={82} y={85} w={110} h={4} />
      <rect className="si-card" x={82} y={95} width={130} height={18} rx="6" />
      <rect className="si-orange" x={88} y={101} width={14} height={6} rx="3" />
      <L x={108} y={102} w={70} h={4} c="si-ink" />
      <Check x={198} y={99.5} done />
      <rect className="si-chrome" x={50} y={150} width={220} height={22} rx="11" />
      <L x={62} y={159} w={100} h={4} />
      <circle className="si-primary" cx={258} cy={161} r="8" />
      <path d="M254.5 161 h7 M258.5 158 l3 3 -3 3" strokeWidth="1.6" strokeLinecap="round" style={{ stroke: 'hsl(var(--primary-foreground))', fill: 'none' }} />
    </Win>
  </Frame>
);

const SupportHero: React.FC = () => (
  <Frame label="Help centre: guides, answers and a ticket to our team">
    <g className="si-shadow">
      <rect className="si-card" x={30} y={36} width={92} height={120} rx="12" />
      <rect className="si-blue-soft" x={30} y={36} width={92} height={40} rx="12" />
      <L x={42} y={88} w={60} h={6} c="si-ink" />
      {[0, 1, 2, 3].map(i => <L key={i} x={42} y={102 + i * 11} w={[66, 54, 62, 40][i]} h={4} />)}
    </g>
    <g className="si-shadow">
      <rect className="si-card" x={134} y={24} width={92} height={120} rx="12" />
      <text className="si-text" x={152} y={66} fontSize="34">?</text>
      <rect className="si-purple-soft" x={146} y={84} width={68} height={14} rx="7" />
      <rect className="si-purple-soft" x={146} y={104} width={68} height={14} rx="7" />
      <rect className="si-purple-soft" x={146} y={124} width={50} height={10} rx="5" />
    </g>
    <g className="si-float">
      <rect className="si-card si-shadow" x={208} y={84} width={88} height={64} rx="12" />
      <circle className="si-green" cx={226} cy={104} r="8" />
      <path d="M222 104 l3 3 5 -6" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <L x={240} y={100} w={44} h={5} c="si-ink" />
      <L x={220} y={120} w={64} h={4} />
      <L x={220} y={130} w={46} h={4} />
    </g>
  </Frame>
);

const MAP: Record<IllustrationKey, React.FC> = {
  welcome: Welcome,
  dashboard: Dashboard,
  kanban: Kanban,
  taskDetail: TaskDetail,
  notes: Notes,
  projects: Projects,
  calendar: Calendar,
  deepFocus: DeepFocus,
  mascot: () => <MascotScene />,
  streak: () => <MascotScene streak />,
  referrals: Referrals,
  creator: Creator,
  plans: Plans,
  codes: Codes,
  integrations: Integrations,
  security: Security,
  organizations: Organizations,
  ai: AIChat,
  support: SupportHero,
};

export const SupportIllustration: React.FC<{ name: IllustrationKey; className?: string }> = ({ name, className = '' }) => {
  const Comp = MAP[name] || SupportHero;
  return <div className={'support-illustration ' + className}><Comp /></div>;
};

export default SupportIllustration;
