import { ensureStyle, fmt, hash, runWhenReady } from './shared';

interface Comp {
  title: string;
  max: number;
  weight: number;
  status: string;
  scored: number;
  wmark: number;
}
interface MCourse {
  code: string;
  title: string;
  kind: string;
  comps: Comp[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const txt = (e: Element | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
const EXAM_RE = /\bFAT\b|final assessment|term.?end/i;
const tone = (pct: number): string =>
  pct >= 80 ? 'var(--vh-good)' : pct >= 60 ? 'var(--vh-warn)' : 'var(--vh-bad)';

const boundPrivacyDocs = new Map<Document, () => void>();

function makeEl<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  cls = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (cls) {
    el.className = cls;
  }
  if (text) {
    el.textContent = text;
  }
  return el;
}

function makeEyeSvg(doc: Document, revealed: boolean): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const outline = doc.createElementNS(SVG_NS, 'path');
  outline.setAttribute('d', 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z');
  svg.appendChild(outline);

  const pupil = doc.createElementNS(SVG_NS, 'circle');
  pupil.setAttribute('cx', '12');
  pupil.setAttribute('cy', '12');
  pupil.setAttribute('r', '2.5');
  svg.appendChild(pupil);

  if (revealed) {
    const slash = doc.createElementNS(SVG_NS, 'line');
    slash.setAttribute('x1', '4');
    slash.setAttribute('y1', '4');
    slash.setAttribute('x2', '20');
    slash.setAttribute('y2', '20');
    svg.appendChild(slash);
  }
  return svg;
}

function courseKindRank(kind: string): number {
  if (/lab/i.test(kind)) {
    return 2;
  }
  if (/theory/i.test(kind)) {
    return 0;
  }
  return 1;
}

function sortMarksCourses(courses: readonly MCourse[]): MCourse[] {
  return [...courses].sort((a, b) => {
    const codeCmp = a.code.localeCompare(b.code, undefined, { numeric: true });
    if (codeCmp !== 0) {
      return codeCmp;
    }
    return courseKindRank(a.kind) - courseKindRank(b.kind);
  });
}

function parse(doc: Document): { outer: Element; courses: MCourse[] } | null {
  const outer = doc.querySelector('table.customTable');
  if (!outer) {
    return null;
  }
  const rows = [...outer.querySelectorAll(':scope > tbody > tr.tableContent')];
  const courses: MCourse[] = [];
  rows.forEach((row, i) => {
    if (row.children.length < 9) {
      return;
    }
    const inner = rows[i + 1]?.querySelector('table.customTable-level1');
    if (!inner || !/mark title/i.test(inner.textContent ?? '')) {
      return;
    }
    const comps: Comp[] = [];
    for (const tr of inner.querySelectorAll('tr.tableContent-level1')) {
      const c = tr.children;
      comps.push({
        title: txt(c[1]),
        max: parseFloat(txt(c[2])) || 0,
        weight: parseFloat(txt(c[3])) || 0,
        status: txt(c[4]),
        scored: parseFloat(txt(c[5])) || 0,
        wmark: parseFloat(txt(c[6])) || 0,
      });
    }
    courses.push({
      code: txt(row.children[2]),
      title: txt(row.children[3]),
      kind: txt(row.children[4]),
      comps,
    });
  });
  return courses.length ? { outer, courses: sortMarksCourses(courses) } : null;
}

function markMaskAttrs(el: HTMLElement, realText: string, maskedText: string): HTMLElement {
  el.dataset.vhReal = realText;
  el.dataset.vhMasked = maskedText;
  return el;
}

function setRowEyeButton(doc: Document, eyeBtn: HTMLButtonElement, revealed: boolean): void {
  const nextPressed = String(revealed);
  const nextLabel = revealed ? 'Hide course marks' : 'Show course marks';
  if (eyeBtn.getAttribute('aria-pressed') === nextPressed && eyeBtn.firstElementChild) {
    return;
  }
  eyeBtn.setAttribute('aria-pressed', nextPressed);
  eyeBtn.setAttribute('aria-label', nextLabel);
  eyeBtn.setAttribute('title', nextLabel);
  eyeBtn.replaceChildren(makeEyeSvg(doc, revealed));
}

/** Sync #vh-marks-card header average, row scores, exam values, and progress bars with Privacy Mode state. */
export function syncMarksSummaryPrivacy(doc: Document = document): void {
  const card = doc.getElementById('vh-marks-card');
  if (!card) {
    return;
  }
  const privacyEnabled = doc.documentElement.dataset.vtopPrivacy === 'true';
  const globalPeek = doc.documentElement.dataset.vtopPrivacyPeek === 'true';
  const courseEls = [...card.querySelectorAll<HTMLDetailsElement>('details.vh-course')];

  for (const details of courseEls) {
    if (!privacyEnabled) {
      details.removeAttribute('data-vh-peeked');
    }
    const revealed =
      !privacyEnabled || globalPeek || details.getAttribute('data-vh-peeked') === 'true';

    for (const maskedTextEl of details.querySelectorAll<HTMLElement>('[data-vh-real]')) {
      const next = revealed
        ? (maskedTextEl.dataset.vhReal ?? '')
        : (maskedTextEl.dataset.vhMasked ?? '••••');
      if (maskedTextEl.textContent !== next) {
        maskedTextEl.textContent = next;
      }
    }

    for (const barFill of details.querySelectorAll<HTMLElement>('[data-vh-w]')) {
      const targetW = revealed ? (barFill.dataset.vhW ?? '0') : '0';
      if (barFill.style.getPropertyValue('--w') !== targetW) {
        barFill.style.setProperty('--w', targetW);
      }
      if (revealed) {
        barFill.removeAttribute('data-vh-masked-bar');
      } else {
        barFill.setAttribute('data-vh-masked-bar', 'true');
      }
    }

    const eyeBtn = details.querySelector('.vh-marks-eye');
    if (eyeBtn instanceof HTMLButtonElement) {
      setRowEyeButton(doc, eyeBtn, revealed);
    }
  }

  const sub = card.querySelector('.vh-card-sub');
  if (sub instanceof HTMLElement && sub.dataset.vhReal) {
    const allCoursesRevealed =
      !privacyEnabled ||
      globalPeek ||
      (courseEls.length > 0 &&
        courseEls.every((d) => d.getAttribute('data-vh-peeked') === 'true'));
    const nextSub = allCoursesRevealed ? sub.dataset.vhReal : (sub.dataset.vhMasked ?? sub.dataset.vhReal);
    if (sub.textContent !== nextSub) {
      sub.textContent = nextSub;
    }
  }
}

function bindPrivacySync(doc: Document): void {
  if (boundPrivacyDocs.has(doc)) {
    return;
  }
  const onPrivacyUpdated = () => {
    syncMarksSummaryPrivacy(doc);
  };
  doc.addEventListener('vtop-helper:privacy-updated', onPrivacyUpdated);
  boundPrivacyDocs.set(doc, () => {
    doc.removeEventListener('vtop-helper:privacy-updated', onPrivacyUpdated);
  });
}

function courseEl(c: MCourse, doc: Document): HTMLDetailsElement {
  const internal = c.comps.filter((x) => !EXAM_RE.test(x.title));
  const exam = c.comps.filter((x) => EXAM_RE.test(x.title));
  const got = internal.reduce((n, x) => n + x.wmark, 0);
  const out = internal.reduce((n, x) => n + x.weight, 0);
  const pct = out ? (got / out) * 100 : 0;

  const d = makeEl(doc, 'details', 'vh-course');
  d.style.setProperty('--tone', tone(pct));
  const sum = makeEl(doc, 'summary');

  const left = makeEl(doc, 'div');
  const code = makeEl(doc, 'div', 'vh-code', c.code);
  code.append(makeEl(doc, 'span', 'vh-badge', c.kind.replace(/^Embedded\s+/i, '')));
  left.append(code, makeEl(doc, 'div', 'vh-name', c.title));

  const mid = makeEl(doc, 'div', 'vh-sum-mid');
  const bar = makeEl(doc, 'div', 'vh-bar');
  const fill = makeEl(doc, 'i');
  const wVal = String(Math.min(pct, 100));
  fill.dataset.vhW = wVal;
  fill.style.setProperty('--w', wVal);
  bar.append(fill);

  const internalsReal = `Internals ${fmt(got)} / ${fmt(out)} posted`;
  mid.append(
    bar,
    markMaskAttrs(
      makeEl(doc, 'span', 'vh-internals', internalsReal),
      internalsReal,
      'Internals •••• / •• posted',
    ),
  );
  if (exam.length) {
    const eg = exam.reduce((n, x) => n + x.wmark, 0);
    const ew = exam.reduce((n, x) => n + x.weight, 0);
    const examReal = `Exam ${fmt(eg)} / ${fmt(ew)}`;
    mid.append(
      markMaskAttrs(makeEl(doc, 'span', 'vh-exam', examReal), examReal, 'Exam ••••'),
    );
  } else if (/theory/i.test(c.kind)) {
    mid.append(makeEl(doc, 'span', 'vh-exam', 'Exam: not posted yet'));
  }

  const pctText = `${pct.toFixed(1)}%`;
  const pctEl = markMaskAttrs(makeEl(doc, 'div', 'vh-sum-pct', pctText), pctText, '••••');

  const eyeBtn = makeEl(doc, 'button', 'vh-marks-eye');
  eyeBtn.type = 'button';
  setRowEyeButton(doc, eyeBtn, false);
  eyeBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (d.getAttribute('data-vh-peeked') === 'true') {
      d.removeAttribute('data-vh-peeked');
    } else {
      d.setAttribute('data-vh-peeked', 'true');
    }
    syncMarksSummaryPrivacy(doc);
    doc.dispatchEvent(new CustomEvent('vtop-helper:marks-summary-eye-toggled'));
  });

  sum.append(left, mid, pctEl, eyeBtn);
  d.append(sum);

  const list = makeEl(doc, 'div', 'vh-comps');
  for (const x of c.comps) {
    const r = makeEl(doc, 'div', 'vh-comp');
    const name = makeEl(doc, 'span', '', x.title);
    if (/absent/i.test(x.status)) {
      name.append(makeEl(doc, 'span', 'vh-absent', ' · Absent'));
    }
    const scReal = `${fmt(x.scored)} / ${fmt(x.max)}`;
    const sc = markMaskAttrs(makeEl(doc, 'span', '', scReal), scReal, '••••');
    const b = makeEl(doc, 'div', 'vh-bar');
    const f = makeEl(doc, 'i');
    const p = x.max ? (x.scored / x.max) * 100 : 0;
    const compW = String(Math.min(p, 100));
    f.dataset.vhW = compW;
    f.style.setProperty('--w', compW);
    f.style.setProperty('--tone', tone(p));
    b.append(f);
    const wmReal = `${fmt(x.wmark)} / ${fmt(x.weight)}`;
    const wm = markMaskAttrs(makeEl(doc, 'span', '', wmReal), wmReal, '••••');
    r.append(name, sc, b, wm);
    list.append(r);
  }
  d.append(list);
  return d;
}

function build(courses: MCourse[], doc: Document): HTMLElement {
  const card = makeEl(doc, 'section', 'vh-card');
  const postedPcts: number[] = [];
  for (const c of courses) {
    const inn = c.comps.filter((x) => !EXAM_RE.test(x.title));
    const w = inn.reduce((n, x) => n + x.weight, 0);
    if (w > 0) {
      postedPcts.push((inn.reduce((n, x) => n + x.wmark, 0) / w) * 100);
    }
  }
  const hasPosted = postedPcts.length > 0;
  const avg = hasPosted
    ? postedPcts.reduce((n, p) => n + p, 0) / postedPcts.length
    : 0;

  const head = makeEl(doc, 'div', 'vh-card-head');
  const left = makeEl(doc, 'div');
  const subReal = hasPosted
    ? `${courses.length} courses · average ${fmt(avg)}% of the marks posted so far`
    : `${courses.length} courses · no marks posted yet`;
  const subEl = makeEl(doc, 'div', 'vh-card-sub', subReal);
  if (hasPosted) {
    markMaskAttrs(
      subEl,
      subReal,
      `${courses.length} courses · average •••• of the marks posted so far`,
    );
  }
  left.append(makeEl(doc, 'h3', 'vh-card-title', 'Marks summary'), subEl);
  const toggle = makeEl(doc, 'button', 'vh-chip', 'Expand all');
  toggle.type = 'button';
  const chips = makeEl(doc, 'div', 'vh-chips');
  chips.append(toggle);
  head.append(left, chips);

  const wrap = makeEl(doc, 'div');
  const els = courses.map((course) => courseEl(course, doc));
  wrap.append(...els);
  let open = false;
  toggle.addEventListener('click', () => {
    open = !open;
    els.forEach((e) => {
      e.open = open;
    });
    toggle.textContent = open ? 'Collapse all' : 'Expand all';
  });

  card.append(head, wrap);
  return card;
}

/** Parse VTOP marks tables and mount/update the sorted, privacy-aware Marks summary card. */
export function renderMarksSummary(doc: Document = document): void {
  bindPrivacySync(doc);
  const existing = doc.getElementById('vh-marks-card');
  const parsed = parse(doc);
  if (!parsed) {
    existing?.remove();
    return;
  }
  const sig = hash(JSON.stringify(parsed.courses));
  if (existing && existing.dataset.sig === sig) {
    syncMarksSummaryPrivacy(doc);
    return;
  }
  ensureStyle(doc);
  const existingToolbar = doc.querySelector(
    '#studentMarkView [data-vtop-privacy-toolbar="true"]',
  );
  existing?.remove();
  const card = build(parsed.courses, doc);
  card.id = 'vh-marks-card';
  card.dataset.vtopHelperHost = 'true';
  card.dataset.sig = sig;
  parsed.outer.parentElement?.insertBefore(card, parsed.outer);
  if (existingToolbar) {
    card.querySelector('.vh-chips')?.prepend(existingToolbar);
  }
  syncMarksSummaryPrivacy(doc);
}

/**
 * Start automatic Marks Summary card mounting on AJAX updates and return a cleanup callback.
 */
export function startMarksInsights(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (!doc) {
    return () => {};
  }
  const stopWatcher = runWhenReady(() => renderMarksSummary(doc), doc);
  return () => {
    stopWatcher();
    const stopPrivacy = boundPrivacyDocs.get(doc);
    if (stopPrivacy) {
      stopPrivacy();
      boundPrivacyDocs.delete(doc);
    }
  };
}
