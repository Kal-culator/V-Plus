import { storage } from 'wxt/utils/storage';
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  type CachedGradeSummary,
  type CachedTimetable,
  type ExtensionSettings,
  type FeatureKey,
  type SettingsPatch,
} from './schema';

const SETTINGS_STORAGE_KEY = 'local:vtop_settings_v1';
const TIMETABLE_STORAGE_KEY = 'local:vtop_timetable_v1';
const TIMETABLES_BY_SEM_STORAGE_KEY = 'local:vtop_timetables_by_sem_v1';
const GRADE_SUMMARY_STORAGE_KEY = 'local:vtop_grade_summary_v1';

const MIRROR_DARK_KEY = 'vtop_helper_dark';
const MIRROR_PRIVACY_KEY = 'vtop_helper_privacy';

export interface EarlyPaintMirrors {
  darkMode: boolean;
  privacyMode: boolean;
}

const settingsItem = storage.defineItem<ExtensionSettings>(SETTINGS_STORAGE_KEY, {
  fallback: DEFAULT_SETTINGS,
});

const timetableItem = storage.defineItem<CachedTimetable | null>(TIMETABLE_STORAGE_KEY, {
  fallback: null,
});

const timetablesBySemItem = storage.defineItem<Record<string, CachedTimetable>>(
  TIMETABLES_BY_SEM_STORAGE_KEY,
  {
    fallback: {},
  },
);

const gradeSummaryItem = storage.defineItem<CachedGradeSummary | null>(
  GRADE_SUMMARY_STORAGE_KEY,
  {
    fallback: null,
  },
);

let settingsWriteQueue: Promise<ExtensionSettings> = Promise.resolve(DEFAULT_SETTINGS);
let timetableWriteQueue: Promise<unknown> = Promise.resolve();

function resolveLocalStorage(customStorage?: Storage): Storage | null {
  if (customStorage) {
    return customStorage;
  }
  if (typeof globalThis.localStorage !== 'undefined') {
    return globalThis.localStorage;
  }
  return null;
}

/** Synchronously mirror non-sensitive dark/privacy booleans to localStorage to prevent FOUC at document_start. */
export function syncEarlyPaintMirrors(
  mirrors: EarlyPaintMirrors,
  storageImpl?: Storage,
): void {
  const target = resolveLocalStorage(storageImpl);
  if (!target) {
    return;
  }
  try {
    target.setItem(MIRROR_DARK_KEY, mirrors.darkMode ? '1' : '0');
    target.setItem(MIRROR_PRIVACY_KEY, mirrors.privacyMode ? '1' : '0');
  } catch {
    // Ignore restricted/private storage errors cleanly.
  }
}

/** Read synchronous early-paint booleans, falling back to schema defaults on missing or restricted storage. */
export function readEarlyPaintMirrors(storageImpl?: Storage): EarlyPaintMirrors {
  const target = resolveLocalStorage(storageImpl);
  if (!target) {
    return {
      darkMode: DEFAULT_SETTINGS.features.darkMode,
      privacyMode: DEFAULT_SETTINGS.features.privacyMode,
    };
  }
  try {
    const darkRaw = target.getItem(MIRROR_DARK_KEY);
    const privacyRaw = target.getItem(MIRROR_PRIVACY_KEY);
    return {
      darkMode:
        darkRaw === null ? DEFAULT_SETTINGS.features.darkMode : darkRaw === '1',
      privacyMode:
        privacyRaw === null ? DEFAULT_SETTINGS.features.privacyMode : privacyRaw === '1',
    };
  } catch {
    return {
      darkMode: DEFAULT_SETTINGS.features.darkMode,
      privacyMode: DEFAULT_SETTINGS.features.privacyMode,
    };
  }
}

/** Read normalized settings from chrome.storage.local. */
export async function getSettings(): Promise<ExtensionSettings> {
  const raw = await settingsItem.getValue();
  return normalizeSettings(raw);
}

/** Merge and persist a partial settings update sequentially, keeping early-paint mirrors in sync. */
export function updateSettings(patch: SettingsPatch): Promise<ExtensionSettings> {
  const nextWrite = settingsWriteQueue
    .catch(() => DEFAULT_SETTINGS)
    .then(async () => {
      const current = await getSettings();
      const next = normalizeSettings({
        ...current,
        ...patch,
        features: {
          ...current.features,
          ...(patch.features ?? {}),
        },
      });
      await settingsItem.setValue(next);
      syncEarlyPaintMirrors({
        darkMode: next.features.darkMode,
        privacyMode: next.features.privacyMode,
      });
      return next;
    });

  settingsWriteQueue = nextWrite;
  return nextWrite;
}

/** Toggle a single feature flag cleanly in chrome.storage.local. */
export async function setFeatureEnabled(
  feature: FeatureKey,
  enabled: boolean,
): Promise<ExtensionSettings> {
  return updateSettings({
    features: { [feature]: enabled },
  });
}

/** Subscribe to settings changes across popup, options, and content scripts. */
export function watchSettings(
  callback: (next: ExtensionSettings, prev: ExtensionSettings) => void,
): () => void {
  return settingsItem.watch((newValue, oldValue) => {
    callback(normalizeSettings(newValue), normalizeSettings(oldValue));
  });
}

function normalizeSemesterCacheLabel(raw: string | null | undefined): string {
  return (raw ?? '')
    .replace(/\s*-\s*[A-Z]{2,5}\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function semesterCacheKey(
  semesterId?: string | null,
  semesterLabel?: string | null,
): string | null {
  const id = (semesterId ?? '').trim().toUpperCase();
  if (id) {
    return `id:${id}`;
  }
  const label = normalizeSemesterCacheLabel(semesterLabel);
  return label ? `label:${label}` : null;
}

interface AcademicTermInfo {
  startYear: number;
  termOrder: number;
  kind: 'FALL' | 'WINTER' | 'SUMMER';
}

function parseAcademicTermInfo(
  semesterLabel: string | null | undefined,
): AcademicTermInfo | null {
  const normalized = normalizeSemesterCacheLabel(semesterLabel);
  if (!normalized) {
    return null;
  }
  const yearMatch = /\b(20\d{2})\b/.exec(normalized);
  if (!yearMatch) {
    return null;
  }
  const startYear = Number(yearMatch[1]);
  if (/\bfall\b/.test(normalized)) {
    return { startYear, termOrder: 0, kind: 'FALL' };
  }
  if (/\bwinter\b/.test(normalized)) {
    return { startYear, termOrder: 1, kind: 'WINTER' };
  }
  if (/\bsummer\b/.test(normalized)) {
    return { startYear, termOrder: 2, kind: 'SUMMER' };
  }
  return null;
}

export function isCalendarActiveSemester(
  semesterLabel: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const term = parseAcademicTermInfo(semesterLabel);
  if (!term) {
    return false;
  }
  const y = now.getFullYear();
  const m = now.getMonth();
  if (term.kind === 'FALL') {
    return y === term.startYear && m >= 6 && m <= 10;
  }
  if (term.kind === 'WINTER') {
    return (y === term.startYear && m === 11) || (y === term.startYear + 1 && m <= 4);
  }
  return y === term.startYear + 1 && m >= 4 && m <= 6;
}

function sameCachedSemester(a: CachedTimetable, b: CachedTimetable): boolean {
  const idA = a.activeSemesterId?.trim().toUpperCase();
  const idB = b.activeSemesterId?.trim().toUpperCase();
  if (idA && idB) {
    return idA === idB;
  }
  const labelA = normalizeSemesterCacheLabel(a.semesterLabel);
  const labelB = normalizeSemesterCacheLabel(b.semesterLabel);
  return labelA !== '' && labelA === labelB;
}

export function shouldPromoteToActiveLive(
  incoming: CachedTimetable,
  existingActive: CachedTimetable | null,
  now: Date = new Date(),
): boolean {
  if (!existingActive || existingActive.slots.length === 0) {
    return incoming.slots.length > 0 || existingActive === null;
  }
  if (sameCachedSemester(incoming, existingActive)) {
    return true;
  }
  if (incoming.slots.length === 0) {
    return false;
  }
  const incomingTerm = parseAcademicTermInfo(incoming.semesterLabel);
  const existingTerm = parseAcademicTermInfo(existingActive.semesterLabel);
  if (incomingTerm && existingTerm) {
    const inScore = incomingTerm.startYear * 10 + incomingTerm.termOrder;
    const exScore = existingTerm.startYear * 10 + existingTerm.termOrder;
    if (inScore < exScore) {
      return false;
    }
  }
  const incomingIsCurrent = isCalendarActiveSemester(incoming.semesterLabel, now);
  const existingIsCurrent = isCalendarActiveSemester(existingActive.semesterLabel, now);
  if (incomingIsCurrent !== existingIsCurrent) {
    return incomingIsCurrent;
  }
  if (incomingTerm && existingTerm) {
    const inScore = incomingTerm.startYear * 10 + incomingTerm.termOrder;
    const exScore = existingTerm.startYear * 10 + existingTerm.termOrder;
    return inScore > exScore;
  }
  return true;
}

function pickMostRecentTimetable(
  entries: CachedTimetable[],
): CachedTimetable | null {
  let best: CachedTimetable | null = null;
  for (const entry of entries) {
    if (!best || (entry.updatedAt ?? 0) > (best.updatedAt ?? 0)) {
      best = entry;
    }
  }
  return best;
}

/**
 * Read active/live timetable from storage. Never returns null if any cached
 * timetable exists: prefers the calendar-active semester in `local:vtop_timetables_by_sem_v1`,
 * then falls back to the most recently updated entry in `local:vtop_timetables_by_sem_v1`,
 * and finally `local:vtop_timetable_v1` (while respecting explicit promoted live entries).
 */
export async function getActiveLiveTimetable(
  now: Date = new Date(),
): Promise<CachedTimetable | null> {
  const [map, legacy] = await Promise.all([
    getCachedTimetableMap(),
    timetableItem.getValue(),
  ]);

  const mapEntries = Object.values(map).filter(Boolean);
  const nonEmptyMap = mapEntries.filter((entry) => entry.slots.length > 0);
  const calendarActiveMap = nonEmptyMap.filter((entry) =>
    isCalendarActiveSemester(entry.semesterLabel, now),
  );
  const bestCalendar = pickMostRecentTimetable(calendarActiveMap);

  if (legacy && legacy.slots.length > 0) {
    if (bestCalendar) {
      if (sameCachedSemester(bestCalendar, legacy)) {
        return (bestCalendar.updatedAt ?? 0) >= (legacy.updatedAt ?? 0)
          ? bestCalendar
          : legacy;
      }
      const legacyIsCurrent = isCalendarActiveSemester(legacy.semesterLabel, now);
      if (!legacyIsCurrent) {
        const legacyTerm = parseAcademicTermInfo(legacy.semesterLabel);
        const calTerm = parseAcademicTermInfo(bestCalendar.semesterLabel);
        const legacyScore = legacyTerm
          ? legacyTerm.startYear * 10 + legacyTerm.termOrder
          : -1;
        const calScore = calTerm
          ? calTerm.startYear * 10 + calTerm.termOrder
          : 0;
        if (legacyScore < calScore) {
          return bestCalendar;
        }
      }
    }
    return legacy;
  }

  if (bestCalendar) {
    return bestCalendar;
  }
  const bestRecent = pickMostRecentTimetable(nonEmptyMap);
  if (bestRecent) {
    return bestRecent;
  }
  return pickMostRecentTimetable(mapEntries) ?? legacy ?? null;
}

/** Alias reading the protected active/live timetable from chrome.storage.local. */
export async function getCachedTimetable(): Promise<CachedTimetable | null> {
  return getActiveLiveTimetable();
}

/** Read all cached timetables keyed by normalized semester key. */
export async function getCachedTimetableMap(): Promise<Record<string, CachedTimetable>> {
  return (await timetablesBySemItem.getValue()) ?? {};
}

/** Look up a previously cached timetable by semester ID or normalized semester label. */
export async function getCachedTimetableForSemester(
  semesterIdOrLabel: string,
): Promise<CachedTimetable | null> {
  const map = await getCachedTimetableMap();
  const byIdKey = `id:${semesterIdOrLabel.trim().toUpperCase()}`;
  if (map[byIdKey]) {
    return map[byIdKey];
  }
  const targetNorm = normalizeSemesterCacheLabel(semesterIdOrLabel);
  const byLabelKey = targetNorm ? `label:${targetNorm}` : '';
  if (byLabelKey && map[byLabelKey]) {
    return map[byLabelKey];
  }
  for (const entry of Object.values(map)) {
    if (
      entry.activeSemesterId?.trim().toUpperCase() ===
        semesterIdOrLabel.trim().toUpperCase() ||
      (targetNorm !== '' &&
        normalizeSemesterCacheLabel(entry.semesterLabel) === targetNorm)
    ) {
      return entry;
    }
  }
  return null;
}

/**
 * Store a parsed timetable under its semester key while preserving the active/live
 * schedule for NOW/NEXT class unless this view matches or advances the current term.
 */
export function upsertCachedTimetable(
  timetable: CachedTimetable,
  options?: { forceActive?: boolean; now?: Date },
): Promise<CachedTimetable> {
  const nextWrite = timetableWriteQueue
    .catch(() => undefined)
    .then(async () => {
      const key = semesterCacheKey(
        timetable.activeSemesterId,
        timetable.semesterLabel,
      );
      if (key) {
        const existingMap = await getCachedTimetableMap();
        await timetablesBySemItem.setValue({
          ...existingMap,
          [key]: timetable,
        });
      }

      const currentLive = await getActiveLiveTimetable(options?.now);
      if (
        options?.forceActive ||
        shouldPromoteToActiveLive(timetable, currentLive, options?.now)
      ) {
        await timetableItem.setValue(timetable);
        return timetable;
      }
      return currentLive ?? timetable;
    });

  timetableWriteQueue = nextWrite;
  return nextWrite;
}

/** Watch updates to the active/live timetable cache. */
export function watchActiveLiveTimetable(
  callback: (timetable: CachedTimetable | null) => void,
): () => void {
  const notify = () => {
    void getActiveLiveTimetable().then((resolved) => {
      callback(resolved);
    });
  };
  const unwatchLegacy = timetableItem.watch(notify);
  const unwatchBySem = timetablesBySemItem.watch(notify);
  return () => {
    unwatchLegacy();
    unwatchBySem();
  };
}

/** Persist or clear cached timetable data cleanly in chrome.storage.local. */
export function setCachedTimetable(
  timetable: CachedTimetable | null,
): Promise<void> {
  if (timetable === null) {
    const clearWrite = timetableWriteQueue
      .catch(() => undefined)
      .then(async () => {
        await timetableItem.setValue(null);
        await timetablesBySemItem.setValue({});
      });
    timetableWriteQueue = clearWrite;
    return clearWrite;
  }
  return upsertCachedTimetable(timetable, { forceActive: true }).then(() => {});
}

/** Read cached parsed CGPA & completed credits from chrome.storage.local. */
export async function getCachedGradeSummary(): Promise<CachedGradeSummary | null> {
  return gradeSummaryItem.getValue();
}

/** Persist parsed CGPA & completed credits summary to chrome.storage.local. */
export async function setCachedGradeSummary(
  summary: CachedGradeSummary | null,
): Promise<void> {
  await gradeSummaryItem.setValue(summary);
}
