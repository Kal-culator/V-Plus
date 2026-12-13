import { DARK_THEME_CSS } from './themeCss';
import { OUTING_CSS } from './outingCss';
import { SLEEK_CSS } from './sleekCss';
import { CHROME_CSS } from './chromeCss';

const DARK_STYLE_ATTR = 'data-vtop-helper-style';
const DARK_STYLE_VALUE = 'dark';
const DARK_SURFACE_ATTR = 'data-vtop-dark-surface';
const DARK_TEXT_ATTR = 'data-vtop-dark-text';

const SANITIZE_SCOPE_SELECTOR =
  '#core-container, #b3wrapper, #b5wrapper, #page-wrapper, #b5-pagewrapper, #main-section, .sweet-alert, .swal-modal, .swal2-popup, .blockUI, .dataTables_processing, #loader, #loading, .loading, #ajaxLoader';
const OWN_HOST_SELECTOR =
  'svg, vtop-helper-quick-bar, vtop-helper-nav-actions, vtop-helper-nav-logout, vtop-helper-timetable, vtop-helper-attendance-calc, vtop-helper-cgpa-calc, vtop-helper-logout, [data-vtop-helper-host="true"]';

const SKIP_TAGS = new Set([
  'IMG',
  'SVG',
  'CANVAS',
  'SCRIPT',
  'STYLE',
  'LINK',
  'NOSCRIPT',
  'VIDEO',
  'IFRAME',
  'BR',
  'HR',
]);

const TABLE_CELL_TAGS = new Set(['TD', 'TH', 'TR']);
const TEXT_ELEMENT_TAGS = new Set([
  'LABEL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LEGEND',
  'CAPTION',
  'TH',
  'TD',
  'DT',
  'DD',
  'P',
  'SPAN',
  'B',
  'STRONG',
  'FONT',
  'A',
  'LI',
]);

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(raw: string): RgbaColor | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const match =
    /^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/.exec(
      trimmed,
    );
  if (!match) {
    return null;
  }
  const r = Math.min(255, Math.max(0, Number(match[1])));
  const g = Math.min(255, Math.max(0, Number(match[2])));
  const b = Math.min(255, Math.max(0, Number(match[3])));
  let a = 1;
  if (match[4] !== undefined) {
    a = match[4].endsWith('%')
      ? Number(match[4].slice(0, -1)) / 100
      : Number(match[4]);
  }
  if (![r, g, b, a].every(Number.isFinite)) {
    return null;
  }
  return { r, g, b, a };
}

function perceivedLuminance(color: RgbaColor): number {
  return (0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b) / 255;
}

function srgbToLinear(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(color: RgbaColor): number {
  return (
    0.2126 * srgbToLinear(color.r) +
    0.7152 * srgbToLinear(color.g) +
    0.0722 * srgbToLinear(color.b)
  );
}

function colorSpread(color: RgbaColor): number {
  return Math.max(color.r, color.g, color.b) - Math.min(color.r, color.g, color.b);
}

const CREAM_BANNER_STYLE_RE =
  /(?:#fffbeb|#fefce8|#fdf6e3|#fff8e1|#fffff0|\bivory\b|\blinen\b|\boldlace\b|\bfloralwhite\b|\bcornsilk\b|\bseashell\b|rgb\(\s*25[0-5]\s*,\s*(?:24[5-9]|25[0-5])\s*,\s*(?:22[5-9]|23[0-9]|24[0-5]))/i;
const LOADER_ELEMENT_SELECTOR =
  '.blockUI.blockMsg, .blockUI.blockPage, .blockUI.blockElement, .dataTables_processing, #loader, #loading, .loading, #ajaxLoader';
const PROCESSING_TEXT_RE = /\b(?:processing|please wait|loading)\b/i;

function isCreamBannerBackground(
  color: RgbaColor | null,
  inlineStyle: string,
  backgroundImage: string,
): boolean {
  if (CREAM_BANNER_STYLE_RE.test(inlineStyle) || CREAM_BANNER_STYLE_RE.test(backgroundImage)) {
    return true;
  }
  if (!color || color.a <= 0.5) {
    return false;
  }
  return (
    color.r >= 245 &&
    color.g >= 240 &&
    color.b >= 225 &&
    color.b <= 246 &&
    color.r - color.b >= 8
  );
}

function isWarningPastelBackground(color: RgbaColor | null): boolean {
  if (!color || color.a <= 0.5) {
    return false;
  }
  return (
    color.r > 210 &&
    color.g > 180 &&
    color.b >= 140 &&
    color.b < 225 &&
    color.r - color.b >= 30
  );
}

function isLightOrPastelBackground(color: RgbaColor | null): boolean {
  if (!color || color.a <= 0.5) {
    return false;
  }
  const lum = perceivedLuminance(color);
  if (lum > 0.62 && colorSpread(color) < 40) {
    return true;
  }
  const minChannel = Math.min(color.r, color.g, color.b);
  return lum > 0.72 && minChannel >= 140;
}

function isLowLuminanceDarkText(color: RgbaColor | null): boolean {
  if (!color || color.a <= 0.2) {
    return false;
  }
  const lum = relativeLuminance(color);
  if (lum >= 0.35) {
    return false;
  }
  // Preserve vibrant mid-luminance accent text (e.g., #fb7185 status labels)
  if (lum >= 0.25 && colorSpread(color) >= 60) {
    return false;
  }
  return true;
}

function hasCheckableText(el: HTMLElement): boolean {
  for (const child of el.childNodes) {
    if (child.nodeType === 3 && (child.textContent?.trim() ?? '') !== '') {
      return true;
    }
  }
  return (
    TEXT_ELEMENT_TAGS.has(el.tagName.toUpperCase()) &&
    (el.textContent?.trim() ?? '') !== ''
  );
}

function shouldSkipElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (SKIP_TAGS.has(tag) || /^VTOP-HELPER-/i.test(tag)) {
    return true;
  }
  if (el.closest(OWN_HOST_SELECTOR) !== null) {
    return true;
  }
  if (
    el.hasAttribute('data-vtop-privacy-eye') ||
    el.hasAttribute('data-vtop-privacy-toggle-all') ||
    el.hasAttribute('data-vtop-privacy-course-toggle')
  ) {
    return true;
  }
  if (
    el.closest('#captchaBlock, .g-recaptcha') !== null ||
    el.matches('[class*="sa-"], [class*="swal-icon"], [class*="swal2-icon"], [class*="swal2-success"], [class*="swal2-x-mark"]')
  ) {
    return true;
  }
  if (
    el.closest('[data-vh-weekend-table="true"], [data-vh-weekend-shell="true"]') !== null &&
    !el.hasAttribute('data-vh-weekend-table') &&
    !el.hasAttribute('data-vh-weekend-shell')
  ) {
    return true;
  }
  if (tag === 'TD' && el.matches('#timeTableStyle td[bgcolor="#CCFF33" i]')) {
    return true;
  }
  return false;
}

function ensureStyleElement(doc: Document, attrValue: string, cssText: string): void {
  const targetParent = doc.body ?? doc.head ?? doc.documentElement;
  if (!targetParent) {
    return;
  }
  const existing = doc.querySelector(`style[${DARK_STYLE_ATTR}="${attrValue}"]`);
  if (existing) {
    if (existing.textContent !== cssText) {
      existing.textContent = cssText;
    }
    if (existing.parentElement !== targetParent || targetParent.lastElementChild !== existing) {
      targetParent.appendChild(existing);
    }
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(DARK_STYLE_ATTR, attrValue);
  style.textContent = cssText;
  targetParent.appendChild(style);
}

function isHtmlElement(el: Element, win: Window): el is HTMLElement {
  const winCtor = (win as Window & { HTMLElement?: typeof HTMLElement }).HTMLElement;
  return (
    (winCtor !== undefined && el instanceof winCtor) ||
    (typeof HTMLElement !== 'undefined' && el instanceof HTMLElement)
  );
}

const HOVER_BOUND_ATTR = 'data-vh-sidebar-hover';
const SIDEBAR_ITEM_SELECTOR = '#sidePanel .btn-group-vertical > *';
const SNAPSHOT_CANDIDATE_SELECTOR =
  '#sidePanel .dropdown-menu, #sidePanel .SideBarMenuDropDown, #sidePanel [id*="Flyout" i], #sidePanel .btn-group-vertical > *, #expandedSideBar, .offcanvas, .dropdown-menu, [role="menu"]';
const HOVER_OPEN_DELAY_MS = 160;
const HOVER_CLOSE_DELAY_MS = 150;
const HOVER_COOLDOWN_MS = 700;
const VERIFY_MS = 450;

const hoverCleanups = new WeakMap<Document, () => void>();
const modalObserverCleanups = new WeakMap<Document, () => void>();

/**
 * Opens sidebar dropdown items on hover with a leave grace period while skipping direct
 * navigation links, full-DOM `*` scans, and items already shown via CSS :hover.
 */
function bindSidebarHover(doc: Document): void {
  const root = doc.documentElement;
  if (root.hasAttribute(HOVER_BOUND_ATTR)) {
    return;
  }
  hoverCleanups.get(doc)?.();

  const win = doc.defaultView;
  if (!win || typeof win.matchMedia !== 'function' || !win.matchMedia('(hover: hover)').matches) {
    return;
  }
  root.setAttribute(HOVER_BOUND_ATTR, 'true');

  type Snapshot = Map<Element, number>;
  const panels = new WeakMap<HTMLElement, Element>();
  const panelToItem = new WeakMap<Element, HTMLElement>();
  const closeTimers = new WeakMap<HTMLElement, number>();
  const activeCloseTimerIds = new Set<number>();
  const pendingTimers = new Set<number>();
  const hoverOpened = new WeakSet<HTMLElement>();
  const clickPinned = new WeakSet<HTMLElement>();
  let openItem: HTMLElement | null = null;
  let timer: number | undefined;
  let busyUntil = 0;

  const scheduleTimer = (fn: () => void, ms: number): number => {
    const id = win.setTimeout(() => {
      pendingTimers.delete(id);
      fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  };

  const debug = (...args: unknown[]): void => {
    try {
      if (win.localStorage.getItem('vhHoverDebug') === '1') {
        console.debug('[vh-hover]', ...args);
      }
    } catch {
      /* ignore */
    }
  };

  const itemFrom = (target: EventTarget | null): HTMLElement | null => {
    const el = target as Element | null;
    if (!el || typeof el.closest !== 'function') {
      return null;
    }
    return el.closest(SIDEBAR_ITEM_SELECTOR) as HTMLElement | null;
  };

  const trackedItemFromPanel = (target: EventTarget | null): HTMLElement | null => {
    let cur = target as Element | null;
    while (cur) {
      const owner = panelToItem.get(cur);
      if (owner) {
        return owner;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const isShown = (el: Element): boolean => {
    const h = el as HTMLElement;
    return el.isConnected && h.offsetWidth > 0 && h.offsetHeight > 0;
  };

  const findInlineMenu = (item: HTMLElement): Element | null => {
    for (const child of item.children) {
      if (
        child.classList.contains('dropdown-menu') ||
        child.classList.contains('SideBarMenuDropDown')
      ) {
        return child;
      }
    }
    return null;
  };

  const clickTrigger = (item: HTMLElement): HTMLElement => {
    if (item.matches('a, button, .btn')) {
      return item;
    }
    const trigger = item.querySelector(
      ':scope > button, :scope > a, :scope > .btn, [data-bs-toggle]',
    );
    return trigger instanceof HTMLElement ? trigger : item;
  };

  const isDirectNavLink = (item: HTMLElement, trigger: HTMLElement): boolean => {
    if (item.hasAttribute('data-url') || trigger.hasAttribute('data-url')) {
      return true;
    }
    if (trigger.tagName === 'A') {
      const hasPopup =
        trigger.hasAttribute('data-bs-toggle') ||
        trigger.getAttribute('aria-haspopup') === 'true' ||
        trigger.classList.contains('dropdown-toggle');
      if (!hasPopup && !trigger.classList.contains('SideBarMenuBtn')) {
        return true;
      }
    }
    const hasDropdownCapability =
      findInlineMenu(item) !== null ||
      trigger.hasAttribute('data-bs-toggle') ||
      trigger.hasAttribute('aria-haspopup') ||
      trigger.classList.contains('SideBarMenuBtn') ||
      trigger.classList.contains('dropdown-toggle') ||
      trigger.tagName === 'BUTTON' ||
      trigger.classList.contains('btn');
    return !hasDropdownCapability;
  };

  const snapshot = (): Snapshot => {
    const map: Snapshot = new Map();
    if (!doc.body) {
      return map;
    }
    const core = doc.getElementById('core-container');
    const palette = doc.getElementById('vh-palette');
    for (const el of doc.body.querySelectorAll<HTMLElement>(SNAPSHOT_CANDIDATE_SELECTOR)) {
      if (
        el.offsetWidth > 0 &&
        el.offsetHeight > 0 &&
        !(core && core.contains(el)) &&
        !(palette && palette.contains(el))
      ) {
        map.set(el, el.offsetWidth * el.offsetHeight);
      }
    }
    return map;
  };

  /** Largest element that became visible or hidden between two snapshots. */
  const biggestChange = (before: Snapshot, after: Snapshot): Element | null => {
    let best: Element | null = null;
    let bestArea = 0;
    for (const [el, area] of after) {
      if (!before.has(el) && area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    for (const [el, area] of before) {
      if (!after.has(el) && el.isConnected && area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best;
  };

  const registerPanel = (item: HTMLElement, cand: Element | null): void => {
    if (!cand || cand === item) {
      return;
    }
    panels.set(item, cand);
    panelToItem.set(cand, item);
  };

  const isOpen = (item: HTMLElement): boolean => {
    const inlineMenu = findInlineMenu(item);
    if (inlineMenu && isShown(inlineMenu)) {
      return true;
    }
    const panel = panels.get(item);
    if (panel && panel.isConnected) {
      return isShown(panel);
    }
    const trigger = clickTrigger(item);
    const expanded = trigger.getAttribute('aria-expanded') ?? item.getAttribute('aria-expanded');
    if (expanded !== null) {
      return expanded === 'true';
    }
    if (/\b(show|open|expanded)\b/.test(item.className)) {
      return true;
    }
    return item === openItem;
  };

  const cancelCloseTimer = (item: HTMLElement): void => {
    const existing = closeTimers.get(item);
    if (existing !== undefined) {
      win.clearTimeout(existing);
      activeCloseTimerIds.delete(existing);
      closeTimers.delete(item);
    }
  };

  const isPointerOverItemOrPanel = (item: HTMLElement): boolean => {
    if (item.matches(':hover')) {
      return true;
    }
    const panel = panels.get(item);
    return Boolean(panel && panel.isConnected && panel.matches(':hover'));
  };

  const scheduleHoverClose = (item: HTMLElement): void => {
    if (!hoverOpened.has(item) || clickPinned.has(item)) {
      return;
    }
    cancelCloseTimer(item);
    const tid = win.setTimeout(() => {
      activeCloseTimerIds.delete(tid);
      closeTimers.delete(item);
      if (
        !item.isConnected ||
        !hoverOpened.has(item) ||
        clickPinned.has(item) ||
        isPointerOverItemOrPanel(item)
      ) {
        return;
      }
      if (isOpen(item)) {
        hoverOpened.delete(item);
        if (openItem === item) {
          openItem = null;
        }
        clickTrigger(item).click();
      }
    }, HOVER_CLOSE_DELAY_MS);
    activeCloseTimerIds.add(tid);
    closeTimers.set(item, tid);
  };

  const clampSidebarFlyout = (menu: Element | null): void => {
    if (!(menu instanceof HTMLElement) || !menu.isConnected) {
      return;
    }
    const vh = win.innerHeight || 0;
    if (vh <= 0) {
      return;
    }
    menu.style.removeProperty('--vh-flyout-shift');
    const rect = menu.getBoundingClientRect();
    if (rect.height <= 0 && menu.offsetHeight <= 0) {
      return;
    }
    const nav = doc.querySelector('#vtopHeader');
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const headerBottom =
      navRect && navRect.bottom > 0 ? Math.ceil(navRect.bottom) + 4 : 70;
    const maxBottom = vh - 12;
    let delta = 0;
    if (rect.bottom > maxBottom) {
      const shiftUp = rect.bottom - maxBottom;
      const roomAbove = Math.max(0, rect.top - headerBottom);
      delta = -Math.min(shiftUp, roomAbove);
    } else if (rect.top < headerBottom) {
      delta = headerBottom - rect.top;
    }
    if (Math.abs(delta) >= 1) {
      menu.style.setProperty('--vh-flyout-shift', `${Math.round(delta)}px`);
    }
  };

  const clampItemMenuSoon = (item: HTMLElement): void => {
    const inlineMenu = findInlineMenu(item);
    if (inlineMenu) {
      clampSidebarFlyout(inlineMenu);
    }
    scheduleTimer(() => {
      if (!item.isConnected) {
        return;
      }
      clampSidebarFlyout(findInlineMenu(item) ?? panels.get(item) ?? null);
    }, 16);
  };

  const clampAllVisibleFlyouts = (): void => {
    for (const el of doc.querySelectorAll(
      '#sidePanel .SideBarMenuDropDown, #sidePanel .btn-group.dropend > .dropdown-menu',
    )) {
      if (el instanceof HTMLElement && isShown(el)) {
        clampSidebarFlyout(el);
      }
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    const item = itemFrom(event.target);
    if (item) {
      clampItemMenuSoon(item);
    }
  };

  // Real (trusted) clicks: update pinned state and learn the item's menu element.
  const onDocClick = (event: MouseEvent) => {
    const targetEl = event.target as Element | null;
    const item = itemFrom(targetEl);
    if (item && !targetEl?.closest('.dropdown-menu, .SideBarMenuDropDown')) {
      scheduleTimer(() => clampItemMenuSoon(item), 30);
    }
    if (!event.isTrusted) {
      return;
    }
    if (item && targetEl?.closest('.dropdown-menu, .SideBarMenuDropDown')) {
      cancelCloseTimer(item);
      hoverOpened.delete(item);
      clickPinned.delete(item);
      if (openItem === item) {
        openItem = null;
      }
      return;
    }
    if (item) {
      cancelCloseTimer(item);
      hoverOpened.delete(item);
      if (clickPinned.has(item)) {
        clickPinned.delete(item);
      } else {
        clickPinned.add(item);
      }
    }
    openItem = item ? (item === openItem ? null : item) : null;
    busyUntil = win.performance.now() + 250;
    if (item) {
      const before = snapshot();
      scheduleTimer(() => {
        const cand = biggestChange(before, snapshot());
        registerPanel(item, cand);
        debug('learned from click', !!cand);
      }, VERIFY_MS);
    }
  };

  const onMouseOver = (event: MouseEvent) => {
    const panelOwner = trackedItemFromPanel(event.target);
    if (panelOwner) {
      cancelCloseTimer(panelOwner);
    }
    const rawItem = itemFrom(event.target);
    const item = panelOwner && rawItem !== panelOwner ? null : rawItem;
    if (!item) {
      return;
    }
    cancelCloseTimer(item);
    clampItemMenuSoon(item);
    if (itemFrom(event.relatedTarget) === item) {
      return;
    }
    const trigger = clickTrigger(item);
    if (isDirectNavLink(item, trigger)) {
      return;
    }
    if (timer !== undefined) {
      win.clearTimeout(timer);
      pendingTimers.delete(timer);
    }
    timer = scheduleTimer(() => {
      if (!item.isConnected || !isPointerOverItemOrPanel(item)) {
        return;
      }
      const now = win.performance.now();
      if (now < busyUntil || isOpen(item)) {
        clampItemMenuSoon(item);
        debug('skip', now < busyUntil ? 'cooldown' : 'already open');
        return;
      }
      busyUntil = now + HOVER_COOLDOWN_MS;
      openItem = item;
      hoverOpened.add(item);
      const before = snapshot();
      debug('hover-click');
      trigger.click();
      const syncCand = biggestChange(before, snapshot());
      registerPanel(item, syncCand);
      clampSidebarFlyout(syncCand);
      scheduleTimer(() => {
        const cand = biggestChange(before, snapshot());
        registerPanel(item, cand);
        clampSidebarFlyout(cand);
        const closedIt = !!cand && !isShown(cand);
        debug('verify', !!cand, closedIt ? 'we closed it -> reopening' : 'ok');
        if (closedIt && item.isConnected && isPointerOverItemOrPanel(item)) {
          busyUntil = win.performance.now() + HOVER_COOLDOWN_MS;
          openItem = item;
          trigger.click();
        }
      }, VERIFY_MS);
    }, HOVER_OPEN_DELAY_MS);
  };

  const onMouseOut = (event: MouseEvent) => {
    const related = event.relatedTarget as Node | null;
    const item = trackedItemFromPanel(event.target) ?? itemFrom(event.target);
    if (!item) {
      return;
    }
    const panel = panels.get(item);
    if (
      related &&
      (item.contains(related) || (panel && panel.contains(related)))
    ) {
      return;
    }
    if (itemFrom(event.target) === item && timer !== undefined) {
      win.clearTimeout(timer);
      pendingTimers.delete(timer);
    }
    scheduleHoverClose(item);
  };

  win.addEventListener('resize', clampAllVisibleFlyouts);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('click', onDocClick, true);
  doc.addEventListener('mouseover', onMouseOver);
  doc.addEventListener('mouseout', onMouseOut);

  hoverCleanups.set(doc, () => {
    win.removeEventListener('resize', clampAllVisibleFlyouts);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('click', onDocClick, true);
    doc.removeEventListener('mouseover', onMouseOver);
    doc.removeEventListener('mouseout', onMouseOut);
    if (timer !== undefined) {
      win.clearTimeout(timer);
    }
    for (const id of pendingTimers) {
      win.clearTimeout(id);
    }
    pendingTimers.clear();
    for (const id of activeCloseTimerIds) {
      win.clearTimeout(id);
    }
    activeCloseTimerIds.clear();
    root.removeAttribute(HOVER_BOUND_ATTR);
    hoverCleanups.delete(doc);
  });
}

/**
 * Runtime computed-style sanitizer for AJAX-injected VTOP fragments whose inline
 * or local <style> tags evade static CSS overrides. Safe and idempotent inside router.suppress().
 */
export function sanitizeDarkModeDom(doc: Document): void {
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (!win || !doc.body || doc.documentElement.dataset.vtopDark !== 'true') {
    return;
  }

  const roots = doc.querySelectorAll(SANITIZE_SCOPE_SELECTOR);
  if (roots.length === 0) {
    return;
  }

  const candidates = new Set<HTMLElement>();
  for (const root of roots) {
    if (isHtmlElement(root, win)) {
      candidates.add(root);
    }
    for (const desc of root.querySelectorAll('*')) {
      if (isHtmlElement(desc, win)) {
        candidates.add(desc);
      }
    }
  }
  for (const child of doc.body.children) {
    if (isHtmlElement(child, win) && !shouldSkipElement(child)) {
      const childStyle = (child.getAttribute('style') ?? '').toLowerCase();
      const childText = (child.textContent ?? '').replace(/\s+/g, ' ').trim();
      const pos = win.getComputedStyle(child).position;
      if (
        child.matches(LOADER_ELEMENT_SELECTOR) ||
        ((pos === 'fixed' || pos === 'absolute' || childStyle.includes('position: fixed')) &&
          childText.length > 0 &&
          childText.length <= 80 &&
          PROCESSING_TEXT_RE.test(childText))
      ) {
        candidates.add(child);
      }
    }
  }

  for (const el of candidates) {
    if (shouldSkipElement(el)) {
      continue;
    }

    const tag = el.tagName.toUpperCase();
    const isCheckboxOrRadio =
      tag === 'INPUT' &&
      /^(checkbox|radio)$/i.test(el.getAttribute('type') ?? '');
    if (isCheckboxOrRadio) {
      continue;
    }

    const computed = win.getComputedStyle(el);
    const bgColor = parseCssColor(computed.backgroundColor);
    const inlineStyle = el.getAttribute('style') ?? '';

    const isProcessingOverlay =
      el.matches(LOADER_ELEMENT_SELECTOR) ||
      (el.parentElement === doc.body &&
        !el.matches('#page_outline, .modal-backdrop, .sweet-alert, .swal2-container, .swal-overlay') &&
        (win.getComputedStyle(el).position === 'fixed' ||
          inlineStyle.toLowerCase().includes('position: fixed')) &&
        PROCESSING_TEXT_RE.test((el.textContent ?? '').trim()) &&
        (el.textContent?.trim().length ?? 0) <= 80);

    const hasSemanticAlertClass = el.matches(
      '.alert, .alert-warning, .alert-info, .alert-success, .alert-danger, .alert-secondary, .alert-primary, .alert-light',
    );
    const insideSweetAlertText =
      el.closest('.sweet-alert, .swal-modal, .swal2-popup') !== null &&
      !el.matches(
        '.sweet-alert, .swal-modal, .swal2-popup, button, input, select, textarea',
      );
    if (!hasSemanticAlertClass && !el.hasAttribute(DARK_SURFACE_ATTR)) {
      if (isProcessingOverlay && !el.classList.contains('blockOverlay')) {
        el.setAttribute(DARK_SURFACE_ATTR, 'loader');
        el.setAttribute(DARK_TEXT_ATTR, 'light');
      } else if (insideSweetAlertText) {
        if (
          isWarningPastelBackground(bgColor) ||
          isLightOrPastelBackground(bgColor)
        ) {
          el.setAttribute(DARK_SURFACE_ATTR, 'transparent');
          el.setAttribute(DARK_TEXT_ATTR, 'light');
        }
      } else if (isWarningPastelBackground(bgColor)) {
        el.setAttribute(DARK_SURFACE_ATTR, 'warning');
      } else if (isCreamBannerBackground(bgColor, inlineStyle, computed.backgroundImage)) {
        el.setAttribute(DARK_SURFACE_ATTR, 'banner');
      } else if (isLightOrPastelBackground(bgColor)) {
        el.setAttribute(
          DARK_SURFACE_ATTR,
          TABLE_CELL_TAGS.has(tag) ? 'cell' : 'elevated',
        );
      }
    }

    // Do not force light text onto elements that intentionally kept a bright colored background.
    const keptBrightBg =
      !el.hasAttribute(DARK_SURFACE_ATTR) &&
      bgColor !== null &&
      bgColor.a > 0.5 &&
      perceivedLuminance(bgColor) > 0.55;

    if (
      !keptBrightBg &&
      !el.hasAttribute(DARK_TEXT_ATTR) &&
      hasCheckableText(el)
    ) {
      const fgColor = parseCssColor(computed.color);
      if (isLowLuminanceDarkText(fgColor)) {
        el.setAttribute(DARK_TEXT_ATTR, 'light');
      }
    }
  }
}

const OUTING_SURFACE_ATTR = 'data-vh-outing-surface';
const WEEKEND_TABLE_ATTR = 'data-vh-weekend-table';
const WEEKEND_SHELL_ATTR = 'data-vh-weekend-shell';

export function findWeekendOutingTable(root: HTMLElement): HTMLElement | null {
  let isWeekendPage = false;
  for (const heading of root.querySelectorAll(
    'h1, h2, h3, h4, .box-title, .box-header, .card-title, .card-header',
  )) {
    if (/weekend\s+outing/i.test(heading.textContent ?? '')) {
      isWeekendPage = true;
      break;
    }
  }
  for (const table of root.querySelectorAll('table')) {
    if (
      !(table instanceof HTMLElement) ||
      table.classList.contains('tt-table') ||
      table.classList.contains('customTable') ||
      table.classList.contains('customTable-level1') ||
      table.closest('.dataTables_wrapper') !== null
    ) {
      continue;
    }
    const hasFields =
      table.querySelector(
        'select, textarea, input:not([type="hidden"]):not([type="submit"]):not([type="button"])',
      ) !== null;
    if (!hasFields) {
      continue;
    }
    if (/place of visit|choose time/i.test(table.textContent ?? '') || isWeekendPage) {
      return table;
    }
  }
  return null;
}

/**
 * Tag Weekend Outing form <table> (and neutralize empty/enclosing <form> shells)
 * plus Hostel Leave Outings wrappers so both Light and Dark themes render crisp cards.
 */
function syncOutingDomAttributes(doc: Document): void {
  const activeTables = new Set<HTMLElement>();
  const activeShells = new Set<HTMLElement>();
  const activeSurfaces = new Set<HTMLElement>();

  const roots = doc.querySelectorAll(SANITIZE_SCOPE_SELECTOR);
  for (const root of roots) {
    if (!(root instanceof HTMLElement)) {
      continue;
    }

    const leaveWraps = root.classList.contains('ls-wrap')
      ? [root]
      : [...root.querySelectorAll('.ls-wrap')];
    for (const wrap of leaveWraps) {
      if (wrap instanceof HTMLElement) {
        activeSurfaces.add(root);
        const pageWrap = wrap.closest('#b5-pagewrapper, #page-wrapper, #main-section');
        if (pageWrap instanceof HTMLElement) {
          activeSurfaces.add(pageWrap);
        }
      }
    }

    const weekendTable = findWeekendOutingTable(root);
    if (weekendTable) {
      activeTables.add(weekendTable);
      activeSurfaces.add(root);
      const pageWrap = weekendTable.closest('#b5-pagewrapper, #page-wrapper, #main-section');
      if (pageWrap instanceof HTMLElement) {
        activeSurfaces.add(pageWrap);
      }
      const core = doc.querySelector('#core-container');
      if (core instanceof HTMLElement) {
        activeSurfaces.add(core);
      }
      for (const form of root.querySelectorAll('form')) {
        if (
          form instanceof HTMLFormElement &&
          form.id !== 'logoutForm1' &&
          !form.closest('nav#vtopHeader')
        ) {
          activeShells.add(form);
        }
      }
    }
  }

  for (const el of doc.querySelectorAll(`[${WEEKEND_TABLE_ATTR}]`)) {
    if (!(el instanceof HTMLElement) || !activeTables.has(el)) {
      el.removeAttribute(WEEKEND_TABLE_ATTR);
    }
  }
  for (const el of doc.querySelectorAll(`[${WEEKEND_SHELL_ATTR}]`)) {
    if (!(el instanceof HTMLElement) || !activeShells.has(el)) {
      el.removeAttribute(WEEKEND_SHELL_ATTR);
    }
  }
  for (const el of doc.querySelectorAll(`[${OUTING_SURFACE_ATTR}]`)) {
    if (!(el instanceof HTMLElement) || !activeSurfaces.has(el)) {
      el.removeAttribute(OUTING_SURFACE_ATTR);
    }
  }

  for (const table of activeTables) {
    if (table.getAttribute(WEEKEND_TABLE_ATTR) !== 'true') {
      table.setAttribute(WEEKEND_TABLE_ATTR, 'true');
    }
  }
  for (const shell of activeShells) {
    if (shell.getAttribute(WEEKEND_SHELL_ATTR) !== 'true') {
      shell.setAttribute(WEEKEND_SHELL_ATTR, 'true');
    }
  }
  for (const surface of activeSurfaces) {
    if (surface.getAttribute(OUTING_SURFACE_ATTR) !== 'true') {
      surface.setAttribute(OUTING_SURFACE_ATTR, 'true');
    }
  }
}

const HOISTED_MODAL_ATTR = 'data-vh-hoisted-modal';
const MODAL_OBSERVER_ATTR = 'data-vh-modal-observer';
const hoistedModalAnchors = new WeakMap<HTMLElement, Comment>();

function isModalShown(modal: HTMLElement): boolean {
  if (modal.classList.contains('show')) {
    return true;
  }
  const inlineDisplay = modal.style.display?.trim().toLowerCase() ?? '';
  return inlineDisplay !== '' && inlineDisplay !== 'none';
}

function removeHoistedModal(modal: HTMLElement): void {
  const anchor = hoistedModalAnchors.get(modal);
  if (anchor && anchor.isConnected) {
    anchor.parentNode?.removeChild(anchor);
  }
  hoistedModalAnchors.delete(modal);
  modal.remove();
}

/**
 * Hoist open Bootstrap modals nested inside #page-wrapper / .card directly under
 * document.body so parent stacking contexts never trap them below .modal-backdrop.
 * Keeps closed hoisted modals on the same page for re-opening and removes them when
 * their source view is replaced or duplicated.
 */
function syncShownModals(doc: Document): void {
  if (!doc.body) {
    return;
  }
  for (const hoisted of doc.querySelectorAll(`[${HOISTED_MODAL_ATTR}="true"]`)) {
    if (!(hoisted instanceof HTMLElement)) {
      continue;
    }
    const anchor = hoistedModalAnchors.get(hoisted);
    const originGone = anchor ? !anchor.isConnected : !doc.body.contains(hoisted);
    if (!isModalShown(hoisted) && originGone) {
      removeHoistedModal(hoisted);
    }
  }
  const nestedModals = doc.querySelectorAll(
    '#core-container .modal, #page-wrapper .modal, #pageHolder .modal, #page-holder .modal, #b5-pagewrapper .modal, .card .modal',
  );
  for (const modal of nestedModals) {
    if (
      !(modal instanceof HTMLElement) ||
      modal.parentElement === doc.body ||
      !isModalShown(modal)
    ) {
      continue;
    }
    if (modal.id) {
      for (const existing of doc.querySelectorAll(`body > [${HOISTED_MODAL_ATTR}="true"]`)) {
        if (existing instanceof HTMLElement && existing !== modal && existing.id === modal.id) {
          removeHoistedModal(existing);
        }
      }
    }
    const originParent = modal.parentElement;
    if (originParent) {
      const anchor = doc.createComment('vh-modal-anchor');
      originParent.replaceChild(anchor, modal);
      hoistedModalAnchors.set(modal, anchor);
    }
    modal.setAttribute(HOISTED_MODAL_ATTR, 'true');
    doc.body.appendChild(modal);
  }
}

function bindModalObserver(doc: Document): void {
  const root = doc.documentElement;
  if (root.hasAttribute(MODAL_OBSERVER_ATTR) || !doc.body || typeof MutationObserver === 'undefined') {
    return;
  }
  modalObserverCleanups.get(doc)?.();
  root.setAttribute(MODAL_OBSERVER_ATTR, 'true');
  const observer = new MutationObserver((records) => {
    const hasHoisted = doc.querySelector(`[${HOISTED_MODAL_ATTR}="true"]`) !== null;
    const shouldSync = records.some((record) => {
      const target = record.target;
      if (target instanceof HTMLElement && target.classList.contains('modal')) {
        return true;
      }
      if (hasHoisted && record.removedNodes.length > 0) {
        return true;
      }
      for (const added of record.addedNodes) {
        if (
          added instanceof HTMLElement &&
          (added.classList.contains('modal') || added.querySelector('.modal') !== null)
        ) {
          return true;
        }
      }
      return false;
    });
    if (shouldSync) {
      syncShownModals(doc);
    }
  });
  observer.observe(doc.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
  });
  modalObserverCleanups.set(doc, () => {
    observer.disconnect();
    root.removeAttribute(MODAL_OBSERVER_ATTR);
    modalObserverCleanups.delete(doc);
  });
}

/** Stop and disconnect sidebar hover & modal observers/listeners on a Document. */
export function stopDarkModeObservers(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) {
    return;
  }
  hoverCleanups.get(doc)?.();
  modalObserverCleanups.get(doc)?.();
}

/**
 * Start dark-mode/chrome interactive observers (sidebar hover + modal hoisting)
 * and return an explicit cleanup callback for content-script invalidation.
 */
export function startDarkModeObservers(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (!doc) {
    return () => {};
  }
  bindSidebarHover(doc);
  bindModalObserver(doc);
  return () => {
    stopDarkModeObservers(doc);
  };
}

export function clearDarkModeDomAttributes(doc: Document): void {
  for (const el of doc.querySelectorAll(
    `[${DARK_SURFACE_ATTR}], [${DARK_TEXT_ATTR}]`,
  )) {
    el.removeAttribute(DARK_SURFACE_ATTR);
    el.removeAttribute(DARK_TEXT_ATTR);
  }
}

/**
 * Inject scoped dark-mode CSS custom properties, toggle html[data-vtop-dark],
 * and run the computed-style DOM sanitizer (or clean up when disabled).
 * Safe to invoke at document_start before <body> exists.
 */
export function applyDarkMode(doc: Document, enabled: boolean): void {
  bindSidebarHover(doc);
  bindModalObserver(doc);
  ensureStyleElement(doc, DARK_STYLE_VALUE, DARK_THEME_CSS + SLEEK_CSS + OUTING_CSS + CHROME_CSS);
  syncOutingDomAttributes(doc);
  syncShownModals(doc);
  if (enabled) {
    doc.documentElement.dataset.vtopDark = 'true';
    sanitizeDarkModeDom(doc);
  } else {
    delete doc.documentElement.dataset.vtopDark;
    clearDarkModeDomAttributes(doc);
  }
}
