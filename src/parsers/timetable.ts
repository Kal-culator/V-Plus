import type {
  CourseKind,
  TimetableDay,
  TimetableSlot,
} from '../core/storage/schema';
import {
  classifyCourseType,
  cleanText,
  parseSemesterInfo,
} from './shared';

export interface ParsedTimetableCourse {
  courseCode: string;
  courseTitle: string;
  courseType: CourseKind;
  credits: number;
  slot: string;
  venue: string;
  faculty: string;
}

export interface ParsedTimetableData {
  semesterId?: string | null;
  semesterLabel: string | null;
  totalCredits: number;
  courses: ParsedTimetableCourse[];
  slots: TimetableSlot[];
}

export type ParseTimetableResult =
  | { ok: true; data: ParsedTimetableData }
  | {
      ok: false;
      reason: 'timetable-grid-not-found' | 'invalid-timetable-structure';
    };

interface TimeWindow {
  start: string;
  end: string;
}

const VALID_DAYS = new Set<TimetableDay>([
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
]);

const TIME_PATTERN = /^\d{1,2}:\d{2}$/;
const LAB_SLOT_NUM_PATTERN = /^L(\d+)$/i;

function normalizeTime(raw: string): string | null {
  if (!TIME_PATTERN.test(raw)) {
    return null;
  }
  const [hStr, mStr] = raw.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function toMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return Number(hStr ?? '0') * 60 + Number(mStr ?? '0');
}

function areConsecutiveLabPair(prevSlot: string, nextSlot: string): boolean {
  const prevTokens = prevSlot.split('+').map((s) => s.trim()).filter(Boolean);
  const lastPrev = prevTokens[prevTokens.length - 1] ?? '';
  const prevMatch = LAB_SLOT_NUM_PATTERN.exec(lastPrev);
  const nextMatch = LAB_SLOT_NUM_PATTERN.exec(nextSlot.trim());
  if (!prevMatch || !nextMatch) {
    return false;
  }
  const prevNum = Number(prevMatch[1]);
  const nextNum = Number(nextMatch[1]);
  return prevNum % 2 === 1 && nextNum === prevNum + 1;
}

function canMergeLabSlots(prev: TimetableSlot, next: TimetableSlot): boolean {
  if (
    prev.courseType !== 'LAB' ||
    next.courseType !== 'LAB' ||
    prev.day !== next.day ||
    prev.courseCode !== next.courseCode ||
    prev.venue !== next.venue
  ) {
    return false;
  }
  const prevEnd = toMinutes(prev.endTime);
  const nextStart = toMinutes(next.startTime);
  if (nextStart < toMinutes(prev.startTime)) {
    return false;
  }
  // Direct continuation (e.g. 08:50->08:50 or 10:40->10:41 across dummy :01/:41/:51 spacer columns)
  if (Math.abs(nextStart - prevEnd) <= 1) {
    return true;
  }
  // Consecutive odd+even lab pair (e.g. L3+L4, L9+L10, L25+L26) across spacer columns
  return areConsecutiveLabPair(prev.slot, next.slot) && nextStart - prevEnd <= 15;
}

function findMatchingLabIndex(
  slots: readonly TimetableSlot[],
  target: TimetableSlot,
): number {
  for (let i = slots.length - 1; i >= 0; i--) {
    const candidate = slots[i]!;
    if (
      candidate.courseType === 'LAB' &&
      candidate.day === target.day &&
      candidate.courseCode === target.courseCode &&
      candidate.venue === target.venue
    ) {
      return i;
    }
  }
  return -1;
}

function mergeConsecutiveLabSlots(slots: TimetableSlot[]): TimetableSlot[] {
  const result: TimetableSlot[] = [];
  for (const slot of slots) {
    const prevIdx =
      slot.courseType === 'LAB' ? findMatchingLabIndex(result, slot) : -1;
    if (prevIdx !== -1 && canMergeLabSlots(result[prevIdx]!, slot)) {
      const prev = result[prevIdx]!;
      const mergedSlotName = prev.slot
        .split('+')
        .includes(slot.slot)
        ? prev.slot
        : `${prev.slot}+${slot.slot}`;
      result[prevIdx] = {
        ...prev,
        slot: mergedSlotName,
        endTime:
          toMinutes(slot.endTime) >= toMinutes(prev.endTime)
            ? slot.endTime
            : prev.endTime,
      };
    } else {
      result.push(slot);
    }
  }
  return result;
}

function parseRegisteredCourses(doc: Document): {
  courses: ParsedTimetableCourse[];
  classNbrs: string[];
  totalCredits: number;
} {
  const rows = doc.querySelectorAll('#studentTimeTable ~ #loadMyFragment table.tt-table tbody tr, table.tt-table tbody tr');
  const seen = new Set<Element>();
  const courses: ParsedTimetableCourse[] = [];
  const classNbrs: string[] = [];

  for (const row of rows) {
    if (seen.has(row)) {
      continue;
    }
    seen.add(row);
    const cells = row.querySelectorAll(':scope > td');
    if (cells.length < 10) {
      continue;
    }
    const courseCell = cells[3];
    const ltpcText = cleanText(cells[4]);
    const classNbr = cleanText(cells[7]);
    const slotVenueCell = cells[8];
    const facultyCell = cells[9];

    const courseLines = [...(courseCell?.querySelectorAll('div') ?? [])].map(cleanText);
    const titleLine = courseLines[0] ?? cleanText(courseCell);
    const typeLine = courseLines[1] ?? '';
    const dashIdx = titleLine.indexOf(' - ');
    if (dashIdx === -1) {
      continue;
    }
    const courseCode = titleLine.slice(0, dashIdx).trim();
    const courseTitle = titleLine.slice(dashIdx + 3).trim();
    const courseType = classifyCourseType(typeLine);

    const creditTokens = ltpcText.split(/\s+/);
    const parsedCredits = Number(creditTokens[creditTokens.length - 1] ?? '0');
    const credits = Number.isFinite(parsedCredits) ? parsedCredits : 0;

    const slotLines = [...(slotVenueCell?.querySelectorAll('div') ?? [])].map(cleanText);
    const slot = (slotLines[0] ?? '').replace(/\s*-\s*$/, '').trim();
    const venue = slotLines[1] ?? '';

    const facultyLines = [...(facultyCell?.querySelectorAll('div') ?? [])].map(cleanText);
    const faculty = (facultyLines[0] ?? cleanText(facultyCell))
      .replace(/\s*-\s*$/, '')
      .trim();

    if (classNbr) {
      classNbrs.push(classNbr);
    }
    courses.push({
      courseCode,
      courseTitle,
      courseType,
      credits,
      slot,
      venue,
      faculty,
    });
  }

  const creditsBadge = cleanText(doc.querySelector('.tt-credits b'));
  const badgeCredits = Number(creditsBadge);
  const sumCredits = courses.reduce((sum, c) => sum + c.credits, 0);
  const totalCredits =
    creditsBadge && Number.isFinite(badgeCredits) ? badgeCredits : sumCredits;

  return { courses, classNbrs, totalCredits };
}

function buildTimeWindows(
  startCells: Element[],
  endCells: Element[],
): Array<TimeWindow | null> {
  const len = Math.min(startCells.length, endCells.length);
  const windows: Array<TimeWindow | null> = [];
  for (let i = 0; i < len; i++) {
    const start = normalizeTime(cleanText(startCells[i]));
    const end = normalizeTime(cleanText(endCells[i]));
    if (start && end) {
      windows.push({ start, end });
    } else {
      windows.push(null);
    }
  }
  return windows;
}

function parseSlotCell(
  rawText: string,
  rowKind: CourseKind,
  day: TimetableDay,
  window: TimeWindow,
  courseLookup: Map<string, ParsedTimetableCourse>,
): TimetableSlot | null {
  const parts = rawText.split('-').map((p) => p.trim()).filter(Boolean);
  // Scheduled cells follow <SLOT>-<COURSE_CODE>-<TYPE_TAG>-<VENUE...>-<BATCH>
  if (parts.length < 4) {
    return null;
  }
  const slot = parts[0];
  const courseCode = parts[1];
  const typeTag = parts[2];
  if (!slot || !courseCode || !typeTag) {
    return null;
  }

  const courseType = classifyCourseType(typeTag) === 'OTHER' ? rowKind : classifyCourseType(typeTag);
  const venueParts = parts.length >= 5 ? parts.slice(3, -1) : parts.slice(3);
  const venue = venueParts.join('-');

  const meta =
    courseLookup.get(`${courseCode}:${courseType}`) ??
    courseLookup.get(`${courseCode}:*`);

  return {
    courseCode,
    courseTitle: meta?.courseTitle ?? courseCode,
    courseType,
    slot,
    day,
    startTime: window.start,
    endTime: window.end,
    venue: venue || meta?.venue || '',
    faculty: meta?.faculty ?? '',
  };
}

/**
 * Parse VTOP's Time Table page (course metadata + Theory/Lab schedule grid).
 * Returns { ok: false } gracefully when the expected timetable DOM is missing or malformed.
 */
export function parseTimetable(doc: Document): ParseTimetableResult {
  const grid = doc.querySelector('#timeTableStyle');
  if (!grid) {
    return { ok: false, reason: 'timetable-grid-not-found' };
  }

  const rows = [...grid.querySelectorAll('tbody > tr, tr')].filter(
    (tr) => tr.closest('table') === grid,
  );
  if (rows.length < 6) {
    return { ok: false, reason: 'invalid-timetable-structure' };
  }

  const { courses, classNbrs, totalCredits } = parseRegisteredCourses(doc);
  const courseLookup = new Map<string, ParsedTimetableCourse>();
  for (const course of courses) {
    courseLookup.set(`${course.courseCode}:${course.courseType}`, course);
    if (!courseLookup.has(`${course.courseCode}:*`)) {
      courseLookup.set(`${course.courseCode}:*`, course);
    }
  }

  let theoryWindows: Array<TimeWindow | null> = [];
  let labWindows: Array<TimeWindow | null> = [];
  let activeDay: TimetableDay | null = null;
  const slots: TimetableSlot[] = [];

  for (let i = 0; i < rows.length; i++) {
    const cells = [...(rows[i]?.querySelectorAll(':scope > td, :scope > th') ?? [])];
    if (cells.length < 3) {
      continue;
    }

    const firstText = cleanText(cells[0]).toUpperCase();
    const secondText = cleanText(cells[1]).toUpperCase();

    // Header time bands: THEORY Start/End or LAB Start/End
    if ((firstText === 'THEORY' || firstText === 'LAB') && secondText === 'START') {
      const nextRowCells = [
        ...(rows[i + 1]?.querySelectorAll(':scope > td, :scope > th') ?? []),
      ];
      if (cleanText(nextRowCells[0]).toUpperCase() === 'END') {
        const windows = buildTimeWindows(cells.slice(2), nextRowCells.slice(1));
        if (firstText === 'THEORY') {
          theoryWindows = windows;
        } else {
          labWindows = windows;
        }
        i += 1;
        continue;
      }
    }

    let rowKind: CourseKind | null = null;
    let slotCells: Element[] = [];

    if (VALID_DAYS.has(firstText as TimetableDay)) {
      activeDay = firstText as TimetableDay;
      rowKind = secondText === 'LAB' ? 'LAB' : 'THEORY';
      slotCells = cells.slice(2);
    } else if (activeDay && (firstText === 'THEORY' || firstText === 'LAB')) {
      rowKind = firstText === 'LAB' ? 'LAB' : 'THEORY';
      slotCells = cells.slice(1);
    }

    if (!activeDay || !rowKind) {
      continue;
    }

    const windows = rowKind === 'LAB' ? labWindows : theoryWindows;
    if (windows.length === 0) {
      return { ok: false, reason: 'invalid-timetable-structure' };
    }

    for (let col = 0; col < slotCells.length; col++) {
      const win = windows[col];
      if (!win) {
        continue;
      }
      const raw = cleanText(slotCells[col]);
      if (!raw || raw === '-' || raw === '--' || raw.toLowerCase() === 'lunch') {
        continue;
      }
      const parsedSlot = parseSlotCell(raw, rowKind, activeDay, win, courseLookup);
      if (parsedSlot) {
        slots.push(parsedSlot);
      }
    }
  }

  if (theoryWindows.length === 0 && labWindows.length === 0) {
    return { ok: false, reason: 'invalid-timetable-structure' };
  }

  const semesterInfo = parseSemesterInfo(doc, classNbrs);

  return {
    ok: true,
    data: {
      semesterId: semesterInfo.id,
      semesterLabel: semesterInfo.label,
      totalCredits,
      courses,
      slots: mergeConsecutiveLabSlots(slots),
    },
  };
}
