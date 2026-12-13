import { vitapAdapter } from '../../adapters/vitap';

export const OPEN_COMMAND_PALETTE_EVENT = 'vtop-helper:open-command-palette';

type Entry = { label: string; hint: string; run: () => void };

const ID = 'vh-palette';
const STYLE_ID = 'vh-palette-style';
const CSS = `
#${ID} { position: fixed; inset: 0; z-index: 2147483000; display: none; align-items: flex-start;
  justify-content: center; padding-top: 14vh; background: rgba(4, 8, 18, 0.55);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); font-family: inherit; }
#${ID}.open { display: flex; }
#${ID} .vh-p-box { width: min(560px, 92vw); border-radius: 16px; overflow: hidden;
  background: linear-gradient(180deg, rgba(255,255,255,0.08), rgba(255,255,255,0.02)), rgba(14, 22, 42, 0.92);
  border: 1px solid rgba(255,255,255,0.12); box-shadow: 0 30px 80px rgba(0,0,0,0.6); }
#${ID} input { width: 100%; box-sizing: border-box; padding: 16px 18px; font-size: 16px; color: #e8edf7;
  background: transparent; border: 0; border-bottom: 1px solid rgba(255,255,255,0.1); outline: 0; }
#${ID} ul { list-style: none; margin: 0; padding: 6px; max-height: 340px; overflow-y: auto; }
#${ID} li { display: flex; justify-content: space-between; gap: 12px; padding: 10px 12px;
  border-radius: 10px; color: #cbd5e1; font-size: 14px; cursor: pointer; }
#${ID} li small { color: #7d8aa6; font-size: 11.5px; }
#${ID} li.sel { background: rgba(70, 196, 184, 0.16); color: #fff; }
#${ID} .vh-p-empty { padding: 18px; color: #7d8aa6; font-size: 13.5px; text-align: center; }
`;

let activeDoc: Document | null = null;
let root: HTMLElement | null = null;
let input: HTMLInputElement;
let list: HTMLUListElement;
let entries: Entry[] = [];
let shown: Entry[] = [];
let sel = 0;

/* bound docs tracked in activePaletteCleanups */

function resolveDoc(doc?: Document): Document | null {
  return doc ?? (typeof document !== 'undefined' ? document : null);
}

function labelOf(el: HTMLElement): string {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return (
    text ||
    el.getAttribute('title') ||
    el.getAttribute('aria-label') ||
    el.getAttribute('data-bs-original-title') ||
    el.getAttribute('data-bs-title') ||
    ''
  );
}

const COMMAND_PALETTE_SKIP_SELECTOR =
  '#logoutForm1, form[action*="/vtop/logout" i], [data-bs-toggle="dropdown"], [data-bs-toggle="offcanvas"], #navbarDropdown, .navbar-toggler';

function collect(doc: Document): Entry[] {
  const out: Entry[] = [];
  const seen = new Set<string>();
  const roots: Array<[string, string]> = [
    ['#sidePanel', 'Sidebar'],
    ['#expandedSideBar', 'Menu'],
    ['nav#vtopHeader', 'Top bar'],
  ];
  for (const [sel2, hint] of roots) {
    const r = doc.querySelector(sel2);
    if (!r) {
      continue;
    }
    for (const el of r.querySelectorAll<HTMLElement>('a, button, [onclick]')) {
      if (
        el.matches(COMMAND_PALETTE_SKIP_SELECTOR) ||
        el.closest(COMMAND_PALETTE_SKIP_SELECTOR) !== null
      ) {
        continue;
      }
      const label = labelOf(el);
      const key = label.toLowerCase();
      if (
        !label ||
        label.length > 60 ||
        seen.has(key) ||
        /^(?:sign\s*out|log\s*out)$/i.test(label)
      ) {
        continue;
      }
      seen.add(key);
      out.push({ label, hint, run: () => el.click() });
    }
  }
  out.push({
    label: 'Export timetable to calendar (.ics)',
    hint: 'Action',
    run: () => doc.dispatchEvent(new CustomEvent('vh:export-ics')),
  });
  out.push({ label: 'Reload page', hint: 'Action', run: () => location.reload() });
  out.push({
    label: 'Scroll to top',
    hint: 'Action',
    run: () => window.scrollTo({ top: 0, behavior: 'smooth' }),
  });
  return out;
}

function render(): void {
  const doc = activeDoc ?? resolveDoc();
  if (!doc) {
    return;
  }
  const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
  shown = entries.filter((e) => words.every((w) => e.label.toLowerCase().includes(w)));
  sel = Math.min(sel, Math.max(shown.length - 1, 0));
  list.replaceChildren();
  if (shown.length === 0) {
    const d = doc.createElement('div');
    d.className = 'vh-p-empty';
    d.textContent = 'Nothing matches';
    list.appendChild(d);
    return;
  }
  shown.forEach((e, i) => {
    const li = doc.createElement('li');
    if (i === sel) {
      li.className = 'sel';
    }
    const a = doc.createElement('span');
    a.textContent = e.label;
    const b = doc.createElement('small');
    b.textContent = e.hint;
    li.append(a, b);
    li.addEventListener('mousemove', () => {
      sel = i;
      [...list.children].forEach((c, j) => c.classList.toggle('sel', j === i));
    });
    li.addEventListener('click', () => choose(i));
    list.appendChild(li);
  });
  const activeRow = list.children[sel] as
    | { scrollIntoView?: (arg?: ScrollIntoViewOptions) => void }
    | undefined;
  if (typeof activeRow?.scrollIntoView === 'function') {
    activeRow.scrollIntoView({ block: 'nearest' });
  }
}

function choose(i: number): void {
  const e = shown[i];
  close();
  e?.run();
}

function build(doc: Document): void {
  if (!doc.body) {
    return;
  }
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.dataset.vtopHelperStyle = 'palette';
    style.textContent = CSS;
    (doc.head ?? doc.documentElement).appendChild(style);
  }
  doc.getElementById(ID)?.remove();
  root = doc.createElement('div');
  root.id = ID;
  root.dataset.vtopHelperHost = 'true';
  const box = doc.createElement('div');
  box.className = 'vh-p-box';
  input = doc.createElement('input');
  input.placeholder = 'Jump to a page or action...';
  list = doc.createElement('ul');
  box.append(input, list);
  root.appendChild(box);
  root.addEventListener('mousedown', (e) => {
    if (e.target === root) {
      close();
    }
  });
  input.addEventListener('input', () => {
    sel = 0;
    render();
  });
  doc.body.appendChild(root);
  activeDoc = doc;
}

function open(doc?: Document): void {
  const targetDoc = resolveDoc(doc);
  if (!targetDoc || !vitapAdapter.isLoggedIn(targetDoc)) {
    return;
  }
  if (!root || root.ownerDocument !== targetDoc || !root.isConnected) {
    build(targetDoc);
  }
  if (!root) {
    return;
  }
  activeDoc = targetDoc;
  entries = collect(targetDoc);
  input.value = '';
  sel = 0;
  root.classList.add('open');
  render();
  input.focus();
}
function close(): void {
  root?.classList.remove('open');
}
function isOpen(doc?: Document): boolean {
  const targetDoc = resolveDoc(doc);
  return Boolean(
    root &&
      (!targetDoc || root.ownerDocument === targetDoc) &&
      root.isConnected &&
      root.classList.contains('open'),
  );
}

/** Open and focus the Ctrl+K command palette cleanly when the VTOP header is mounted. */
export function openCommandPalette(doc?: Document): void {
  open(doc);
}

/** Toggle the Ctrl+K command palette open/closed without duplicating listeners or nodes. */
export function toggleCommandPalette(doc?: Document): void {
  if (isOpen(doc)) {
    close();
    return;
  }
  open(doc);
}

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

const activePaletteCleanups = new WeakMap<Document, () => void>();

/**
 * Bind Ctrl+K / `/` shortcut listeners and quick-search open events on a VTOP Document,
 * returning an explicit cleanup function for content-script invalidation.
 */
export function startCommandPalette(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (!doc) {
    return () => {};
  }
  const existing = activePaletteCleanups.get(doc);
  if (existing) {
    return existing;
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!vitapAdapter.isLoggedIn(doc)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      toggleCommandPalette(doc);
      return;
    }
    if (!isOpen(doc)) {
      if (
        e.key === '/' &&
        !typing(e.target) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        vitapAdapter.isLoggedIn(doc)
      ) {
        e.preventDefault();
        open(doc);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel =
        (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) %
        Math.max(shown.length, 1);
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(sel);
    }
  };

  const onOpenEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ doc?: Document }> | undefined)?.detail;
    toggleCommandPalette(detail?.doc ?? doc);
  };

  doc.addEventListener('keydown', onKeyDown, true);
  win?.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);

  const cleanup = () => {
    doc.removeEventListener('keydown', onKeyDown, true);
    win?.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenEvent);
    activePaletteCleanups.delete(doc);
    close();
  };

  activePaletteCleanups.set(doc, cleanup);
  return cleanup;
}
