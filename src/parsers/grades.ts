import { isCreditsOrCurriculumPage } from '../adapters/vitap';
import {
  gradeToPoints,
  type VitGradeLetter,
} from '../core/calculators/cgpa';
import { cleanText } from './shared';

export interface ParsedGradeCourse {
  courseCode: string;
  courseTitle: string;
  courseType: string;
  credits: number;
  grade: string;
  gradePoint: number | null;
  examMonth: string;
  resultDeclared: string;
}

export type GradeCounts = Record<VitGradeLetter, number>;

export interface ParsedGradeHistory {
  creditsRegistered: number;
  creditsEarned: number;
  gradedCredits: number;
  cgpa: number;
  gradeCounts: GradeCounts;
  courses: ParsedGradeCourse[];
}

export type ParseGradeHistoryResult =
  | { ok: true; data: ParsedGradeHistory }
  | {
      ok: false;
      reason: 'grade-history-not-found' | 'no-grade-summary';
    };

function parseNonNegativeNum(raw: string): number | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!normalized) {
    return null;
  }
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

interface ParsedSummaryFields {
  creditsRegistered: number;
  creditsEarned: number;
  cgpa: number;
  gradeCounts: GradeCounts;
}

const SUMMARY_HEADER_KEYS: ReadonlyArray<
  readonly [keyof GradeCounts | 'creditsRegistered' | 'creditsEarned' | 'cgpa', RegExp]
> = [
  ['creditsRegistered', /credits?\s*registered/i],
  ['creditsEarned', /credits?\s*earned/i],
  ['cgpa', /\bcgpa\b/i],
  ['S', /^s(?:\s*grades?)?$/i],
  ['A', /^a(?:\s*grades?)?$/i],
  ['B', /^b(?:\s*grades?)?$/i],
  ['C', /^c(?:\s*grades?)?$/i],
  ['D', /^d(?:\s*grades?)?$/i],
  ['E', /^e(?:\s*grades?)?$/i],
  ['F', /^f(?:\s*grades?)?$/i],
  ['N', /^n(?:\s*grades?)?$/i],
];

function extractSummaryFromTable(table: Element): ParsedSummaryFields | null {
  const rows = [...table.querySelectorAll('tr')];
  if (rows.length === 0) {
    return null;
  }

  let colMap: Partial<Record<string, number>> | null = null;
  let headerRowEl: Element | null = null;

  for (const row of rows) {
    const cells = [...row.querySelectorAll(':scope > th, :scope > td')];
    if (cells.length < 3) {
      continue;
    }
    const candidateMap: Partial<Record<string, number>> = {};
    let hits = 0;
    cells.forEach((cell, idx) => {
      const label = cleanText(cell);
      for (const [key, pattern] of SUMMARY_HEADER_KEYS) {
        if (pattern.test(label) && candidateMap[key] === undefined) {
          candidateMap[key] = idx;
          hits++;
        }
      }
    });
    if (candidateMap.cgpa !== undefined && hits >= 2) {
      colMap = candidateMap;
      headerRowEl = row;
      break;
    }
  }

  const dataRows = rows.filter((row) => row !== headerRowEl && !row.closest('thead'));

  if (colMap) {
    for (const row of dataRows) {
      const cells = [...row.querySelectorAll(':scope > td, :scope > th')];
      const cgpaIdx = colMap.cgpa;
      if (cgpaIdx === undefined || cells.length <= cgpaIdx) {
        continue;
      }
      const cgpa = parseNonNegativeNum(cleanText(cells[cgpaIdx]));
      const creditsRegistered =
        colMap.creditsRegistered !== undefined
          ? parseNonNegativeNum(cleanText(cells[colMap.creditsRegistered]))
          : 0;
      const creditsEarned =
        colMap.creditsEarned !== undefined
          ? parseNonNegativeNum(cleanText(cells[colMap.creditsEarned]))
          : creditsRegistered;

      if (
        cgpa === null ||
        cgpa > 10 ||
        creditsRegistered === null ||
        creditsEarned === null
      ) {
        continue;
      }

      const readCount = (letter: keyof GradeCounts): number => {
        const idx = colMap?.[letter];
        return idx !== undefined ? parseNonNegativeNum(cleanText(cells[idx])) ?? 0 : 0;
      };

      return {
        creditsRegistered,
        creditsEarned,
        cgpa,
        gradeCounts: {
          S: readCount('S'),
          A: readCount('A'),
          B: readCount('B'),
          C: readCount('C'),
          D: readCount('D'),
          E: readCount('E'),
          F: readCount('F'),
          N: readCount('N'),
        },
      };
    }
  }

  // Fallback for positional 11-column summary tables lacking explicit header labels
  for (const row of dataRows) {
    const cells = [...row.querySelectorAll(':scope > td')];
    if (cells.length < 11) {
      continue;
    }
    const creditsRegistered = parseNonNegativeNum(cleanText(cells[0]));
    const creditsEarned = parseNonNegativeNum(cleanText(cells[1]));
    const cgpa = parseNonNegativeNum(cleanText(cells[2]));
    if (
      creditsRegistered === null ||
      creditsEarned === null ||
      cgpa === null ||
      cgpa > 10
    ) {
      continue;
    }
    return {
      creditsRegistered,
      creditsEarned,
      cgpa,
      gradeCounts: {
        S: parseNonNegativeNum(cleanText(cells[3])) ?? 0,
        A: parseNonNegativeNum(cleanText(cells[4])) ?? 0,
        B: parseNonNegativeNum(cleanText(cells[5])) ?? 0,
        C: parseNonNegativeNum(cleanText(cells[6])) ?? 0,
        D: parseNonNegativeNum(cleanText(cells[7])) ?? 0,
        E: parseNonNegativeNum(cleanText(cells[8])) ?? 0,
        F: parseNonNegativeNum(cleanText(cells[9])) ?? 0,
        N: parseNonNegativeNum(cleanText(cells[10])) ?? 0,
      },
    };
  }

  return null;
}

function parseCourses(root: ParentNode): ParsedGradeCourse[] {
  const scopedRows = [
    ...root.querySelectorAll(
      '.col-md-12:nth-of-type(2) tr.tableContent:not([id^="detailsView_"])',
    ),
  ];
  let candidateRows = scopedRows;
  if (candidateRows.length === 0) {
    const tables = [...root.querySelectorAll('table')];
    const matchingTable = tables.find((table) => {
      const boxHeader = cleanText(table.closest('.box')?.querySelector('.box-header'));
      if (/effective\s+grades/i.test(boxHeader)) {
        return true;
      }
      const headers = [...table.querySelectorAll('th, tr.tableHeader td, thead td')]
        .map((el) => cleanText(el))
        .join(' | ');
      return /\bcourse\s*code\b/i.test(headers) && /\bgrade\b/i.test(headers);
    });
    if (matchingTable) {
      candidateRows = [
        ...matchingTable.querySelectorAll('tr.tableContent:not([id^="detailsView_"])'),
      ].filter((row) => row.closest('table') === matchingTable);
    }
  }

  const courses: ParsedGradeCourse[] = [];

  for (const row of candidateRows) {
    const cells = row.querySelectorAll(':scope > td');
    if (cells.length < 8) {
      continue;
    }
    const slNo = cleanText(cells[0]);
    if (!/^\d+$/.test(slNo)) {
      continue;
    }
    const courseCode = cleanText(cells[1]);
    const courseTitle = cleanText(cells[2]);
    const courseType = cleanText(cells[3]);
    const credits = parseNonNegativeNum(cleanText(cells[4]));
    const grade = cleanText(cells[5]).toUpperCase();
    const examMonth = cleanText(cells[6]);
    const resultDeclared = cleanText(cells[7]);

    if (!courseCode || credits === null || !grade) {
      continue;
    }

    courses.push({
      courseCode,
      courseTitle,
      courseType,
      credits,
      grade,
      gradePoint: gradeToPoints(grade),
      examMonth,
      resultDeclared,
    });
  }

  return courses;
}

/**
 * Parse VTOP's Student Grade History page (#studentGradeView or CGPA Details section)
 * for CGPA, credits, and completed courses.
 */
export function parseGradeHistory(doc: Document): ParseGradeHistoryResult {
  if (isCreditsOrCurriculumPage(doc)) {
    return { ok: false, reason: 'grade-history-not-found' };
  }
  const form = doc.querySelector('#studentGradeView, #studentGradeHistory');
  const mainSection =
    doc.querySelector('#main-section') ??
    doc.querySelector('#core-container') ??
    doc.body;

  const hasGradeHistoryHeading = Boolean(
    mainSection &&
      /student\s+grade\s+history|cgpa\s+details/i.test(cleanText(mainSection)),
  );

  if (!form && !hasGradeHistoryHeading) {
    return { ok: false, reason: 'grade-history-not-found' };
  }

  const scopes: ParentNode[] = [];
  if (form) {
    scopes.push(form);
  }
  if (mainSection && mainSection !== form) {
    scopes.push(mainSection);
  }

  let summary: ParsedSummaryFields | null = null;
  for (const scope of scopes) {
    const tables = [...scope.querySelectorAll('table')];
    // Prefer tables inside .box whose header mentions CGPA, then all tables in scope.
    tables.sort((a, b) => {
      const aBoxCgpa = /cgpa/i.test(
        cleanText(a.closest('.box')?.querySelector('.box-header')),
      )
        ? 0
        : 1;
      const bBoxCgpa = /cgpa/i.test(
        cleanText(b.closest('.box')?.querySelector('.box-header')),
      )
        ? 0
        : 1;
      return aBoxCgpa - bBoxCgpa;
    });

    for (const table of tables) {
      summary = extractSummaryFromTable(table);
      if (summary) {
        break;
      }
    }
    if (summary) {
      break;
    }
  }

  if (!summary) {
    return { ok: false, reason: 'no-grade-summary' };
  }

  const courseRoot: ParentNode = form ?? mainSection ?? doc;
  let courses = parseCourses(courseRoot);
  if (courses.length === 0 && mainSection && mainSection !== courseRoot) {
    courses = parseCourses(mainSection);
  }

  const gradedFromCourses = courses.reduce(
    (sum, c) => (c.gradePoint !== null ? sum + c.credits : sum),
    0,
  );
  const gradedCredits =
    gradedFromCourses > 0 ? gradedFromCourses : summary.creditsEarned;

  return {
    ok: true,
    data: {
      creditsRegistered: summary.creditsRegistered,
      creditsEarned: summary.creditsEarned,
      gradedCredits,
      cgpa: summary.cgpa,
      gradeCounts: summary.gradeCounts,
      courses,
    },
  };
}
