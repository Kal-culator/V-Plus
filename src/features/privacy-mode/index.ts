import type { VitapAdapter } from '../../adapters/vitap';
import { PRIVACY_CSS } from './privacyCss';

export interface PrivacyOptions {
  enabled: boolean;
  peek: boolean;
  includeIdentity: boolean;
}

const PRIVACY_STYLE_ATTR = 'data-vtop-helper-style';
const PRIVACY_STYLE_VALUE = 'privacy';
const MASK_ATTR = 'data-vtop-privacy-mask';
const WRAPPED_ATTR = 'data-vtop-privacy-wrapped';
const CONTENT_ATTR = 'data-vtop-privacy-content';
const EYE_ATTR = 'data-vtop-privacy-eye';
const COL_ATTR = 'data-vtop-privacy-col';
const TOOLBAR_ATTR = 'data-vtop-privacy-toolbar';
const TOGGLE_ALL_ATTR = 'data-vtop-privacy-toggle-all';
const COURSE_TOGGLE_ATTR = 'data-vtop-privacy-course-toggle';
const PEEKED_ATTR = 'data-vtop-privacy-peeked';

const SVG_NS = 'http://www.w3.org/2000/svg';

const peekClickBoundDocs = new WeakSet<Document>();

function createEyeSvg(doc: Document, revealed: boolean): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const outline = doc.createElementNS(SVG_NS, 'path');
  outline.setAttribute(
    'd',
    'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z',
  );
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

function setEyeButtonState(doc: Document, eyeBtn: HTMLButtonElement, revealed: boolean): void {
  const nextPressed = revealed ? 'true' : 'false';
  const nextLabel = revealed ? 'Hide value' : 'Reveal value';
  if (
    eyeBtn.getAttribute('aria-pressed') === nextPressed &&
    eyeBtn.getAttribute('aria-label') === nextLabel &&
    eyeBtn.firstElementChild !== null
  ) {
    return;
  }
  eyeBtn.setAttribute('aria-pressed', nextPressed);
  eyeBtn.setAttribute('aria-label', nextLabel);
  eyeBtn.setAttribute('title', nextLabel);
  eyeBtn.replaceChildren(createEyeSvg(doc, revealed));
}

function shouldWrapWithEyeToggle(el: HTMLElement): boolean {
  if (el.tagName === 'IMG') {
    return false;
  }
  if ((el.textContent?.trim() ?? '') === '') {
    return false;
  }
  if (el.closest('#vtopHeader')) {
    return false;
  }
  return true;
}

function wrapContentOnly(doc: Document, el: HTMLElement): void {
  if (
    el.getAttribute(WRAPPED_ATTR) === 'true' ||
    el.querySelector(`:scope > [${CONTENT_ATTR}="true"]`) !== null ||
    !shouldWrapWithEyeToggle(el)
  ) {
    return;
  }

  const contentSpan = doc.createElement('span');
  contentSpan.setAttribute(CONTENT_ATTR, 'true');
  while (el.firstChild) {
    contentSpan.appendChild(el.firstChild);
  }

  el.appendChild(contentSpan);
  el.setAttribute(WRAPPED_ATTR, 'true');
}

function createEyeButton(
  doc: Document,
  scope: 'row' | 'item',
  revealed: boolean,
): HTMLButtonElement {
  const eyeBtn = doc.createElement('button');
  eyeBtn.type = 'button';
  eyeBtn.setAttribute(EYE_ATTR, 'true');
  eyeBtn.setAttribute('data-vtop-privacy-scope', scope);
  setEyeButtonState(doc, eyeBtn, revealed);
  return eyeBtn;
}

function attachEyeButton(
  doc: Document,
  el: HTMLElement,
  scope: 'row' | 'item',
): void {
  if (el.querySelector(`:scope > [${EYE_ATTR}="true"]`)) {
    return;
  }
  el.appendChild(
    createEyeButton(doc, scope, el.getAttribute(PEEKED_ATTR) === 'true'),
  );
}

function setToggleTextButtonState(
  btn: HTMLButtonElement,
  revealed: boolean,
): void {
  const nextText = revealed ? 'Hide All' : 'Show All';
  const nextPressed = revealed ? 'true' : 'false';
  if (btn.textContent !== nextText) {
    btn.textContent = nextText;
  }
  if (btn.getAttribute('aria-pressed') !== nextPressed) {
    btn.setAttribute('aria-pressed', nextPressed);
  }
}

function attachMarksRowEyeColumn(
  doc: Document,
  row: HTMLTableRowElement,
  rowCells: HTMLElement[],
): void {
  const level1Table = row.closest('table.customTable-level1');
  if (level1Table) {
    const headerRow = level1Table.querySelector('tr.tableHeader-level1');
    if (headerRow && !headerRow.querySelector(`[${COL_ATTR}="true"]`)) {
      const th = doc.createElement('th');
      th.setAttribute(COL_ATTR, 'true');
      th.setAttribute('scope', 'col');
      const courseToggleBtn = doc.createElement('button');
      courseToggleBtn.type = 'button';
      courseToggleBtn.setAttribute(COURSE_TOGGLE_ATTR, 'true');
      courseToggleBtn.setAttribute('aria-pressed', 'false');
      courseToggleBtn.textContent = 'Show All';
      th.appendChild(courseToggleBtn);
      headerRow.appendChild(th);
    }
  }

  let eyeCell = row.querySelector(`:scope > td[${COL_ATTR}="true"]`);
  if (!eyeCell) {
    eyeCell = doc.createElement('td');
    eyeCell.setAttribute(COL_ATTR, 'true');
    row.appendChild(eyeCell);
  }

  if (!eyeCell.querySelector(`[${EYE_ATTR}="true"]`)) {
    const rowRevealed =
      rowCells.length > 0 &&
      rowCells.every((c) => c.getAttribute(PEEKED_ATTR) === 'true');
    eyeCell.appendChild(createEyeButton(doc, 'row', rowRevealed));
  }
}

function syncMarksToggleAllButton(doc: Document): void {
  const markForm = doc.querySelector('#studentMarkView');
  if (!markForm) {
    return;
  }

  for (const courseTable of markForm.querySelectorAll('table.customTable-level1')) {
    const courseToggleBtn = courseTable.querySelector(
      `tr.tableHeader-level1 [${COURSE_TOGGLE_ATTR}="true"]`,
    );
    if (!(courseToggleBtn instanceof HTMLButtonElement)) {
      continue;
    }
    const courseEyes = [...courseTable.querySelectorAll(`[${EYE_ATTR}="true"]`)];
    const courseRevealed =
      courseEyes.length > 0 &&
      courseEyes.every((b) => b.getAttribute('aria-pressed') === 'true');
    setToggleTextButtonState(courseToggleBtn, courseRevealed);
  }

  const toggleBtn = markForm.querySelector(`[${TOGGLE_ALL_ATTR}="true"]`);
  if (toggleBtn instanceof HTMLButtonElement) {
    const eyes = [...markForm.querySelectorAll(`[${EYE_ATTR}="true"]`)];
    const summaryCourses = [
      ...markForm.querySelectorAll('#vh-marks-card details.vh-course'),
    ];
    const allEyesRevealed =
      eyes.length > 0 && eyes.every((b) => b.getAttribute('aria-pressed') === 'true');
    const allSummaryRevealed =
      summaryCourses.length === 0 ||
      summaryCourses.every((d) => d.getAttribute('data-vh-peeked') === 'true');
    setToggleTextButtonState(toggleBtn, allEyesRevealed && allSummaryRevealed);
  }
}

function setScopeRevealState(
  doc: Document,
  scopeRoot: ParentNode,
  nextRevealed: boolean,
): void {
  for (const cell of scopeRoot.querySelectorAll(`[${MASK_ATTR}="true"]`)) {
    if (nextRevealed) {
      cell.setAttribute(PEEKED_ATTR, 'true');
    } else {
      cell.removeAttribute(PEEKED_ATTR);
    }
  }
  for (const btn of scopeRoot.querySelectorAll(`[${EYE_ATTR}="true"]`)) {
    if (btn instanceof HTMLButtonElement) {
      setEyeButtonState(doc, btn, nextRevealed);
    }
  }
  if (scopeRoot === doc || (scopeRoot instanceof Element && scopeRoot.id === 'studentMarkView')) {
    for (const details of doc.querySelectorAll('#vh-marks-card details.vh-course')) {
      if (nextRevealed) {
        details.setAttribute('data-vh-peeked', 'true');
      } else {
        details.removeAttribute('data-vh-peeked');
      }
    }
  }
  syncMarksToggleAllButton(doc);
  doc.dispatchEvent(new CustomEvent('vtop-helper:privacy-updated'));
}

function ensureMarksToolbar(doc: Document): void {
  const markForm = doc.querySelector('#studentMarkView');
  if (!markForm) {
    return;
  }
  const hasMarksEyes = markForm.querySelector(`[${EYE_ATTR}="true"]`) !== null;
  if (!hasMarksEyes) {
    markForm.querySelector(`[${TOOLBAR_ATTR}="true"]`)?.remove();
    return;
  }
  let toolbar = markForm.querySelector(`[${TOOLBAR_ATTR}="true"]`);
  if (!toolbar) {
    toolbar = doc.createElement('div');
    toolbar.setAttribute(TOOLBAR_ATTR, 'true');

    const toggleAllBtn = doc.createElement('button');
    toggleAllBtn.type = 'button';
    toggleAllBtn.setAttribute(TOGGLE_ALL_ATTR, 'true');
    toggleAllBtn.setAttribute('aria-pressed', 'false');
    toggleAllBtn.textContent = 'Show All';
    toolbar.appendChild(toggleAllBtn);
  }

  const summaryChips = markForm.querySelector('#vh-marks-card .vh-chips');
  if (summaryChips) {
    if (toolbar.parentElement !== summaryChips) {
      summaryChips.prepend(toolbar);
    }
  } else {
    const tableContainer =
      markForm.querySelector('#fixedTableContainer') ??
      markForm.querySelector('table.customTable');
    if (tableContainer && toolbar.nextElementSibling !== tableContainer) {
      tableContainer.before(toolbar);
    } else if (!tableContainer && toolbar.parentElement !== markForm) {
      markForm.prepend(toolbar);
    }
  }
  syncMarksToggleAllButton(doc);
}

function removeMarksExtras(doc: Document): void {
  for (const el of doc.querySelectorAll(`[${COL_ATTR}="true"], [${TOOLBAR_ATTR}="true"]`)) {
    el.remove();
  }
}

function compareDomOrder(a: Element, b: Element): number {
  if (a === b) {
    return 0;
  }
  const pos = a.compareDocumentPosition(b);
  return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

function unwrapPrivacyElement(el: HTMLElement): void {
  const eyeBtn = el.querySelector(`:scope > [${EYE_ATTR}="true"]`);
  eyeBtn?.remove();

  const contentSpan = el.querySelector(`:scope > [${CONTENT_ATTR}="true"]`);
  if (contentSpan) {
    while (contentSpan.firstChild) {
      el.insertBefore(contentSpan.firstChild, contentSpan);
    }
    contentSpan.remove();
  }

  el.removeAttribute(WRAPPED_ATTR);
  el.removeAttribute(MASK_ATTR);
  el.removeAttribute(PEEKED_ATTR);
}

function ensurePrivacyStyle(doc: Document): void {
  if (doc.querySelector(`style[${PRIVACY_STYLE_ATTR}="${PRIVACY_STYLE_VALUE}"]`)) {
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(PRIVACY_STYLE_ATTR, PRIVACY_STYLE_VALUE);
  style.textContent = PRIVACY_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

function bindClickPeekOnce(doc: Document): void {
  if (peekClickBoundDocs.has(doc)) {
    return;
  }
  peekClickBoundDocs.add(doc);
  doc.addEventListener('vtop-helper:marks-summary-eye-toggled', () => {
    if (doc.documentElement.dataset.vtopPrivacy === 'true') {
      syncMarksToggleAllButton(doc);
    }
  });
  doc.addEventListener(
    'click',
    (event) => {
      if (doc.documentElement.dataset.vtopPrivacy !== 'true') {
        return;
      }
      const rawTarget = event.target;
      const target =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (!target) {
        return;
      }

      const toggleAllBtn = target.closest(`[${TOGGLE_ALL_ATTR}="true"]`);
      if (toggleAllBtn instanceof HTMLButtonElement) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const markForm = toggleAllBtn.closest('#studentMarkView') ?? doc;
        const nextRevealed = toggleAllBtn.getAttribute('aria-pressed') !== 'true';
        setScopeRevealState(doc, markForm, nextRevealed);
        return;
      }

      const courseToggleBtn = target.closest(`[${COURSE_TOGGLE_ATTR}="true"]`);
      if (courseToggleBtn instanceof HTMLButtonElement) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const courseTable = courseToggleBtn.closest('table.customTable-level1');
        if (!courseTable) {
          return;
        }
        const nextRevealed = courseToggleBtn.getAttribute('aria-pressed') !== 'true';
        setScopeRevealState(doc, courseTable, nextRevealed);
        return;
      }

      const eyeBtn = target.closest(`[${EYE_ATTR}="true"]`);
      if (eyeBtn instanceof HTMLButtonElement) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        const nextRevealed = eyeBtn.getAttribute('aria-pressed') !== 'true';
        const scope = eyeBtn.getAttribute('data-vtop-privacy-scope');
        const ownerRow = scope === 'row' ? eyeBtn.closest('tr') : null;

        if (ownerRow) {
          const rowMasks = ownerRow.querySelectorAll(`[${MASK_ATTR}="true"]`);
          for (const cell of rowMasks) {
            if (nextRevealed) {
              cell.setAttribute(PEEKED_ATTR, 'true');
            } else {
              cell.removeAttribute(PEEKED_ATTR);
            }
          }
        } else {
          const maskedOwner = eyeBtn.closest(`[${MASK_ATTR}="true"]`);
          if (!(maskedOwner instanceof HTMLElement)) {
            return;
          }
          if (nextRevealed) {
            maskedOwner.setAttribute(PEEKED_ATTR, 'true');
          } else {
            maskedOwner.removeAttribute(PEEKED_ATTR);
          }
        }

        setEyeButtonState(doc, eyeBtn, nextRevealed);
        syncMarksToggleAllButton(doc);
        return;
      }

      if (doc.documentElement.dataset.vtopPrivacyPeek !== 'true') {
        return;
      }
      const masked = target.closest(`[${MASK_ATTR}="true"]`);
      if (!(masked instanceof HTMLElement)) {
        return;
      }
      const nextRevealed = masked.getAttribute(PEEKED_ATTR) !== 'true';
      if (nextRevealed) {
        masked.setAttribute(PEEKED_ATTR, 'true');
      } else {
        masked.removeAttribute(PEEKED_ATTR);
      }
      const ownerRow = masked.closest('tr');
      const ownerEye =
        masked.querySelector(`:scope > [${EYE_ATTR}="true"]`) ??
        ownerRow?.querySelector(`[${EYE_ATTR}="true"]`);
      if (ownerEye instanceof HTMLButtonElement) {
        let eyeRevealed = nextRevealed;
        if (ownerRow && ownerEye.closest(`[${MASK_ATTR}="true"]`) === null) {
          const rowMasks = [...ownerRow.querySelectorAll(`[${MASK_ATTR}="true"]`)];
          eyeRevealed =
            rowMasks.length > 0 &&
            rowMasks.every((cell) => cell.getAttribute(PEEKED_ATTR) === 'true');
        }
        setEyeButtonState(doc, ownerEye, eyeRevealed);
      }
      syncMarksToggleAllButton(doc);
    },
    true,
  );
}

/**
 * Apply root privacy CSS & attributes at document_start without disturbing DOM element masks.
 */
export function applyEarlyPrivacyAttributes(
  doc: Document,
  enabled: boolean,
  peek: boolean,
): void {
  ensurePrivacyStyle(doc);

  if (!enabled) {
    if (doc.documentElement.dataset.vtopPrivacy !== undefined) {
      delete doc.documentElement.dataset.vtopPrivacy;
    }
    if (doc.documentElement.dataset.vtopPrivacyPeek !== undefined) {
      delete doc.documentElement.dataset.vtopPrivacyPeek;
    }
    return;
  }

  if (doc.documentElement.dataset.vtopPrivacy !== 'true') {
    doc.documentElement.dataset.vtopPrivacy = 'true';
  }
  const nextPeek = peek ? 'true' : 'false';
  if (doc.documentElement.dataset.vtopPrivacyPeek !== nextPeek) {
    doc.documentElement.dataset.vtopPrivacyPeek = nextPeek;
  }
}

/**
 * Apply or clear privacy mode attributes, native VTOP element masks, and per-item eye toggles.
 */
export function applyPrivacyMode(
  doc: Document,
  options: PrivacyOptions,
  adapter?: VitapAdapter,
): void {
  applyEarlyPrivacyAttributes(doc, options.enabled, options.peek);
  bindClickPeekOnce(doc);

  if (!options.enabled) {
    for (const el of doc.querySelectorAll(`[${MASK_ATTR}]`)) {
      if (el instanceof HTMLElement) {
        unwrapPrivacyElement(el);
      }
    }
    removeMarksExtras(doc);
    doc.dispatchEvent(new CustomEvent('vtop-helper:privacy-updated'));
    return;
  }

  const targets = adapter
    ? adapter.getSensitiveElements(doc, {
        includeIdentity: options.includeIdentity,
      })
    : [];
  const targetSet = new Set<HTMLElement>(targets);

  for (const el of doc.querySelectorAll(`[${MASK_ATTR}]`)) {
    if (el instanceof HTMLElement && !targetSet.has(el)) {
      unwrapPrivacyElement(el);
    }
  }

  const rowGroups = new Map<HTMLTableRowElement, HTMLElement[]>();
  const standaloneTargets: HTMLElement[] = [];

  for (const el of targets) {
    if (el.getAttribute(MASK_ATTR) !== 'true') {
      el.setAttribute(MASK_ATTR, 'true');
    }
    if (!shouldWrapWithEyeToggle(el)) {
      continue;
    }
    wrapContentOnly(doc, el);

    const row = el.closest('tr');
    if (row instanceof HTMLTableRowElement) {
      const list = rowGroups.get(row) ?? [];
      list.push(el);
      rowGroups.set(row, list);
    } else {
      standaloneTargets.push(el);
    }
  }

  for (const [row, rowCells] of rowGroups) {
    if (row.closest('#studentMarkView')) {
      attachMarksRowEyeColumn(doc, row, rowCells);
      continue;
    }
    if (row.querySelector(`[${EYE_ATTR}="true"]`)) {
      continue;
    }
    rowCells.sort(compareDomOrder);
    const hostCell = rowCells[rowCells.length - 1];
    if (hostCell) {
      attachEyeButton(doc, hostCell, 'row');
    }
  }

  for (const el of standaloneTargets) {
    attachEyeButton(doc, el, 'item');
  }

  ensureMarksToolbar(doc);
  doc.dispatchEvent(new CustomEvent('vtop-helper:privacy-updated'));
}

/** Mask string values cleanly inside Shadow DOM components when privacy mode is active. */
export function maskSensitiveValue(value: string, privacyEnabled: boolean): string {
  return privacyEnabled ? '••••' : value;
}
