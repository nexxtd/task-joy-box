import React from 'react';
import { createRoot } from 'react-dom/client';
import { MascotSnapshotImg, MascotLive } from '@/components/mascot/mascotRender';
import { MASCOT_SPECIES, DEFAULT_MASCOT, WEARABLES } from '../shared/mascots';
const q = new URLSearchParams(location.search);
const mode = q.get('mode') || 'species';
const outfitA = { hat: 'beanie', top: 'hoodie', bottom: 'jeans', feet: 'sneakers', accessory: 'scarf' };
const outfitB = { hat: 'tophat', top: 'tux', bottom: 'suitpants', feet: 'boots', accessory: 'glasses' };
const outfitC = { hat: 'crown', top: 'cape', bottom: 'skirt', feet: 'rockets', accessory: 'headphones' };
const outfitD = { hat: 'wizard', top: 'stripes', bottom: 'shorts', feet: 'slippers', accessory: 'backpack' };
const outfitE = { hat: 'cap', top: 'sweater', bottom: 'cargo', feet: 'sneakers', accessory: 'medal' };
const outfitF = { hat: 'gradcap', top: 'blazer', bottom: 'jeans', feet: 'boots', accessory: 'bowtie' };
const outfits = { A: outfitA, B: outfitB, C: outfitC, D: outfitD, E: outfitE, F: outfitF };
const sz = Number(q.get('size') || 220);
function Debug() {
  const [msg, setMsg] = React.useState('pending');
  React.useEffect(() => { import('@/components/mascot/three/snapshot').then(m => m.renderMascotSnapshot({ config: { ...DEFAULT_MASCOT }, stage: 3, mood: 'happy', px: 200, fit: 'fixed' })).then(u => setMsg('ok ' + u.length), e => setMsg('ERR ' + (e && (e.stack || e.message || String(e))))); }, []);
  return <pre id="dbg">{msg}</pre>;
}
window.addEventListener('error', e => { document.title = 'ERR ' + e.message; const p = document.createElement('pre'); p.textContent = 'WINERR ' + e.message; document.body.appendChild(p); });
window.addEventListener('unhandledrejection', e => { const p = document.createElement('pre'); p.textContent = 'REJ ' + (e.reason && (e.reason.stack || e.reason)); document.body.appendChild(p); });
function App() {
  if (mode === 'debug') return <Debug />;
  if (mode === 'live') return <div style={{ width: 500, height: 500 }}><MascotLive config={{ ...DEFAULT_MASCOT, species: (q.get('sp') || 'red-panda') as any, ...(outfits[q.get('o') || ''] || {}) }} level={12} interactive /></div>;
  if (mode === 'items') {
    const sp = (q.get('sp') || 'red-panda') as any;
    return <div className="g">{WEARABLES.map(w => <div className="c" key={w.id}><MascotSnapshotImg size={120} px={240} config={{ ...DEFAULT_MASCOT, species: sp, [w.slot]: w.id }} stage={3} mood="happy" fit="auto" only angle={-0.5} /><span>{w.id}</span></div>)}</div>;
  }
  const o = outfits[q.get('o') || ''] || {};
  const angle = q.get('angle') ? Number(q.get('angle')) : -0.32;
  const stage = Number(q.get('stage') || 3);
  const mood = (q.get('mood') || 'happy') as any;
  return <div className="g">{MASCOT_SPECIES.map(s => <div className="c" key={s.id}><MascotSnapshotImg size={sz} px={sz} config={{ ...DEFAULT_MASCOT, species: s.id, ...o }} stage={stage} mood={mood} fit={(q.get('fit') as any) || 'fixed'} angle={angle} /><span>{s.id}</span></div>)}</div>;
}
createRoot(document.getElementById('root')!).render(<App />);
