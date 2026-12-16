import type { ExtensionSettings } from '../../core/storage/schema';
import { listZipEntryPaths, renameZipEntries } from './zip-renamer';

const DEFAULT_MAX_FILENAME_LENGTH = 120;
const ILLEGAL_FILENAME_CHARS_RE = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
const TRAILING_PUNCT_OR_SPACE_RE = /[\s,.\-–—_]+$/g;
const EDGE_PUNCT_OR_SPACE_RE = /^[\s,.\-–—_]+|[\s,.\-–—_]+$/g;
const WEEKDAY_RE =
  /^(?:MON(?:DAY)?|TUE(?:SDAY)?|WED(?:NESDAY)?|THU(?:RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?|SUN(?:DAY)?)$/i;
const NUMERIC_SLNO_RE = /^\d+\.?$/;
const TOPIC_HEADER_RE = /topic/i;
const BULK_MATERIAL_DOWNLOAD_RE = /allCourseM[ae]terialDownload(?:\/(1|2))?(?:\/|\?|#|$)/i;

const MONTH_NAME_TO_NUM: Readonly<Record<string, string>> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const IGNORED_URL_EXTENSIONS = new Set([
  'do',
  'jsp',
  'jspx',
  'html',
  'htm',
  'xhtml',
  'aspx',
  'asp',
  'php',
  'action',
  'cgi',
  'pl',
]);

const MIME_TO_EXTENSION: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/vnd.rar': 'rar',
  'application/x-rar-compressed': 'rar',
  'application/x-7z-compressed': '7z',
  'application/x-tar': 'tar',
  'application/gzip': 'gz',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/rtf': 'rtf',
  'application/json': 'json',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
};

const COURSE_PAGE_SELECTOR =
  '#studentCoursePage, #studentCoursePageForm, #CoursePageForm, form[name*="CoursePage" i], form[action*="StudentCoursePage" i], form[action*="CoursePage" i]';

const EXCLUDED_SHELL_SELECTOR =
  '#sidePanel, #expandedSideBar, #vtopHeader, .vtop-helper-nav, #vh-palette, [data-vh-course-material-tmp="true"]';

const bypassedTriggers = new WeakSet<Element>();
const inFlightTriggers = new WeakSet<Element>();

export interface InferExtensionMeta {
  contentDisposition?: string | null;
  url?: string | null;
  mimeType?: string | null;
}

export interface HandleCourseMaterialOptions {
  enabled?: boolean;
  fetchImpl?: typeof fetch;
  openImpl?: (url: string, target?: string, features?: string) => unknown;
}

interface MaterialFetchRequest {
  url: string;
  init: RequestInit;
  isVtopDownload?: boolean;
  bulkMode?: '1' | '2' | 'other';
}

interface VtopDownloadCall {
  urlText: string;
  dataToSend: string | null;
}

interface VtopAuthParams {
  csrfName: string;
  csrfValue: string;
  authorizedId: string;
}

interface LectureRowEntry {
  topic: string;
  slNo: string;
  materialCount: number;
}

interface CourseHeaderMeta {
  courseCode: string;
  courseTitle: string;
}

/**
 * Sanitize a VTOP Topic cell string into a safe cross-platform filename stem,
 * respecting word boundaries when truncating to maxLength.
 */
export function sanitizeTopicFilename(
  raw: string,
  maxLength = DEFAULT_MAX_FILENAME_LENGTH,
): string {
  const withoutIllegal = raw.replace(ILLEGAL_FILENAME_CHARS_RE, '');
  let cleaned = withoutIllegal.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(EDGE_PUNCT_OR_SPACE_RE, '');

  if (maxLength > 0 && cleaned.length > maxLength) {
    let sliced = cleaned.slice(0, maxLength);
    const nextChar = cleaned.charAt(maxLength);
    if (nextChar && !/[\s,.\-–—_]/.test(nextChar) && !TRAILING_PUNCT_OR_SPACE_RE.test(sliced)) {
      const boundaryMatch = /[\s,.\-–—_](?=[^\s,.\-–—_]*$)/.exec(sliced);
      if (boundaryMatch && boundaryMatch.index > Math.floor(maxLength / 2)) {
        sliced = sliced.slice(0, boundaryMatch.index);
      }
    }
    cleaned = sliced.replace(TRAILING_PUNCT_OR_SPACE_RE, '');
  }

  if (!cleaned || /^[-–—_.\s]+$/.test(cleaned)) {
    return '';
  }

  return cleaned;
}

function extractExtensionFromFilename(rawName: string): string {
  const trimmed = rawName.trim().replace(/^["']|["']$/g, '');
  const withoutQuery = trimmed.split(/[?#]/)[0] ?? '';
  const baseName = withoutQuery.split(/[\\/]/).pop() ?? '';
  const match = /\.([a-zA-Z0-9]{1,10})$/.exec(baseName);
  return match?.[1] ? match[1].toLowerCase() : '';
}

function parseContentDispositionFilename(header: string): string {
  // RFC 5987 UTF-8 filename* takes priority when present.
  const extMatch = /filename\*\s*=\s*(?:[a-zA-Z0-9_-]+'[a-zA-Z0-9_-]*')?([^;\r\n]+)/i.exec(header);
  if (extMatch?.[1]) {
    const rawVal = extMatch[1].trim().replace(/^["']|["']$/g, '');
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }

  const quotedMatch = /filename\s*=\s*"([^"\r\n]+)"/i.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }

  const plainMatch = /filename\s*=\s*([^;\r\n]+)/i.exec(header);
  return plainMatch?.[1]?.trim() ?? '';
}

/**
 * Infer a download file extension from Content-Disposition, URL path, or MIME type.
 */
export function inferFileExtension(meta: InferExtensionMeta): string {
  if (meta.contentDisposition) {
    const cdName = parseContentDispositionFilename(meta.contentDisposition);
    const cdExt = extractExtensionFromFilename(cdName);
    if (cdExt) {
      return cdExt;
    }
  }

  if (meta.url) {
    let pathname = '';
    try {
      pathname = new URL(meta.url, 'https://vtop.vitap.ac.in').pathname;
    } catch {
      pathname = meta.url.split(/[?#]/)[0] ?? '';
    }
    const urlExt = extractExtensionFromFilename(pathname);
    if (urlExt && !IGNORED_URL_EXTENSIONS.has(urlExt)) {
      return urlExt;
    }
  }

  if (meta.mimeType) {
    const normalizedMime = meta.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    const mapped = MIME_TO_EXTENSION[normalizedMime];
    if (mapped) {
      return mapped;
    }
  }

  return '';
}

function getRowCells(row: HTMLTableRowElement): HTMLTableCellElement[] {
  if (row.cells && row.cells.length > 0) {
    return Array.from(row.cells);
  }
  return Array.from(row.children).filter(
    (child): child is HTMLTableCellElement =>
      child.tagName === 'TD' || child.tagName === 'TH',
  );
}

function getDirectCellsByTag(
  row: HTMLTableRowElement,
  tagName: 'TD' | 'TH',
): HTMLTableCellElement[] {
  return Array.from(row.children).filter(
    (child): child is HTMLTableCellElement => child.tagName === tagName,
  );
}

function normalizeCellText(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function findColumnIndex(
  headerRow: HTMLTableRowElement | null,
  pattern: RegExp,
): number {
  if (!headerRow) {
    return -1;
  }
  let colOffset = 0;
  for (const cell of getRowCells(headerRow)) {
    const label = normalizeCellText(cell);
    const span = Math.max(1, cell.colSpan || 1);
    if (pattern.test(label)) {
      return colOffset;
    }
    colOffset += span;
  }
  return -1;
}

function getCellAtColOffset(
  row: HTMLTableRowElement,
  targetColIndex: number,
): HTMLTableCellElement | null {
  if (targetColIndex < 0) {
    return null;
  }
  let colOffset = 0;
  for (const cell of getRowCells(row)) {
    const span = Math.max(1, cell.colSpan || 1);
    if (colOffset <= targetColIndex && targetColIndex < colOffset + span) {
      return cell;
    }
    colOffset += span;
  }
  return null;
}

function findHeaderRowForPattern(
  table: HTMLTableElement,
  pattern: RegExp,
): { headerRow: HTMLTableRowElement | null; colIndex: number } {
  const thCells = Array.from(table.querySelectorAll('th'));
  for (const th of thCells) {
    if (pattern.test(normalizeCellText(th))) {
      const candidateRow = th.closest('tr');
      if (candidateRow instanceof HTMLTableRowElement && candidateRow.closest('table') === table) {
        const colIndex = findColumnIndex(candidateRow, pattern);
        if (colIndex >= 0) {
          return { headerRow: candidateRow, colIndex };
        }
      }
    }
  }

  const firstRow = table.querySelector('tr');
  if (firstRow instanceof HTMLTableRowElement && firstRow.closest('table') === table) {
    const firstRowCells = Array.from(firstRow.querySelectorAll('th, td'));
    if (firstRowCells.some((cell) => pattern.test(normalizeCellText(cell)))) {
      const colIndex = findColumnIndex(firstRow, pattern);
      if (colIndex >= 0) {
        return { headerRow: firstRow, colIndex };
      }
    }
  }

  return { headerRow: null, colIndex: -1 };
}

/**
 * Read the Topic cell text for the table row containing a material download trigger.
 */
export function extractRowTopic(trigger: Element): string {
  const row = trigger.closest('tr');
  if (!(row instanceof HTMLTableRowElement)) {
    return '';
  }
  const table = row.closest('table');
  if (!(table instanceof HTMLTableElement)) {
    return '';
  }

  const { headerRow, colIndex: topicColIndex } = findHeaderRowForPattern(table, TOPIC_HEADER_RE);
  if (topicColIndex >= 0) {
    if (headerRow === row) {
      return '';
    }
    const cell = getCellAtColOffset(row, topicColIndex);
    if (!cell || cell.contains(trigger)) {
      return '';
    }
    return normalizeCellText(cell);
  }

  // Headerless VTOP lecture layout fallback:
  // [Sl.No., Lecture Date, Lecture Day (MON-SUN), Lecture Topic, Reference Material]
  const directTds = getDirectCellsByTag(row, 'TD');
  const clickedTd = trigger.closest('td');
  if (!(clickedTd instanceof HTMLTableCellElement) || directTds.length < 5) {
    return '';
  }
  const refCellIndex = directTds.indexOf(clickedTd);
  if (refCellIndex < 1 || refCellIndex !== directTds.length - 1) {
    return '';
  }

  const slNoText = normalizeCellText(directTds[0]);
  const dayText = normalizeCellText(directTds[2]);
  if (!NUMERIC_SLNO_RE.test(slNoText) && !WEEKDAY_RE.test(dayText)) {
    return '';
  }

  return normalizeCellText(directTds[refCellIndex - 1]);
}

function readQuotedJsString(
  source: string,
  startPos: number,
): { value: string; nextPos: number } | null {
  let pos = startPos;
  while (pos < source.length && /\s/.test(source.charAt(pos))) {
    pos += 1;
  }
  const quote = source.charAt(pos);
  if (quote !== "'" && quote !== '"') {
    return null;
  }
  pos += 1;
  let value = '';
  while (pos < source.length) {
    const ch = source.charAt(pos);
    if (ch === '\\' && pos + 1 < source.length) {
      value += source.charAt(pos + 1);
      pos += 2;
      continue;
    }
    if (ch === quote) {
      return { value, nextPos: pos + 1 };
    }
    value += ch;
    pos += 1;
  }
  return null;
}

function skipJsWhitespace(source: string, startPos: number): number {
  let pos = startPos;
  while (pos < source.length && /\s/.test(source.charAt(pos))) {
    pos += 1;
  }
  return pos;
}

function parseVtopDownloadCall(raw: string | null): VtopDownloadCall | null {
  if (!raw) {
    return null;
  }
  const entryMatch = /(?:^|[;\s:])(?:window\s*\.\s*)?vtopDownload\s*\(/i.exec(raw);
  if (!entryMatch) {
    return null;
  }

  let pos = entryMatch.index + entryMatch[0].length;
  const arg1 = readQuotedJsString(raw, pos);
  if (!arg1 || !arg1.value.trim()) {
    return null;
  }

  pos = skipJsWhitespace(raw, arg1.nextPos);
  if (raw.charAt(pos) === ')') {
    return { urlText: arg1.value.trim(), dataToSend: null };
  }
  if (raw.charAt(pos) !== ',') {
    return null;
  }

  pos = skipJsWhitespace(raw, pos + 1);
  const nextChar = raw.charAt(pos);
  if (nextChar === "'" || nextChar === '"') {
    const arg2 = readQuotedJsString(raw, pos);
    if (!arg2) {
      return null;
    }
    const endPos = skipJsWhitespace(raw, arg2.nextPos);
    if (raw.charAt(endPos) !== ')') {
      return null;
    }
    return { urlText: arg1.value.trim(), dataToSend: arg2.value };
  }

  const nullMatch = /^(?:null|undefined)\b/i.exec(raw.slice(pos));
  if (!nullMatch) {
    return null;
  }
  const endPos = skipJsWhitespace(raw, pos + nullMatch[0].length);
  if (raw.charAt(endPos) !== ')') {
    return null;
  }
  return { urlText: arg1.value.trim(), dataToSend: null };
}

function detectBulkDownloadMode(urlText: string): '1' | '2' | 'other' | null {
  const match = BULK_MATERIAL_DOWNLOAD_RE.exec(urlText);
  if (!match) {
    return null;
  }
  if (match[1] === '1') {
    return '1';
  }
  if (match[1] === '2') {
    return '2';
  }
  return 'other';
}

function readFirstNonEmptyInputValue(doc: Document, selector: string): string {
  for (const node of doc.querySelectorAll(selector)) {
    const val =
      node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
        ? node.value
        : node.getAttribute('value') ?? '';
    const trimmed = val.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return '';
}

function extractVtopAuthParams(doc: Document): VtopAuthParams | null {
  let csrfName = '';
  let csrfValue = readFirstNonEmptyInputValue(doc, 'input[name="_csrf"]');
  if (csrfValue) {
    csrfName = '_csrf';
  } else {
    const metaCsrf =
      doc.querySelector('meta[name="_csrf"]')?.getAttribute('content')?.trim() ?? '';
    if (metaCsrf) {
      csrfValue = metaCsrf;
      csrfName =
        doc.querySelector('meta[name="_csrf_parameter"]')?.getAttribute('content')?.trim() ||
        '_csrf';
    }
  }

  let authorizedId = readFirstNonEmptyInputValue(
    doc,
    'input[name="authorizedID"], #authorizedIDX',
  );

  // Fallback: inspect inline <script> definitions of `function vtopDownload(...)`.
  if (!csrfName || !csrfValue || !authorizedId) {
    for (const script of doc.querySelectorAll('script')) {
      const code = script.textContent ?? '';
      const fnMatch = /\bfunction\s+vtopDownload\b/.exec(code);
      if (!fnMatch) {
        continue;
      }
      const fnSlice = code.slice(fnMatch.index);
      if (!csrfName) {
        const nameMatch = /(?:var|let|const)\s+csrfName\s*=\s*(['"])([^'"]+)\1/.exec(
          fnSlice,
        );
        if (nameMatch?.[2]) {
          csrfName = nameMatch[2].trim();
        }
      }
      if (!csrfValue) {
        const valMatch = /(?:var|let|const)\s+csrfValue\s*=\s*(['"])([^'"]+)\1/.exec(
          fnSlice,
        );
        if (valMatch?.[2]) {
          csrfValue = valMatch[2].trim();
        }
      }
      if (!authorizedId) {
        const idMatch = /(?:var|let|const)\s+id\s*=\s*(['"])([^'"]+)\1/.exec(
          fnSlice,
        );
        if (idMatch?.[2]) {
          authorizedId = idMatch[2].trim();
        }
      }
      if (csrfName && csrfValue && authorizedId) {
        break;
      }
    }
  }

  if (!csrfName && csrfValue) {
    csrfName = '_csrf';
  }

  if (!csrfName || !csrfValue || !authorizedId) {
    return null;
  }

  return { csrfName, csrfValue, authorizedId };
}

function isCoursePageContext(doc: Document, trigger: Element): boolean {
  if (trigger.closest(EXCLUDED_SHELL_SELECTOR)) {
    return false;
  }

  if (doc.querySelector(COURSE_PAGE_SELECTOR)) {
    return true;
  }

  const headings = doc.querySelectorAll('.box-title, h1, h2, h3, h4');
  for (const heading of headings) {
    if (heading.closest(EXCLUDED_SHELL_SELECTOR)) {
      continue;
    }
    if (/\bcourse\s+page\b/i.test(normalizeCellText(heading))) {
      return true;
    }
  }

  const table = trigger.closest('table');
  if (table instanceof HTMLTableElement) {
    const { colIndex } = findHeaderRowForPattern(table, TOPIC_HEADER_RE);
    if (colIndex >= 0) {
      return true;
    }
  }

  if (
    parseVtopDownloadCall(trigger.getAttribute('href')) ||
    parseVtopDownloadCall(trigger.getAttribute('onclick'))
  ) {
    return Boolean(extractRowTopic(trigger));
  }

  return false;
}

function resolveDocBaseUrl(doc: Document): string {
  const viewHref = doc.defaultView?.location?.href ?? doc.location?.href;
  if (viewHref && /^https?:/i.test(viewHref)) {
    return viewHref;
  }
  const baseUri = doc.baseURI;
  if (baseUri && /^https?:/i.test(baseUri)) {
    return baseUri;
  }
  if (typeof window !== 'undefined' && /^https?:/i.test(window.location?.href ?? '')) {
    return window.location.href;
  }
  return 'https://vtop.vitap.ac.in/vtop/content';
}

function resolveSameOriginUrl(rawUrl: string, baseUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('#') || /^javascript:/i.test(trimmed)) {
    return null;
  }

  try {
    const base = new URL(baseUrl);
    const candidate = new URL(trimmed, base);
    if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') {
      return null;
    }
    if (candidate.origin !== base.origin) {
      return null;
    }
    return candidate.toString();
  } catch {
    return null;
  }
}

function buildVtopDownloadRequest(
  call: VtopDownloadCall,
  doc: Document,
  baseUrl: string,
): MaterialFetchRequest | null {
  const resolvedBase = resolveSameOriginUrl(call.urlText, baseUrl);
  if (!resolvedBase) {
    return null;
  }

  const auth = extractVtopAuthParams(doc);
  if (!auth) {
    return null;
  }

  const encodedId = encodeURIComponent(auth.authorizedId);
  const encodedCsrfName = encodeURIComponent(auth.csrfName);
  const encodedCsrfVal = encodeURIComponent(auth.csrfValue);
  const encodedTime = encodeURIComponent(new Date().toUTCString());

  const trimmedData = call.dataToSend?.trim() ?? '';
  const hasData =
    trimmedData.length > 0 &&
    trimmedData.toLowerCase() !== 'null' &&
    trimmedData.toLowerCase() !== 'undefined';

  const query = hasData
    ? `${trimmedData.replace(/^[?&]+|&+$/g, '')}&${encodedCsrfName}=${encodedCsrfVal}&authorizedID=${encodedId}&x=${encodedTime}`
    : `authorizedID=${encodedId}&${encodedCsrfName}=${encodedCsrfVal}&x=${encodedTime}`;

  const hashIdx = resolvedBase.indexOf('#');
  const urlWithoutHash = hashIdx >= 0 ? resolvedBase.slice(0, hashIdx) : resolvedBase;
  const hashPart = hashIdx >= 0 ? resolvedBase.slice(hashIdx) : '';
  const sep = urlWithoutHash.includes('?')
    ? /[?&]$/.test(urlWithoutHash)
      ? ''
      : '&'
    : '?';

  const bulkMode = detectBulkDownloadMode(call.urlText);

  return {
    url: `${urlWithoutHash}${sep}${query}${hashPart}`,
    init: { method: 'GET', credentials: 'include' },
    isVtopDownload: true,
    ...(bulkMode ? { bulkMode } : {}),
  };
}

function extractInlineDownloadPath(attrValue: string | null): string | null {
  if (!attrValue) {
    return null;
  }
  const quotedPath = /['"]((?:https?:\/\/[^'"]+|\/?vtop\/[^'"]+|academics\/[^'"]+))['"]/i.exec(
    attrValue,
  );
  return quotedPath?.[1] ?? null;
}

function findClickableTrigger(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) {
    return null;
  }
  return target.closest('a, button, input[type="submit"], input[type="button"]');
}

function resolveMaterialRequest(
  trigger: Element,
  doc: Document,
): MaterialFetchRequest | null {
  const baseUrl = resolveDocBaseUrl(doc);

  // VTOP javascript:vtopDownload(...) calls (via href or onclick)
  const vtopCall =
    parseVtopDownloadCall(trigger.getAttribute('href')) ??
    parseVtopDownloadCall(trigger.getAttribute('onclick'));
  if (vtopCall) {
    return buildVtopDownloadRequest(vtopCall, doc, baseUrl);
  }

  // Direct data-url attribute (used by some VTOP AJAX download triggers)
  const dataUrl =
    trigger.getAttribute('data-url') ?? trigger.getAttribute('data-href');
  if (dataUrl) {
    const resolved = resolveSameOriginUrl(dataUrl, baseUrl);
    if (resolved) {
      return { url: resolved, init: { method: 'GET', credentials: 'include' } };
    }
  }

  if (trigger.tagName === 'A') {
    const href = trigger.getAttribute('href') ?? '';
    const resolvedHref = resolveSameOriginUrl(href, baseUrl);
    if (resolvedHref) {
      return { url: resolvedHref, init: { method: 'GET', credentials: 'include' } };
    }

    const inlineUrl =
      extractInlineDownloadPath(href) ??
      extractInlineDownloadPath(trigger.getAttribute('onclick'));
    if (inlineUrl) {
      const resolvedInline = resolveSameOriginUrl(inlineUrl, baseUrl);
      if (resolvedInline) {
        return { url: resolvedInline, init: { method: 'GET', credentials: 'include' } };
      }
    }
    return null;
  }

  const form = trigger.closest('form');
  const isButtonElement =
    trigger.tagName === 'BUTTON' || trigger.tagName === 'INPUT';
  if (!isButtonElement) {
    return null;
  }

  const inlineBtnUrl = extractInlineDownloadPath(trigger.getAttribute('onclick'));
  if (inlineBtnUrl) {
    const resolvedInline = resolveSameOriginUrl(inlineBtnUrl, baseUrl);
    if (resolvedInline) {
      return { url: resolvedInline, init: { method: 'GET', credentials: 'include' } };
    }
  }

  if (!(form instanceof HTMLFormElement)) {
    return null;
  }

  const inputType = (trigger.getAttribute('type') ?? '').toLowerCase();
  const isSubmitControl =
    trigger.tagName === 'INPUT'
      ? inputType === 'submit'
      : inputType === '' || inputType === 'submit';
  const formActionAttr = trigger.getAttribute('formaction');
  if (!isSubmitControl && !formActionAttr) {
    return null;
  }

  const row = trigger.closest('tr');
  const rawAction = formActionAttr ?? form.getAttribute('action') ?? '';
  const formIsInsideRow = row ? row.contains(form) : false;
  const looksLikeMaterialAction =
    /download|material|file|syllab|lecture|attachment|viewpdf/i.test(rawAction);
  if (!formIsInsideRow && !formActionAttr && !looksLikeMaterialAction) {
    return null;
  }

  const resolvedAction = resolveSameOriginUrl(rawAction, baseUrl);
  if (!resolvedAction) {
    return null;
  }

  const rawMethod = (
    trigger.getAttribute('formmethod') ??
    form.getAttribute('method') ??
    'GET'
  )
    .trim()
    .toUpperCase();
  const method = rawMethod === 'POST' ? 'POST' : 'GET';

  const params = new URLSearchParams();
  const formData = new FormData(form);
  for (const [key, value] of formData.entries()) {
    if (typeof value === 'string') {
      params.append(key, value);
    }
  }

  const controlName = trigger.getAttribute('name');
  if (controlName) {
    const controlValue =
      (trigger as HTMLButtonElement | HTMLInputElement).value ?? '';
    params.append(controlName, controlValue);
  }

  if (method === 'POST') {
    return {
      url: resolvedAction,
      init: {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: params.toString(),
      },
    };
  }

  const getUrl = new URL(resolvedAction);
  for (const [key, value] of params.entries()) {
    getUrl.searchParams.append(key, value);
  }
  return {
    url: getUrl.toString(),
    init: { method: 'GET', credentials: 'include' },
  };
}

function getTriggerLabel(trigger: Element): string {
  if (trigger instanceof HTMLInputElement) {
    return sanitizeTopicFilename(trigger.value, 60);
  }
  const raw =
    normalizeCellText(trigger) ||
    trigger.getAttribute('title')?.trim() ||
    trigger.getAttribute('aria-label')?.trim() ||
    '';
  return sanitizeTopicFilename(raw, 60);
}

function combineTopicAndDisambiguator(
  sanitizedTopic: string,
  disambiguator: string,
): string {
  const maxTopicLen = Math.max(20, DEFAULT_MAX_FILENAME_LENGTH - disambiguator.length - 3);
  const boundedTopic =
    sanitizedTopic.length > maxTopicLen
      ? sanitizeTopicFilename(sanitizedTopic, maxTopicLen)
      : sanitizedTopic;

  return boundedTopic ? `${boundedTopic} - ${disambiguator}` : disambiguator;
}

function buildDownloadFilenameStem(
  trigger: Element,
  doc: Document,
  sanitizedTopic: string,
): string {
  const cell = trigger.closest('td, th');
  if (!cell) {
    return sanitizedTopic;
  }

  const downloadableControls = Array.from(
    cell.querySelectorAll('a, button, input[type="submit"], input[type="button"]'),
  ).filter((candidate) => resolveMaterialRequest(candidate, doc) !== null);

  if (downloadableControls.length <= 1) {
    return sanitizedTopic;
  }

  const idx = downloadableControls.indexOf(trigger);
  const labels = downloadableControls.map(getTriggerLabel);
  const ownLabel = idx >= 0 ? labels[idx] ?? '' : getTriggerLabel(trigger);
  const hasDuplicateLabel =
    ownLabel.length > 0 && labels.filter((label) => label === ownLabel).length > 1;

  const disambiguator =
    ownLabel && !hasDuplicateLabel
      ? ownLabel
      : ownLabel
        ? `${ownLabel} ${Math.max(1, idx + 1)}`
        : `Material ${Math.max(1, idx + 1)}`;

  return combineTopicAndDisambiguator(sanitizedTopic, disambiguator);
}

function normalizeDateToIso(raw: string): string | null {
  const text = raw.trim();
  if (!text) {
    return null;
  }

  // ISO: YYYY-MM-DD or YYYY/MM/DD (unanchored for multi-span cells)
  const isoMatch = /(?<!\d)((?:19|20)\d{2})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/.exec(text);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${isoMatch[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  // Numeric DD-MM-YYYY or DD/MM/YYYY (matches before "[DD-MMM-YYYY]" too)
  const dmyMatch = /(?<!\d)(\d{1,2})[-/](\d{1,2})[-/]((?:19|20)\d{2})(?!\d)/.exec(text);
  if (dmyMatch?.[1] && dmyMatch[2] && dmyMatch[3]) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${dmyMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    return null;
  }

  // Textual DD-MMM-YYYY (e.g. 02-Dec-2026 or [02-Dec-2026])
  const monMatch = /(?<!\d)(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s]((?:19|20)\d{2})(?!\d)/.exec(text);
  if (monMatch?.[1] && monMatch[2] && monMatch[3]) {
    const day = Number(monMatch[1]);
    const monthStr = MONTH_NAME_TO_NUM[monMatch[2].toLowerCase()];
    if (monthStr && day >= 1 && day <= 31) {
      return `${monMatch[3]}-${monthStr}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

function countDownloadableTriggers(container: Element | null, doc: Document): number {
  if (!container) {
    return 0;
  }
  const controls = container.querySelectorAll(
    'a, button, input[type="submit"], input[type="button"]',
  );
  let count = 0;
  for (const el of controls) {
    if (
      parseVtopDownloadCall(el.getAttribute('href')) ||
      parseVtopDownloadCall(el.getAttribute('onclick')) ||
      resolveMaterialRequest(el, doc) !== null
    ) {
      count += 1;
    }
  }
  return count;
}

function buildLectureDateLookup(doc: Document): Map<string, LectureRowEntry[]> {
  const byDate = new Map<string, LectureRowEntry[]>();
  const addEntry = (isoDate: string, entry: LectureRowEntry) => {
    const existing = byDate.get(isoDate);
    if (existing) {
      existing.push(entry);
    } else {
      byDate.set(isoDate, [entry]);
    }
  };

  for (const table of doc.querySelectorAll('table')) {
    if (table.closest(EXCLUDED_SHELL_SELECTOR)) {
      continue;
    }

    const { headerRow, colIndex: topicColIndex } = findHeaderRowForPattern(
      table,
      TOPIC_HEADER_RE,
    );
    const dateColIndex = headerRow ? findColumnIndex(headerRow, /\bdate\b/i) : -1;
    const slNoColIndex = headerRow ? findColumnIndex(headerRow, /sl\.?\s*no/i) : -1;
    const refColIndex = headerRow
      ? findColumnIndex(headerRow, /material|reference|lecture|document|notes/i)
      : -1;

    for (const row of table.querySelectorAll('tr')) {
      if (row.closest('table') !== table || row === headerRow) {
        continue;
      }

      if (topicColIndex >= 0) {
        const topicText = normalizeCellText(getCellAtColOffset(row, topicColIndex));
        const sanitizedTopic = sanitizeTopicFilename(topicText);
        if (!sanitizedTopic) {
          continue;
        }

        let isoDate =
          dateColIndex >= 0
            ? normalizeDateToIso(normalizeCellText(getCellAtColOffset(row, dateColIndex)))
            : null;
        if (!isoDate) {
          for (const cell of getRowCells(row)) {
            isoDate = normalizeDateToIso(normalizeCellText(cell));
            if (isoDate) {
              break;
            }
          }
        }
        if (!isoDate) {
          continue;
        }

        const slNo =
          slNoColIndex >= 0
            ? normalizeCellText(getCellAtColOffset(row, slNoColIndex))
            : normalizeCellText(getRowCells(row)[0]);
        const refCell =
          refColIndex >= 0
            ? getCellAtColOffset(row, refColIndex)
            : getRowCells(row)[getRowCells(row).length - 1] ?? null;

        addEntry(isoDate, {
          topic: sanitizedTopic,
          slNo,
          materialCount: countDownloadableTriggers(refCell, doc),
        });
        continue;
      }

      // Headerless 5+ column lecture row fallback: [Sl.No, Date, Day, Topic, Material]
      const directTds = getDirectCellsByTag(row, 'TD');
      if (directTds.length < 5) {
        continue;
      }
      const slNo = normalizeCellText(directTds[0]);
      const dayText = normalizeCellText(directTds[2]);
      if (!NUMERIC_SLNO_RE.test(slNo) && !WEEKDAY_RE.test(dayText)) {
        continue;
      }
      let isoDate = normalizeDateToIso(normalizeCellText(directTds[1]));
      if (!isoDate) {
        for (let colIdx = 0; colIdx < directTds.length - 2; colIdx += 1) {
          isoDate = normalizeDateToIso(normalizeCellText(directTds[colIdx]));
          if (isoDate) {
            break;
          }
        }
      }
      if (!isoDate) {
        continue;
      }
      const topic = sanitizeTopicFilename(normalizeCellText(directTds[directTds.length - 2]));
      if (!topic) {
        continue;
      }
      const refCell = directTds[directTds.length - 1] ?? null;
      addEntry(isoDate, {
        topic,
        slNo,
        materialCount: countDownloadableTriggers(refCell, doc),
      });
    }
  }

  return byDate;
}

function extractCourseHeaderMeta(doc: Document): CourseHeaderMeta {
  let courseCode = '';
  let courseTitle = '';

  for (const table of doc.querySelectorAll('table')) {
    if (table.closest(EXCLUDED_SHELL_SELECTOR)) {
      continue;
    }

    const codeHeader = findHeaderRowForPattern(table, /\bcourse\s*code\b/i);
    const titleHeader = findHeaderRowForPattern(table, /\bcourse\s*(?:title|name)\b/i);

    if (codeHeader.headerRow && codeHeader.colIndex >= 0) {
      const rows = Array.from(table.querySelectorAll('tr')).filter(
        (r) => r.closest('table') === table,
      );
      const headerIdx = rows.indexOf(codeHeader.headerRow);
      const dataRow = headerIdx >= 0 ? rows[headerIdx + 1] : undefined;
      if (dataRow) {
        if (!courseCode) {
          courseCode = sanitizeTopicFilename(
            normalizeCellText(getCellAtColOffset(dataRow, codeHeader.colIndex)),
            30,
          );
        }
        if (!courseTitle && titleHeader.headerRow === codeHeader.headerRow && titleHeader.colIndex >= 0) {
          courseTitle = sanitizeTopicFilename(
            normalizeCellText(getCellAtColOffset(dataRow, titleHeader.colIndex)),
            80,
          );
        }
      }
    }

    if (!courseCode || !courseTitle) {
      // Key-value pair layout fallback: <td>Course Code</td><td>CSE2007</td>...
      for (const row of table.querySelectorAll('tr')) {
        if (row.closest('table') !== table) {
          continue;
        }
        const cells = getRowCells(row);
        for (let i = 0; i < cells.length - 1; i += 1) {
          const label = normalizeCellText(cells[i]);
          if (!courseCode && /^course\s*code\s*:?$/i.test(label)) {
            courseCode = sanitizeTopicFilename(normalizeCellText(cells[i + 1]), 30);
          }
          if (!courseTitle && /^course\s*(?:title|name)\s*:?$/i.test(label)) {
            courseTitle = sanitizeTopicFilename(normalizeCellText(cells[i + 1]), 80);
          }
        }
      }
    }

    if (courseCode && courseTitle) {
      break;
    }
  }

  return { courseCode, courseTitle };
}

function resolveOuterBulkZipFilename(
  doc: Document,
  bulkMode: '1' | '2' | 'other',
  contentDisposition: string | null,
): string {
  const { courseCode, courseTitle } = extractCourseHeaderMeta(doc);
  const modeLabel =
    bulkMode === '1'
      ? 'All Materials'
      : bulkMode === '2'
        ? 'General Materials'
        : 'Materials';

  if (courseCode && courseTitle) {
    return `${courseCode} - ${courseTitle} - ${modeLabel}.zip`;
  }
  if (courseCode || courseTitle) {
    return `${courseCode || courseTitle} - ${modeLabel}.zip`;
  }

  if (contentDisposition) {
    const cdName = parseContentDispositionFilename(contentDisposition);
    const base = sanitizeTopicFilename(cdName.replace(/\.zip$/i, ''));
    if (base) {
      return `${base}.zip`;
    }
  }

  return `Course - ${modeLabel}.zip`;
}

function parseInnerEntryDateAndLabel(baseName: string): {
  isoDate: string | null;
  slNo: string;
  materialLabel: string;
  extPart: string;
} {
  const lastDot = baseName.lastIndexOf('.');
  const stem = lastDot > 0 ? baseName.slice(0, lastDot) : baseName;
  const extPart = lastDot > 0 ? baseName.slice(lastDot) : '';

  let isoDate: string | null = null;
  let matchStart = -1;
  let matchEnd = -1;

  // Use digit boundaries rather than \b so underscore-separated names like "..._2026-12-02_..." match cleanly.
  const ymdMatch = /(?<!\d)((?:19|20)\d{2})-(\d{2})-(\d{2})(?!\d)/.exec(stem);
  if (ymdMatch?.[1] && ymdMatch[2] && ymdMatch[3]) {
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      isoDate = `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
      matchStart = ymdMatch.index;
      matchEnd = ymdMatch.index + ymdMatch[0].length;
    }
  }

  if (!isoDate) {
    const dmyMatch = /(?<!\d)(\d{2})-(\d{2})-((?:19|20)\d{2})(?!\d)/.exec(stem);
    if (dmyMatch?.[1] && dmyMatch[2] && dmyMatch[3]) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        isoDate = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
        matchStart = dmyMatch.index;
        matchEnd = dmyMatch.index + dmyMatch[0].length;
      }
    }
  }

  if (!isoDate) {
    return { isoDate: null, slNo: '', materialLabel: '', extPart };
  }

  const afterDate = stem.slice(matchEnd);
  const slMatch = /^[_-](\d+)(?=[_-]|$)/.exec(afterDate);
  const slNo = slMatch?.[1] ?? '';

  const namedMaterialMatch =
    /(Reference[-_\s]*Material[-_\s]*(?:[IVXLCDM]+|\d+)?|Study[-_\s]*Material[-_\s]*(?:[IVXLCDM]+|\d+)?|Lecture[-_\s]*Notes[-_\s]*\d*|Material[-_\s]*(?:[IVXLCDM]+|\d+))/i.exec(
      stem,
    );
  let materialLabel = '';
  if (namedMaterialMatch?.[1]) {
    materialLabel = sanitizeTopicFilename(
      namedMaterialMatch[1].replace(/[-_]+/g, ' '),
      60,
    );
  } else {
    const suffixRemainder = afterDate.slice(slMatch ? slMatch[0].length : 0);
    const labelSource = suffixRemainder.trim() ? suffixRemainder : stem.slice(0, matchStart);
    materialLabel = sanitizeTopicFilename(labelSource.replace(/[-_]+/g, ' '), 60);
  }

  return { isoDate, slNo, materialLabel, extPart };
}

function createBulkEntryRenamer(
  entryPaths: string[],
  dateMap: Map<string, LectureRowEntry[]>,
): (entryPath: string) => string {
  const entriesByDate = new Map<string, number>();

  for (const path of entryPaths) {
    if (!path || path.endsWith('/') || path.endsWith('\\')) {
      continue;
    }
    const lastSep = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
    const baseName = lastSep >= 0 ? path.slice(lastSep + 1) : path;
    const { isoDate } = parseInnerEntryDateAndLabel(baseName);
    if (isoDate) {
      entriesByDate.set(isoDate, (entriesByDate.get(isoDate) ?? 0) + 1);
    }
  }

  const dateMatchCursor = new Map<string, number>();

  return (entryPath: string): string => {
    if (!entryPath || entryPath.endsWith('/') || entryPath.endsWith('\\')) {
      return entryPath;
    }

    const lastSlash = Math.max(entryPath.lastIndexOf('/'), entryPath.lastIndexOf('\\'));
    const dirPrefix = lastSlash >= 0 ? entryPath.slice(0, lastSlash + 1) : '';
    const baseName = lastSlash >= 0 ? entryPath.slice(lastSlash + 1) : entryPath;
    const { isoDate, slNo, materialLabel, extPart } =
      parseInnerEntryDateAndLabel(baseName);

    if (!isoDate) {
      return entryPath;
    }

    const matchedRows = dateMap.get(isoDate);
    if (!matchedRows || matchedRows.length === 0) {
      return entryPath;
    }

    const cursor = dateMatchCursor.get(isoDate) ?? 0;
    dateMatchCursor.set(isoDate, cursor + 1);

    const row =
      (slNo ? matchedRows.find((r) => r.slNo === slNo) : undefined) ??
      matchedRows[Math.min(cursor, matchedRows.length - 1)] ??
      matchedRows[0];

    if (!row || !row.topic) {
      return entryPath;
    }

    const multipleEntriesForDate = (entriesByDate.get(isoDate) ?? 0) > 1;
    const multipleRowsForDate = matchedRows.length > 1;
    const stem =
      (multipleEntriesForDate || multipleRowsForDate) && materialLabel
        ? combineTopicAndDisambiguator(row.topic, materialLabel)
        : row.topic;

    return `${dirPrefix}${stem}${extPart}`;
  };
}

function isZipResponse(response: Response, bytes: Uint8Array): boolean {
  const hasPkMagic =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06);
  if (hasPkMagic) {
    return true;
  }

  const contentType = (response.headers.get('Content-Type') ?? '').toLowerCase();
  if (contentType.includes('zip')) {
    return true;
  }

  const cdFilename = parseContentDispositionFilename(
    response.headers.get('Content-Disposition') ?? '',
  );
  return cdFilename.toLowerCase().endsWith('.zip');
}

function beginTriggerBusyState(trigger: Element, doc: Document): () => void {
  const savedNodes = Array.from(trigger.childNodes);
  const prevAriaBusy = trigger.getAttribute('aria-busy');
  const isInput = trigger instanceof HTMLInputElement;
  const prevInputValue = isInput ? trigger.value : null;
  const prevDisabled =
    trigger instanceof HTMLButtonElement || trigger instanceof HTMLInputElement
      ? trigger.disabled
      : null;

  trigger.setAttribute('aria-busy', 'true');
  if (isInput) {
    trigger.value = 'Downloading & renaming...';
    trigger.disabled = true;
  } else {
    if (trigger instanceof HTMLButtonElement) {
      trigger.disabled = true;
    }
    trigger.replaceChildren(doc.createTextNode('Downloading & renaming...'));
  }

  return () => {
    if (prevAriaBusy === null) {
      trigger.removeAttribute('aria-busy');
    } else {
      trigger.setAttribute('aria-busy', prevAriaBusy);
    }

    if (isInput) {
      if (prevInputValue !== null) {
        trigger.value = prevInputValue;
      }
      if (prevDisabled !== null) {
        trigger.disabled = prevDisabled;
      }
    } else {
      if (trigger instanceof HTMLButtonElement && prevDisabled !== null) {
        trigger.disabled = prevDisabled;
      }
      trigger.replaceChildren(...savedNodes);
    }
  };
}

function triggerBlobDownload(doc: Document, blob: Blob, filename: string): void {
  const urlApi = doc.defaultView?.URL ?? URL;
  const objectUrl = urlApi.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  anchor.setAttribute('data-vh-course-material-tmp', 'true');

  const container = doc.body ?? doc.documentElement;
  container.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    const timer = doc.defaultView?.setTimeout ?? setTimeout;
    timer(() => {
      try {
        urlApi.revokeObjectURL(objectUrl);
      } catch {
        // Ignore if document context was torn down.
      }
    }, 1500);
  }
}

function replayNativeTrigger(trigger: Element): void {
  bypassedTriggers.add(trigger);
  try {
    if (trigger instanceof HTMLElement) {
      trigger.click();
    }
  } finally {
    bypassedTriggers.delete(trigger);
  }
}

function fallbackDownload(
  trigger: Element,
  req: MaterialFetchRequest,
  doc: Document,
  options: HandleCourseMaterialOptions,
): void {
  const hrefAttr = trigger.getAttribute('href') ?? '';
  if (req.isVtopDownload || /^\s*javascript:/i.test(hrefAttr)) {
    if (options.openImpl) {
      options.openImpl(req.url, '_blank', 'noopener');
      return;
    }
    const targetWindow =
      doc.defaultView ?? (typeof window !== 'undefined' ? window : null);
    targetWindow?.open(req.url, '_blank', 'noopener');
    return;
  }
  replayNativeTrigger(trigger);
}

function isLikelyHtmlErrorResponse(response: Response): boolean {
  const contentType = (response.headers.get('Content-Type') ?? '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    return false;
  }
  const contentDisposition = (response.headers.get('Content-Disposition') ?? '').toLowerCase();
  return !contentDisposition.includes('filename');
}

async function handleBulkZipDownload(
  event: Event,
  trigger: Element,
  req: MaterialFetchRequest,
  doc: Document,
  fetchImpl: typeof fetch,
  options: HandleCourseMaterialOptions,
): Promise<boolean> {
  const bulkMode = req.bulkMode ?? 'other';
  event.preventDefault();
  event.stopPropagation();
  inFlightTriggers.add(trigger);
  const restoreButton = beginTriggerBusyState(trigger, doc);

  try {
    const response = await fetchImpl(req.url, req.init);
    if (!response.ok || isLikelyHtmlErrorResponse(response)) {
      fallbackDownload(trigger, req, doc, options);
      return false;
    }

    const zipBytes = new Uint8Array(await response.arrayBuffer());
    if (zipBytes.byteLength === 0 || !isZipResponse(response, zipBytes)) {
      fallbackDownload(trigger, req, doc, options);
      return false;
    }

    const dateMap = buildLectureDateLookup(doc);
    const entryPaths = listZipEntryPaths(zipBytes);
    const renamedBytes =
      entryPaths.length > 0 && dateMap.size > 0
        ? renameZipEntries(zipBytes, createBulkEntryRenamer(entryPaths, dateMap))
        : zipBytes;

    const copyForBlob = new Uint8Array(renamedBytes);
    const zipBlob = new Blob([copyForBlob], { type: 'application/zip' });
    const zipFilename = resolveOuterBulkZipFilename(
      doc,
      bulkMode,
      response.headers.get('Content-Disposition'),
    );
    triggerBlobDownload(doc, zipBlob, zipFilename);
    return true;
  } catch {
    fallbackDownload(trigger, req, doc, options);
    return false;
  } finally {
    restoreButton();
    inFlightTriggers.delete(trigger);
  }
}

/**
 * Handle a Course Page click event, downloading single or bulk ZIP materials renamed
 * after lecture topics, or returning false / falling back cleanly on failure.
 */
export async function handleCourseMaterialClick(
  event: Event,
  doc: Document,
  options: HandleCourseMaterialOptions = {},
): Promise<boolean> {
  if (options.enabled === false) {
    return false;
  }

  const trigger = findClickableTrigger(event.target);
  if (!trigger) {
    return false;
  }

  if (bypassedTriggers.has(trigger)) {
    bypassedTriggers.delete(trigger);
    return false;
  }

  if (inFlightTriggers.has(trigger)) {
    event.preventDefault();
    event.stopPropagation();
    return false;
  }

  if (trigger.closest(EXCLUDED_SHELL_SELECTOR)) {
    return false;
  }

  const req = resolveMaterialRequest(trigger, doc);
  const fetchImpl =
    options.fetchImpl ??
    (doc.defaultView?.fetch ? doc.defaultView.fetch.bind(doc.defaultView) : globalThis.fetch);

  if (req?.bulkMode) {
    if (typeof fetchImpl !== 'function') {
      return false;
    }
    return handleBulkZipDownload(event, trigger, req, doc, fetchImpl, options);
  }

  if (!isCoursePageContext(doc, trigger)) {
    return false;
  }

  const sanitizedTopic = sanitizeTopicFilename(extractRowTopic(trigger));
  if (!sanitizedTopic) {
    return false;
  }

  if (!req || typeof fetchImpl !== 'function') {
    return false;
  }

  event.preventDefault();
  event.stopPropagation();
  inFlightTriggers.add(trigger);

  try {
    const response = await fetchImpl(req.url, req.init);
    if (!response.ok || isLikelyHtmlErrorResponse(response)) {
      fallbackDownload(trigger, req, doc, options);
      return false;
    }

    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      fallbackDownload(trigger, req, doc, options);
      return false;
    }

    const contentDisposition = response.headers.get('Content-Disposition');
    const responseContentType = response.headers.get('Content-Type');
    const ext = inferFileExtension({
      contentDisposition,
      url: response.url || req.url,
      mimeType: blob.type || responseContentType,
    });
    const stem = buildDownloadFilenameStem(trigger, doc, sanitizedTopic);
    const filename = ext ? `${stem}.${ext}` : stem;
    triggerBlobDownload(doc, blob, filename);
    return true;
  } catch {
    fallbackDownload(trigger, req, doc, options);
    return false;
  } finally {
    inFlightTriggers.delete(trigger);
  }
}

/**
 * Attach a capture-phase listener on document that renames Course Page downloads after Topic.
 */
export function startCourseMaterialDownloader(
  doc: Document | undefined,
  getSettingsFn: () => ExtensionSettings,
  options: Omit<HandleCourseMaterialOptions, 'enabled'> = {},
): () => void {
  if (!doc) {
    return () => {};
  }

  const onClick = (event: Event) => {
    const enabled = getSettingsFn().renameCourseMaterialsByTopic;
    void handleCourseMaterialClick(event, doc, {
      ...options,
      enabled,
    });
  };

  doc.addEventListener('click', onClick, true);
  return () => {
    doc.removeEventListener('click', onClick, true);
  };
}
