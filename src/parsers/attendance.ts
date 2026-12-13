import type { CourseKind } from '../core/storage/schema';
import {
  classifyCourseType,
  cleanText,
  parseSemesterLabel,
} from './shared';

export interface ParsedAttendanceCourse {
  id: string;
  courseCode: string;
  courseTitle: string;
  courseType: CourseKind;
  courseTypeLabel: string;
  classId: string;
  slot: string;
  venue: string;
  faculty: string;
  attended: number;
  total: number;
  reportedPercent: number | null;
  defaultSessionWeight: number;
  debarStatus: string;
}

export interface ParsedAttendanceData {
  semesterLabel: string | null;
  courses: ParsedAttendanceCourse[];
}

export type ParseAttendanceResult =
  | { ok: true; data: ParsedAttendanceData }
  | {
      ok: false;
      reason: 'attendance-table-not-found' | 'no-attendance-rows';
    };

function hasLabSlotToken(slot: string): boolean {
  return slot
    .split(/[+,\s/]+/)
    .some((token) => /^L\d+$/i.test(token.trim()));
}

function splitCourseDetail(raw: string): {
  courseCode: string;
  courseTitle: string;
  courseTypeLabel: string;
  courseType: CourseKind;
} {
  const firstSep = raw.indexOf(' - ');
  const lastSep = raw.lastIndexOf(' - ');
  if (firstSep === -1) {
    return {
      courseCode: raw,
      courseTitle: raw,
      courseTypeLabel: '',
      courseType: classifyCourseType(raw),
    };
  }
  if (lastSep === firstSep) {
    return {
      courseCode: raw.slice(0, firstSep).trim(),
      courseTitle: raw.slice(firstSep + 3).trim(),
      courseTypeLabel: '',
      courseType: 'OTHER',
    };
  }
  const courseCode = raw.slice(0, firstSep).trim();
  const courseTitle = raw.slice(firstSep + 3, lastSep).trim();
  const courseTypeLabel = raw.slice(lastSep + 3).trim();
  return {
    courseCode,
    courseTitle,
    courseTypeLabel,
    courseType: classifyCourseType(courseTypeLabel),
  };
}

function splitClassDetail(raw: string): {
  classId: string;
  slot: string;
  venue: string;
} {
  const parts = raw.split(' - ').map((p) => p.trim());
  return {
    classId: parts[0] ?? '',
    slot: parts[1] ?? '',
    venue: parts.slice(2).join(' - '),
  };
}

function resolveCourseKindAndWeight(
  parsedKind: CourseKind,
  courseTypeLabel: string,
  slot: string,
): { courseType: CourseKind; defaultSessionWeight: number } {
  const isLabFromType =
    parsedKind === 'LAB' ||
    /\b(?:LAB|ELA|LO|LA|LBC)\b/i.test(courseTypeLabel);
  const isLabFromSlot = hasLabSlotToken(slot);

  if (isLabFromType || isLabFromSlot) {
    return { courseType: 'LAB', defaultSessionWeight: 2 };
  }
  return { courseType: parsedKind, defaultSessionWeight: 1 };
}

/**
 * Parse VTOP's Class Attendance summary table (#AttendanceDetailDataTable).
 */
export function parseAttendance(doc: Document): ParseAttendanceResult {
  const table = doc.querySelector('#AttendanceDetailDataTable');
  if (!table) {
    return { ok: false, reason: 'attendance-table-not-found' };
  }

  const rows = [...table.querySelectorAll('tbody > tr')];
  const courses: ParsedAttendanceCourse[] = [];
  const classIds: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const cells = rows[i]?.querySelectorAll(':scope > td') ?? [];
    if (cells.length < 8) {
      continue;
    }

    const courseInfo = splitCourseDetail(cleanText(cells[2]));
    const classInfo = splitClassDetail(cleanText(cells[3]));
    const faculty = cleanText(cells[4]);
    const attendedRaw = Number.parseInt(cleanText(cells[5]), 10);
    const totalRaw = Number.parseInt(cleanText(cells[6]), 10);

    if (
      !Number.isFinite(attendedRaw) ||
      !Number.isFinite(totalRaw) ||
      attendedRaw < 0 ||
      totalRaw < 0
    ) {
      continue;
    }

    const total = totalRaw;
    const attended = Math.min(attendedRaw, total);
    const pctText = cleanText(cells[7]).replace('%', '').trim();
    const pctNum = Number(pctText);
    const reportedPercent = pctText !== '' && Number.isFinite(pctNum) ? pctNum : null;
    const debarStatus = cells[8] ? cleanText(cells[8]) || '-' : '-';

    if (classInfo.classId) {
      classIds.push(classInfo.classId);
    }

    const { courseType, defaultSessionWeight } = resolveCourseKindAndWeight(
      courseInfo.courseType,
      courseInfo.courseTypeLabel,
      classInfo.slot,
    );

    courses.push({
      id: classInfo.classId || `${courseInfo.courseCode}-${i}`,
      ...courseInfo,
      courseType,
      ...classInfo,
      faculty,
      attended,
      total,
      reportedPercent,
      defaultSessionWeight,
      debarStatus,
    });
  }

  if (courses.length === 0) {
    return { ok: false, reason: 'no-attendance-rows' };
  }

  return {
    ok: true,
    data: {
      semesterLabel: parseSemesterLabel(doc, classIds),
      courses,
    },
  };
}
