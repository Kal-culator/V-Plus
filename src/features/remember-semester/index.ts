import { getActiveLiveTimetable } from '../../core/storage/client';
import type { CachedTimetable } from '../../core/storage/schema';

export type TargetSemesterPage = 'attendance' | 'course-page';

export interface AutoSemesterOptions {
  cachedTimetable?: CachedTimetable | null;
  enabled?: boolean;
}

export interface AutoSemesterResult {
  selected: boolean;
  reason:
    | 'disabled'
    | 'auto-selected'
    | 'not-target-page'
    | 'no-select'
    | 'no-active-option'
    | 'already-handled-visit'
    | 'already-active';
  page?: TargetSemesterPage;
  value?: string;
  label?: string;
}

interface SemesterVisitState {
  lastPage: TargetSemesterPage | null;
  doneForVisit: boolean;
  syntheticDispatching: boolean;
}

const KEY = 'vh:lastSemester';
const visitStateByDoc = new WeakMap<Document, SemesterVisitState>();
const boundSelects = new WeakSet<HTMLSelectElement>();
const handled = new WeakSet<HTMLSelectElement>();

function getVisitState(doc: Document): SemesterVisitState {
  let state = visitStateByDoc.get(doc);
  if (!state) {
    state = { lastPage: null, doneForVisit: false, syntheticDispatching: false };
    visitStateByDoc.set(doc, state);
  }
  return state;
}

function loadSavedLabel(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function saveLabel(text: string): void {
  try {
    localStorage.setItem(KEY, text);
  } catch {
    /* storage blocked: ignore */
  }
}

export function normalizeSemesterLabel(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/\s*-\s*[A-Z]{2,5}\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractOptionYearScore(opt: HTMLOptionElement): number {
  const yearMatch =
    /\b(20\d{2})(?:\s*[-/]\s*(\d{2,4}))?\b/.exec(opt.text) ??
    /(20\d{2})/.exec(opt.value);
  if (!yearMatch) {
    return 0;
  }
  const startYear = Number(yearMatch[1] ?? '0');
  const tail = yearMatch[2];
  const endPart = tail
    ? Number(tail.length === 2 ? `${String(startYear).slice(0, 2)}${tail}` : tail)
    : startYear;
  return startYear * 100 + (endPart % 100);
}

/** Detect Attendance or Course Page (excluding Timetable, Marks, and Grade History). */
export function detectAutoSemesterPage(doc: Document): TargetSemesterPage | null {
  if (
    doc.querySelector('#studentTimeTable, #ttview, #studentMarkView, #studentGradeView, #studentGradeHistory') !==
    null
  ) {
    return null;
  }

  const pathname = doc.location?.pathname ?? '';
  if (/academics\/common\/StudentAttendance/i.test(pathname)) {
    return 'attendance';
  }
  if (/academics\/common\/StudentCoursePage/i.test(pathname)) {
    return 'course-page';
  }

  if (doc.querySelector('#viewStudentAttendance') !== null) {
    return 'attendance';
  }
  if (
    doc.querySelector(
      '#studentCoursePage, #studentCoursePageForm, #CoursePageForm, form[name*="CoursePage" i], form[action*="StudentCoursePage" i]',
    ) !== null
  ) {
    return 'course-page';
  }

  const headings = [...doc.querySelectorAll('.box-title, h1, h2, h3, h4')];
  for (const h of headings) {
    const t = (h.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (/student\s+attendance/i.test(t)) {
      return 'attendance';
    }
    if (/^course\s+page\b/i.test(t)) {
      return 'course-page';
    }
  }

  return null;
}

function findTargetSemesterSelect(
  doc: Document,
  page: TargetSemesterPage,
): HTMLSelectElement | null {
  const scopedSelector =
    page === 'attendance'
      ? '#viewStudentAttendance select#semesterSubId, #viewStudentAttendance select[name="semesterSubId"], #viewStudentAttendance select'
      : '#studentCoursePage select#semesterSubId, #studentCoursePageForm select, #CoursePageForm select, form[name*="CoursePage" i] select, form[action*="StudentCoursePage" i] select';
  const scoped = doc.querySelector(scopedSelector);
  if (scoped instanceof HTMLSelectElement) {
    return scoped;
  }
  const byId = doc.querySelector(
    '#core-container select#semesterSubId, #core-container select[name="semesterSubId"], select#semesterSubId, select[name="semesterSubId"]',
  );
  if (byId instanceof HTMLSelectElement) {
    return byId;
  }
  for (const s of doc.querySelectorAll('#core-container select, select')) {
    if (
      s instanceof HTMLSelectElement &&
      [...s.options].some((o) => /semester/i.test(o.text))
    ) {
      return s;
    }
  }
  return null;
}

/** Pick the active semester option by cached ID, normalized label, or latest academic term fallback. */
export function findBestActiveSemesterOption(
  select: HTMLSelectElement,
  cached: CachedTimetable | null,
): HTMLOptionElement | null {
  const candidates = [...select.options].filter(
    (o) =>
      o.value.trim() !== '' &&
      !o.hidden &&
      !/choose\s+semester/i.test(o.text),
  );
  if (candidates.length === 0) {
    return null;
  }

  if (cached?.activeSemesterId) {
    const idTarget = cached.activeSemesterId.trim();
    const byId = candidates.find((o) => o.value.trim() === idTarget);
    if (byId) {
      return byId;
    }
  }

  if (cached?.semesterLabel) {
    const normTarget = normalizeSemesterLabel(cached.semesterLabel);
    if (normTarget) {
      const exactNorm = candidates.find(
        (o) => normalizeSemesterLabel(o.text) === normTarget,
      );
      if (exactNorm) {
        return exactNorm;
      }
      const fuzzyNorm = candidates.find((o) => {
        const optNorm = normalizeSemesterLabel(o.text);
        return (
          optNorm.length > 0 &&
          (optNorm.includes(normTarget) || normTarget.includes(optNorm))
        );
      });
      if (fuzzyNorm) {
        return fuzzyNorm;
      }
    }
  }

  // Fallback when Timetable has not been visited/cached yet: latest academic year option first.
  let best = candidates[0]!;
  let bestScore = extractOptionYearScore(best);
  for (let i = 1; i < candidates.length; i += 1) {
    const cand = candidates[i]!;
    const score = extractOptionYearScore(cand);
    if (score > bestScore) {
      best = cand;
      bestScore = score;
    }
  }
  return best;
}

function bindManualOverrideListener(
  doc: Document,
  select: HTMLSelectElement,
  state: SemesterVisitState,
): void {
  if (boundSelects.has(select)) {
    return;
  }
  boundSelects.add(select);
  select.addEventListener('change', () => {
    if (state.syntheticDispatching) {
      return;
    }
    state.doneForVisit = true;
  });
}

/**
 * Automatically select the student's active semester on Class Attendance or Course Page
 * when landing on that page with a placeholder or stale semester selected, without
 * overriding manual selections later on the same page visit.
 */
export async function autoSelectActiveSemester(
  doc: Document = document,
  options: AutoSemesterOptions = {},
): Promise<AutoSemesterResult> {
  if (options.enabled === false) {
    return { selected: false, reason: 'disabled' };
  }
  const state = getVisitState(doc);
  const page = detectAutoSemesterPage(doc);
  if (!page) {
    state.lastPage = null;
    state.doneForVisit = false;
    return { selected: false, reason: 'not-target-page' };
  }

  if (state.lastPage !== page) {
    state.lastPage = page;
    state.doneForVisit = false;
  }

  const select = findTargetSemesterSelect(doc, page);
  if (!select) {
    return { selected: false, reason: 'no-select', page };
  }

  bindManualOverrideListener(doc, select, state);

  if (state.doneForVisit) {
    return { selected: false, reason: 'already-handled-visit', page };
  }

  let cached = options.cachedTimetable;
  if (cached === undefined) {
    try {
      cached = await getActiveLiveTimetable();
    } catch {
      cached = null;
    }
  }

  // Re-verify visit state after async storage read in case user intervened while awaiting.
  if (state.doneForVisit) {
    return { selected: false, reason: 'already-handled-visit', page };
  }

  const bestOption = findBestActiveSemesterOption(select, cached ?? null);
  if (!bestOption) {
    return { selected: false, reason: 'no-active-option', page };
  }

  state.doneForVisit = true;

  if (select.value === bestOption.value) {
    return {
      selected: false,
      reason: 'already-active',
      page,
      value: bestOption.value,
      label: bestOption.text.trim(),
    };
  }

  select.value = bestOption.value;
  bestOption.selected = true;
  state.syntheticDispatching = true;
  try {
    select.dispatchEvent(new Event('change', { bubbles: true }));
  } finally {
    state.syntheticDispatching = false;
  }

  return {
    selected: true,
    reason: 'auto-selected',
    page,
    value: bestOption.value,
    label: bestOption.text.trim(),
  };
}

function isSemesterSelect(s: HTMLSelectElement): boolean {
  return [...s.options].filter((o) => /semester/i.test(o.text)).length >= 3;
}

export function bindGenericRememberSelect(select: HTMLSelectElement): boolean {
  if (handled.has(select) || !isSemesterSelect(select)) {
    return false;
  }
  handled.add(select);
  let synthetic = false;
  select.addEventListener('change', () => {
    if (synthetic) {
      return;
    }
    const text = select.selectedOptions[0]?.text.trim();
    if (select.value && text) {
      saveLabel(text);
    }
  });
  const saved = loadSavedLabel();
  if (!saved || select.value) {
    return false;
  }
  const match = [...select.options].find((o) => !o.hidden && o.text.trim() === saved);
  if (match) {
    match.selected = true;
    select.value = match.value;
    synthetic = true;
    try {
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      synthetic = false;
    }
    return true;
  }
  return false;
}

/**
 * Sync Attendance/Course Page active semester auto-selection and generic remembered
 * semester selects on route changes without spawning background MutationObservers.
 */
export async function syncRememberSemesterOnRoute(
  doc: Document,
  options: { enabled?: boolean } = {},
): Promise<void> {
  if (options.enabled === false) {
    return;
  }
  if (detectAutoSemesterPage(doc) !== null) {
    await autoSelectActiveSemester(doc, { enabled: true });
    return;
  }
  for (const s of doc.querySelectorAll('select')) {
    bindGenericRememberSelect(s);
  }
}
