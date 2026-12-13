const STYLE_ID = 'vh-insights-style';

const CSS = `
.vh-card {
  --vh-bg: #ffffff; --vh-ring-in: #ffffff; --vh-fg: #1f2937; --vh-mute: #6b7280;
  --vh-line: #e5e7eb; --vh-track: #e5e7eb; --vh-chip: #f6f7f9;
  --vh-good: #15803d; --vh-warn: #b45309; --vh-bad: #b91c1c; --vh-accent: #0e7490;
  margin: 0 0 18px; padding: 18px; border-radius: 16px; box-sizing: border-box;
  border: 1px solid var(--vh-line); background: var(--vh-bg); color: var(--vh-fg);
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.08); font-family: inherit;
}
html[data-vtop-dark="true"] .vh-card {
  --vh-bg: rgba(16, 24, 44, 0.72); --vh-ring-in: #131c31; --vh-fg: #e8edf7; --vh-mute: #8f9cb7;
  --vh-line: rgba(148, 163, 184, 0.18); --vh-track: rgba(148, 163, 184, 0.2); --vh-chip: rgba(255, 255, 255, 0.045);
  --vh-good: #5fc58a; --vh-warn: #f4ae42; --vh-bad: #ef6a64; --vh-accent: #46c4b8;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.4);
  -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
}
.vh-card * { box-sizing: border-box; }
.vh-card-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
.vh-card-title { font-size: 18px; font-weight: 700; margin: 0 0 2px; color: var(--vh-fg); }
.vh-card-sub { font-size: 12.5px; color: var(--vh-mute); }
.vh-chips { display: flex; gap: 6px; }
.vh-chip {
  border: 1px solid var(--vh-line); background: var(--vh-chip); color: var(--vh-fg);
  border-radius: 999px; padding: 4px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; font-family: inherit;
  transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
}
.vh-chip:hover { border-color: var(--vh-accent); }
.vh-chip[aria-pressed="true"] { background: var(--vh-accent); border-color: var(--vh-accent); color: #fff; }

.vh-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; }
.vh-tile {
  --tone: var(--vh-accent);
  display: flex; flex-direction: column; gap: 10px; padding: 14px;
  border: 1px solid var(--vh-line); border-radius: 14px; background: var(--vh-chip);
  transition: transform 150ms ease, border-color 150ms ease;
}
.vh-tile:hover { transform: translateY(-2px); border-color: var(--tone); }
.vh-tile-top { display: flex; align-items: center; gap: 12px; min-width: 0; }
.vh-ring {
  --p: 0; position: relative; flex: 0 0 auto; width: 58px; height: 58px; border-radius: 50%;
  display: grid; place-items: center;
  background: conic-gradient(var(--tone) calc(var(--p) * 1%), var(--vh-track) 0);
}
.vh-ring::before { content: ""; position: absolute; inset: 6px; border-radius: 50%; background: var(--vh-ring-in); }
.vh-ring span { position: relative; font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums; }
.vh-names { min-width: 0; }
.vh-code { font-weight: 700; font-size: 14.5px; }
.vh-name { font-size: 12px; color: var(--vh-mute); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.vh-badge {
  display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 6px; background: var(--vh-track);
  font-size: 10px; font-weight: 700; letter-spacing: 0.03em; text-transform: uppercase; vertical-align: 1px;
}
.vh-status { font-size: 13px; font-weight: 600; color: var(--tone); }
.vh-count { font-size: 12px; color: var(--vh-mute); font-variant-numeric: tabular-nums; }
.vh-step { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--vh-mute); }
.vh-step button {
  border: 1px solid var(--vh-line); background: transparent; color: var(--vh-fg); border-radius: 8px;
  padding: 3px 9px; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit;
}
.vh-step button:hover { border-color: var(--vh-accent); color: var(--vh-accent); }
.vh-proj { margin-left: auto; font-weight: 700; color: var(--tone); font-variant-numeric: tabular-nums; }

.vh-bar { height: 6px; border-radius: 99px; background: var(--vh-track); overflow: hidden; }
.vh-bar > i { display: block; height: 100%; width: calc(var(--w) * 1%); background: var(--tone, var(--vh-accent)); border-radius: 99px; transition: width 160ms ease; }
.vh-bar > i[data-vh-masked-bar="true"] { width: 0 !important; opacity: 0; }
details.vh-course { --tone: var(--vh-accent); border: 1px solid var(--vh-line); border-radius: 12px; background: var(--vh-chip); margin-bottom: 8px; }
details.vh-course > summary {
  list-style: none; cursor: pointer; padding: 12px 14px; display: grid;
  grid-template-columns: minmax(260px, 1.35fr) minmax(240px, 1.2fr) 76px auto; gap: 14px; align-items: center;
}
details.vh-course > summary::-webkit-details-marker { display: none; }
details.vh-course[open] > summary { border-bottom: 1px solid var(--vh-line); }
.vh-sum-mid { display: flex; flex-direction: column; gap: 5px; font-size: 12px; color: var(--vh-mute); font-variant-numeric: tabular-nums; min-width: 0; }
.vh-sum-pct { font-size: 16px; font-weight: 700; color: var(--tone); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.vh-exam { font-size: 11.5px; color: var(--vh-mute); }
.vh-marks-eye {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0; border-radius: 7px;
  border: 1px solid var(--vh-line); background: transparent; color: var(--vh-mute);
  cursor: pointer; transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
}
.vh-marks-eye:hover, .vh-marks-eye[aria-pressed="true"] {
  border-color: var(--vh-accent); color: var(--vh-accent); background: rgba(70, 196, 184, 0.14);
}
html:not([data-vtop-privacy="true"]) #vh-marks-card .vh-marks-eye { display: none; }
.vh-comps { padding: 4px 14px 10px; }
.vh-comp {
  display: grid; grid-template-columns: minmax(0, 1.2fr) 76px minmax(0, 1fr) 84px; gap: 10px; align-items: center;
  padding: 7px 0; border-top: 1px solid var(--vh-line); font-size: 12.5px; font-variant-numeric: tabular-nums;
}
.vh-comp:first-child { border-top: 0; }
.vh-absent { color: var(--vh-bad); font-weight: 600; }
@media (max-width: 720px) {
  details.vh-course > summary { grid-template-columns: minmax(0, 1fr) auto; }
  .vh-sum-pct { text-align: left; }
  .vh-comp { grid-template-columns: 1fr 70px; }
  .vh-comp .vh-bar { display: none; }
}

#vtopHeader #vtopHeaderBarControl > #vh-next-class,
#vh-next-class {
  position: relative; flex: 0 1 auto; min-width: 0; max-width: clamp(150px, 24vw, 300px); margin: 0 10px 0 auto;
  z-index: 1; display: none; align-items: center; gap: 7px; padding: 4px 11px 4px 9px;
  border-radius: 999px; font-size: 11.5px; font-weight: 600; cursor: pointer; color: #f1f5f9;
  font-family: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(148, 163, 184, 0.12);
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
}
#vtopHeader #vtopHeaderBarControl > #vh-next-class:not(.show),
#vh-next-class:not(.show) {
  display: none !important;
  margin-left: 0 !important;
}
#vtopHeader #vtopHeaderBarControl > #vh-next-class.show,
#vh-next-class.show {
  display: inline-flex !important;
  flex: 0 1 auto !important;
  min-width: 0 !important;
  max-width: clamp(150px, 24vw, 300px) !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
}
#vh-next-class .vh-nc-dot { --c: #f4ae42; flex: 0 0 auto; width: 7px; height: 7px; border-radius: 50%; background: var(--c); }
#vh-next-class.live .vh-nc-dot { --c: #34d399; animation: vh-pulse 1.6s ease-out infinite; }
#vh-next-class .vh-nc-tag { color: #cbd5e1; font-size: 10.5px; letter-spacing: 0.04em; text-transform: uppercase; flex: 0 0 auto; }
#vh-next-class .vh-nc-main { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
#vh-next-class .vh-nc-when { color: #5eead4; white-space: nowrap; font-variant-numeric: tabular-nums; flex: 0 0 auto; }
html:not([data-vtop-dark="true"]) #vh-next-class {
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.18);
  box-shadow: none;
}
html:not([data-vtop-dark="true"]) #vh-next-class .vh-nc-tag { color: rgba(255, 255, 255, 0.85); }
html:not([data-vtop-dark="true"]) #vh-next-class .vh-nc-when { color: #e0f2fe; }
@keyframes vh-pulse { 0% { box-shadow: 0 0 0 0 rgba(95, 197, 138, 0.6); } 100% { box-shadow: 0 0 0 9px rgba(95, 197, 138, 0); } }
@media (max-width: 991px) {
  nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class.show,
  #vtopHeader #vtopHeaderBarControl > #vh-next-class.show,
  #vh-next-class.show {
    display: none !important;
    margin-left: 0 !important;
  }
}
@media (prefers-reduced-motion: reduce) { #vh-next-class.live .vh-nc-dot { animation: none; } .vh-tile { transition: none; } }
`;

export function ensureStyle(doc: Document = document): void {
  const existing = doc.getElementById(STYLE_ID);
  if (existing) {
    if (existing.textContent !== CSS) {
      existing.textContent = CSS;
    }
    return;
  }
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.dataset.vtopHelperStyle = 'insights';
  style.textContent = CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) {
    el.className = cls;
  }
  if (text) {
    el.textContent = text;
  }
  return el;
}

export function hash(input: string): string {
  let n = 5381;
  for (let i = 0; i < input.length; i += 1) {
    n = ((n << 5) + n + input.charCodeAt(i)) | 0;
  }
  return (n >>> 0).toString(36);
}

export const fmt = (n: number): string => String(Number(n.toFixed(2)));

export function runWhenReady(
  fn: () => void,
  doc: Document = document,
): () => void {
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  let timer: number | undefined;
  let observer: MutationObserver | null = null;
  let domReadyAttached = false;

  const schedule = (): void => {
    win?.clearTimeout(timer);
    if (win) {
      timer = win.setTimeout(fn, 150);
    } else {
      fn();
    }
  };

  const start = (): void => {
    if (!doc.body) {
      return;
    }
    schedule();
    if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(schedule);
      observer.observe(doc.body, { childList: true, subtree: true });
    }
  };

  if (doc.readyState === 'loading') {
    domReadyAttached = true;
    doc.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  return () => {
    if (timer !== undefined) {
      win?.clearTimeout(timer);
    }
    if (domReadyAttached) {
      doc.removeEventListener('DOMContentLoaded', start);
    }
    observer?.disconnect();
    observer = null;
  };
}
