import { getActiveLiveTimetable } from '../../core/storage/client';

export interface SlotLike {
  day: string;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseTitle?: string;
  courseType?: string;
  venue?: string;
  slot?: string;
  faculty?: string;
}

export interface FreeGap {
  startMins: number;
  endMins: number;
  minutes: number;
}

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const BYDAY: Record<string, string> = {
  SUN: 'SU',
  MON: 'MO',
  TUE: 'TU',
  WED: 'WE',
  THU: 'TH',
  FRI: 'FR',
  SAT: 'SA',
};
const GAP_MIN_MINUTES = 25;

/* ---------- helpers ---------- */
function slotsOf(cached: unknown): SlotLike[] {
  const isSlots = (v: unknown): v is SlotLike[] =>
    Array.isArray(v) &&
    v.length > 0 &&
    typeof v[0] === 'object' &&
    v[0] !== null &&
    'startTime' in v[0];
  if (isSlots(cached)) {
    return cached;
  }
  if (cached && typeof cached === 'object') {
    for (const v of Object.values(cached as Record<string, unknown>)) {
      if (isSlots(v)) {
        return v;
      }
    }
  }
  return [];
}

function toMin(t: string | undefined): number | null {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(t ?? '');
  if (!m) {
    return null;
  }
  let hr = Number(m[1]);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && hr < 12) {
    hr += 12;
  }
  if (ap === 'AM' && hr === 12) {
    hr = 0;
  }
  return hr * 60 + Number(m[2]);
}

export function formatDuration(min: number): string {
  if (min < 60) {
    return `${min}m`;
  }
  const hr = Math.floor(min / 60);
  const mm = min % 60;
  return mm ? `${hr}h ${String(mm).padStart(2, '0')}m` : `${hr}h`;
}

function showToast(doc: Document, text: string): void {
  const body = doc.body ?? doc.documentElement;
  if (!body) {
    return;
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  const t = doc.createElement('div');
  t.dataset.vtopHelperHost = 'true';
  t.dataset.vhToast = 'true';
  t.textContent = text;
  t.setAttribute(
    'style',
    'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483000;padding:10px 18px;' +
      'border-radius:999px;font:600 13px/1.2 inherit;color:#e8edf7;background:rgba(12,19,38,.92);' +
      'border:1px solid rgba(255,255,255,.14);box-shadow:0 12px 32px rgba(0,0,0,.45)',
  );
  body.appendChild(t);
  win?.setTimeout(() => t.remove(), 2800);
}

/* ---------- .ics export & validation ---------- */
const pad = (n: number): string => String(n).padStart(2, '0');
const ymd = (d: Date): string =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const hms = (m: number): string =>
  `${pad(Math.floor(m / 60))}${pad(m % 60)}00`;
const esc = (s: string): string =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

function fold(line: string): string {
  const out: string[] = [];
  let s = line;
  while (s.length > 73) {
    out.push(s.slice(0, 73));
    s = ` ${s.slice(73)}`;
  }
  out.push(s);
  return out.join('\r\n');
}

export function computeEarliestDtStartYmd(
  slots: readonly SlotLike[],
  now: Date = new Date(),
): string | null {
  let earliest: string | null = null;
  for (const s of slots) {
    const day = s.day.toUpperCase().slice(0, 3);
    const idx = DAYS.indexOf(day);
    const a = toMin(s.startTime);
    const b = toMin(s.endTime);
    if (idx < 0 || a === null || b === null) {
      continue;
    }
    const start = new Date(now);
    start.setDate(now.getDate() + ((idx - now.getDay() + 7) % 7));
    const date = ymd(start);
    if (!earliest || date < earliest) {
      earliest = date;
    }
  }
  return earliest;
}

/**
 * Strictly validate an ICS RRULE UNTIL date in YYYY-MM-DD format,
 * rejecting calendar rollovers (e.g. Feb 30, month 99) and dates before earliest DTSTART.
 */
export function validateUntilDate(
  raw: string,
  earliestDtStartYmd?: string | null,
): { ok: true; ymd: string } | { ok: false; error: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) {
    return { ok: false, error: 'Please use the format YYYY-MM-DD.' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return { ok: false, error: 'Please enter a valid calendar date.' };
  }
  const formatted = `${match[1]}${match[2]}${match[3]}`;
  if (earliestDtStartYmd && formatted < earliestDtStartYmd) {
    return {
      ok: false,
      error: 'End date must be on or after the first scheduled class.',
    };
  }
  return { ok: true, ymd: formatted };
}

export function buildIcs(
  slots: readonly SlotLike[],
  untilYmd: string,
  today: Date = new Date(),
): { text: string; count: number } {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VTOP Helper//Timetable//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:VIT-AP Timetable',
  ];
  const stamp = `${today.toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;
  const seen = new Set<string>();
  let count = 0;

  for (const s of slots) {
    const day = s.day.toUpperCase().slice(0, 3);
    const idx = DAYS.indexOf(day);
    const a = toMin(s.startTime);
    const b = toMin(s.endTime);
    if (idx < 0 || a === null || b === null) {
      continue;
    }
    const key = `${s.courseCode}-${day}-${a}-${b}-${s.slot ?? ''}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const start = new Date(today);
    start.setDate(today.getDate() + ((idx - today.getDay() + 7) % 7));
    const date = ymd(start);
    const desc = [
      s.courseTitle,
      s.faculty ? `Faculty: ${s.faculty}` : '',
      s.slot ? `Slot: ${s.slot}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${key.replace(/[^A-Za-z0-9-]/g, '')}@vtop-helper`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${date}T${hms(a)}`,
      `DTEND:${date}T${hms(b)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${BYDAY[day]};UNTIL=${untilYmd}T235959`,
      `SUMMARY:${esc(`${s.courseCode}${s.courseType ? ` ${s.courseType}` : ''}`)}`,
      `LOCATION:${esc(s.venue ?? '')}`,
      `DESCRIPTION:${esc(desc)}`,
      'END:VEVENT',
    );
    count += 1;
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(fold).join('\r\n') + '\r\n', count };
}

export interface ExportTimetableIcsOptions {
  slots?: readonly SlotLike[];
  doc?: Document;
  promptFn?: (message: string, defaultValue: string) => string | null;
  now?: Date;
}

/**
 * Prompt for recurrence end date, validate against calendar & earliest DTSTART, and
 * trigger local .ics file download without external requests.
 */
export async function exportTimetableIcs(
  options: ExportTimetableIcsOptions = {},
): Promise<boolean> {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) {
    return false;
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  let slots: SlotLike[] = options.slots ? [...options.slots] : [];
  if (!options.slots) {
    try {
      slots = slotsOf(await getActiveLiveTimetable());
    } catch {
      slots = [];
    }
  }
  if (slots.length === 0) {
    showToast(doc, 'Open the Timetable page once so I can read your classes.');
    return false;
  }

  const now = options.now ?? new Date();
  const earliestDtStart = computeEarliestDtStartYmd(slots, now);
  if (!earliestDtStart) {
    showToast(doc, 'No valid scheduled classes found to export.');
    return false;
  }

  const def = new Date(now);
  def.setDate(def.getDate() + 17 * 7);
  const defaultAnswer = `${def.getFullYear()}-${pad(def.getMonth() + 1)}-${pad(def.getDate())}`;
  const ask =
    options.promptFn ??
    ((msg: string, defVal: string) => win?.prompt(msg, defVal) ?? null);
  const answer = ask('Repeat classes weekly until (YYYY-MM-DD):', defaultAnswer);
  if (answer === null) {
    return false;
  }

  const validation = validateUntilDate(answer, earliestDtStart);
  if (!validation.ok) {
    showToast(doc, validation.error);
    return false;
  }

  const { text, count } = buildIcs(slots, validation.ymd, now);
  const url = URL.createObjectURL(
    new Blob([text], { type: 'text/calendar;charset=utf-8' }),
  );
  const a = doc.createElement('a');
  a.dataset.vtopHelperHost = 'true';
  a.href = url;
  a.download = 'vit-ap-timetable.ics';
  (doc.body ?? doc.documentElement)?.appendChild(a);
  a.click();
  a.remove();
  win?.setTimeout(() => URL.revokeObjectURL(url), 5000);
  showToast(
    doc,
    `Exported ${count} weekly classes. Open the file to add them to your calendar.`,
  );
  return true;
}

/* ---------- pure free-gap finder ---------- */

/** Find free gaps >= 25 minutes between visible classes in a single day column. */
export function findFreeGaps(
  daySlots: readonly Pick<SlotLike, 'startTime' | 'endTime'>[],
  minGapMinutes = GAP_MIN_MINUTES,
): FreeGap[] {
  const intervals: Array<[number, number]> = [];
  for (const s of daySlots) {
    const start = toMin(s.startTime);
    const end = toMin(s.endTime);
    if (start !== null && end !== null && end > start) {
      intervals.push([start, end]);
    }
  }
  if (intervals.length < 2) {
    return [];
  }
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: Array<[number, number]> = [];
  for (const cur of intervals) {
    const last = merged[merged.length - 1];
    if (last && cur[0] <= last[1]) {
      last[1] = Math.max(last[1], cur[1]);
    } else {
      merged.push([cur[0], cur[1]]);
    }
  }

  const gaps: FreeGap[] = [];
  for (let i = 0; i + 1 < merged.length; i += 1) {
    const a = merged[i]!;
    const b = merged[i + 1]!;
    const minutes = b[0] - a[1];
    if (minutes >= minGapMinutes) {
      gaps.push({
        startMins: a[1],
        endMins: b[0],
        minutes: Math.round(minutes),
      });
    }
  }
  return gaps;
}

/**
 * Listen for global Command Palette `vh:export-ics` dispatches and return a cleanup callback.
 */
export function startTimetableTools(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): () => void {
  if (!doc) {
    return () => {};
  }
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
  if (win && win.top !== win) {
    return () => {};
  }
  const handler = () => {
    void exportTimetableIcs({ doc });
  };
  doc.addEventListener('vh:export-ics', handler);
  return () => {
    doc.removeEventListener('vh:export-ics', handler);
  };
}
