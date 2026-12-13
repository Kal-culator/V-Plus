import type { CourseKind } from '../core/storage/schema';

/** Normalize inner text whitespace from scraped VTOP DOM nodes. */
export function cleanText(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Classify VTOP course/slot type labels into normalized CourseKind values without false substring matches. */
export function classifyCourseType(raw: string): CourseKind {
  const upper = raw.toUpperCase();
  if (/(?:\b(?:LAB|ELA|LA|LO|LBC)\b|EMBEDDED\s*LAB|LAB\s*ONLY)/i.test(upper)) {
    return 'LAB';
  }
  if (/(?:\b(?:PROJECT|EPJ|PJ)\b)/i.test(upper)) {
    return 'PROJECT';
  }
  if (/(?:\b(?:THEORY|ETH|TH|TO)\b)/i.test(upper)) {
    return 'THEORY';
  }
  return 'OTHER';
}

export interface ParsedSemesterInfo {
  id: string | null;
  label: string | null;
}

/**
 * Resolve active semester ID and label from #semesterSubId or infer them from ClassNbr
 * prefixes when VTOP's AJAX fragment leaves "-- Choose Semester --" selected in DOM.
 */
export function parseSemesterInfo(
  doc: Document,
  classIds: readonly string[],
): ParsedSemesterInfo {
  const select = doc.querySelector('#semesterSubId');
  if (!(select instanceof HTMLSelectElement)) {
    return { id: null, label: null };
  }
  const options = [...select.options];
  const explicit = options.find((opt) => opt.selected && opt.value.trim() !== '');
  if (explicit) {
    return { id: explicit.value.trim(), label: cleanText(explicit) };
  }
  if (select.value.trim() !== '') {
    const byValue = options.find((opt) => opt.value === select.value);
    if (byValue) {
      return { id: byValue.value.trim(), label: cleanText(byValue) };
    }
  }
  const sortedByLen = options
    .filter((opt) => opt.value.trim() !== '')
    .sort((a, b) => b.value.length - a.value.length);
  for (const opt of sortedByLen) {
    if (classIds.some((id) => id.startsWith(opt.value))) {
      return { id: opt.value.trim(), label: cleanText(opt) };
    }
  }
  return { id: null, label: null };
}

/**
 * Resolve active semester label from #semesterSubId or infer it from ClassNbr prefixes
 * when VTOP's AJAX fragment leaves "-- Choose Semester --" selected in DOM.
 */
export function parseSemesterLabel(
  doc: Document,
  classIds: readonly string[],
): string | null {
  return parseSemesterInfo(doc, classIds).label;
}
