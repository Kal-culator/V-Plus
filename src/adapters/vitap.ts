export type VtopPageKind =
  | 'unknown'
  | 'login'
  | 'dashboard'
  | 'timetable'
  | 'attendance'
  | 'marks'
  | 'grade-history'
  | 'outing-weekend'
  | 'outing-general'
  | 'course-page';

export type VtopNavTarget =
  | 'timetable'
  | 'course-page'
  | 'marks'
  | 'grades'
  | 'attendance'
  | 'outing-weekend'
  | 'outing-general';

export type AdapterActionResult =
  | { ok: true }
  | { ok: false; reason: 'selector-not-configured' | 'element-not-found' };

export interface PrivacySelectorGroups {
  marks: readonly string[];
  grades: readonly string[];
  cgpa: readonly string[];
  identity: readonly string[];
}

export interface VitapSelectorMap {
  loggedInMarkerSelector: string | null;
  loginFormMarkerSelector: string | null;
  contentRootSelector: string | null;
  logoutTriggerSelector: string | null;
  logoutFormSelector: string | null;
  navTriggers: Record<VtopNavTarget, string | null>;
  pageMarkers: Record<
    Exclude<VtopPageKind, 'unknown' | 'login' | 'dashboard'>,
    string | null
  >;
  privacySensitiveSelectors: PrivacySelectorGroups;
}

/**
 * Verified VIT-AP VTOP selectors from tests/fixtures/shell-logged-in.html and marks.html.
 * Unverified page markers and grade/cgpa selectors remain explicit TODO stubs until fixtures arrive.
 */
export const VITAP_SELECTORS: VitapSelectorMap = {
  loggedInMarkerSelector:
    '#authorizedIDX, #logoutForm1, form[action*="/vtop/logout" i], #authorizedID, #navbarDropdown, #expandedSideBar, #sidePanel, #vtopHeader',
  loginFormMarkerSelector:
    'form[action*="/vtop/login" i], #vtopLoginForm, #stdForm, form[action*="/vtop/prelogin/setup" i], .g-recaptcha, .grecaptcha-badge, iframe[src*="recaptcha" i], iframe[title*="recaptcha" i]',
  contentRootSelector: '#core-container',
  logoutTriggerSelector:
    '#logoutForm1 button[type="submit"], form[action="/vtop/logout"] button[type="submit"]',
  logoutFormSelector: '#logoutForm1, form[action="/vtop/logout"]',
  navTriggers: {
    timetable:
      '#expandedSideBar a.systemMainMenu[data-url="academics/common/StudentTimeTable"], #sidePanel a[data-url="academics/common/StudentTimeTable"]',
    marks:
      '#expandedSideBar a.systemMainMenu[data-url="examinations/StudentMarkView"], #sidePanel a[data-url="examinations/StudentMarkView"]',
    grades:
      '#expandedSideBar a.systemMainMenu[data-url="examinations/examGradeView/StudentGradeView"], #sidePanel a[data-url="examinations/examGradeView/StudentGradeView"]',
    attendance:
      '#expandedSideBar a.systemMainMenu[data-url="academics/common/StudentAttendance"], #sidePanel a[data-url="academics/common/StudentAttendance"]',
    'outing-weekend':
      '#expandedSideBar a.systemMainMenu[data-url="hostel/StudentWeekendOuting"], #sidePanel a[data-url="hostel/StudentWeekendOuting"]',
    'outing-general':
      '#expandedSideBar a.systemMainMenu[data-url="hostel/StudentLeaveSelection"], #sidePanel a[data-url="hostel/StudentLeaveSelection"]',
    'course-page':
      '#expandedSideBar a.systemMainMenu[data-url="academics/common/StudentCoursePage"], #sidePanel a[data-url="academics/common/StudentCoursePage"], #expandedSideBar a[data-url*="StudentCoursePage" i], #sidePanel a[data-url*="StudentCoursePage" i], a[data-url="academics/common/StudentCoursePage"]',
  },
  pageMarkers: {
    timetable: '#studentTimeTable',
    attendance: '#viewStudentAttendance',
    marks: '#studentMarkView',
    'grade-history': '#studentGradeView, #studentGradeHistory',
    'outing-weekend':
      '[data-vh-weekend-table="true"], form[action*="WeekendOuting" i], #weekendOutingForm',
    'outing-general': '.ls-wrap, #tab-out, #panel-out',
    'course-page':
      '#studentCoursePage, #studentCoursePageForm, #CoursePageForm, #CoursePageLectureDetail, form[name*="CoursePage" i], form[action*="StudentCoursePage" i], form[action*="CoursePage" i]',
  },
  privacySensitiveSelectors: {
    marks: [
      '#studentMarkView .tableContent-level1 td:nth-child(6)',
      '#studentMarkView .tableContent-level1 td:nth-child(7)',
    ],
    grades: [
      '#studentGradeView .col-md-12:nth-of-type(2) tr.tableContent:not([id^="detailsView_"]) > td:nth-child(6)',
      '#studentGradeView .tableContent-level1 > td:nth-child(5)',
      '#studentGradeHistory .col-md-12:nth-of-type(2) tr.tableContent:not([id^="detailsView_"]) > td:nth-child(6)',
      '#studentGradeHistory .tableContent-level1 > td:nth-child(5)',
    ],
    cgpa: [
      '#studentGradeView .box table.table tbody tr td',
      '#studentGradeHistory .box table.table tbody tr td',
    ],
    identity: [
      '#navbarDropdown .navbar-text',
      '.navbar-nav .navbar-text',
      'img[src*="/vtop/users/image/"]',
      '#studentGradeView .col-md-12:nth-of-type(1) tr.tableContent > td:nth-child(1)',
      '#studentGradeView .col-md-12:nth-of-type(1) tr.tableContent > td:nth-child(2)',
      '#studentGradeHistory .col-md-12:nth-of-type(1) tr.tableContent > td:nth-child(1)',
      '#studentGradeHistory .col-md-12:nth-of-type(1) tr.tableContent > td:nth-child(2)',
    ],
  },
};

export interface VitapAdapter {
  readonly selectors: VitapSelectorMap;
  isLoggedIn(doc: Document): boolean;
  getContentRoot(doc: Document): HTMLElement | null;
  detectPage(doc: Document): VtopPageKind;
  triggerNav(doc: Document, target: VtopNavTarget): AdapterActionResult;
  triggerLogout(doc: Document): AdapterActionResult;
  getSensitiveElements(
    doc: Document,
    options: { includeIdentity: boolean },
  ): HTMLElement[];
}

function safeQuery(root: ParentNode, selector: string | null): HTMLElement | null {
  if (!selector) {
    return null;
  }
  for (const part of selector.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const match = root.querySelector(trimmed);
      if (match instanceof HTMLElement) {
        return match;
      }
    } catch {
      // Try next fallback selector.
    }
  }
  return null;
}

function safeQueryAll(root: ParentNode, selectors: readonly string[]): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  for (const selector of selectors) {
    if (!selector) {
      continue;
    }
    try {
      const matches = root.querySelectorAll(selector);
      for (const el of matches) {
        if (el instanceof HTMLElement) {
          seen.add(el);
        }
      }
    } catch {
      // Ignore invalid selector gracefully.
    }
  }
  return [...seen];
}

const STRONG_LOGGED_IN_PROOF_SELECTOR =
  '#authorizedIDX, #logoutForm1, form[action*="/vtop/logout" i], #authorizedID, #navbarDropdown, #expandedSideBar, #sidePanel';
const LOGIN_OR_PRELOGIN_PATH_RE =
  /^\/vtop\/(?:login|open\/page|prelogin\/setup)\/?$/i;
const CREDITS_OR_CURRICULUM_TEXT_RE =
  /\b(?:my\s+)?credits?\s+distribution\b|\b(?:my\s+)?curriculum\b|\bprogramme\s+curriculum\b/i;
const GRADE_PAGE_TEXT_RE =
  /\b(?:student\s+)?grade\s*(?:history|view)\b|\bcgpa\s+details\b|\bexam\s+grade\b/i;

/**
 * Return true when the active VTOP view is Credits Distribution or My Curriculum
 * (even when VTOP reuses #studentGradeView), so the CGPA calculator stays strictly
 * restricted to Grades and Grade History.
 */
export function isCreditsOrCurriculumPage(doc: Document): boolean {
  const scope: ParentNode =
    safeQuery(doc, VITAP_SELECTORS.contentRootSelector) ?? doc;

  if (
    safeQuery(
      scope,
      '#studentCreditDistribution, #studentCreditsDistribution, #studentCurriculum, #curriculumView, form[action*="CreditDistribution" i], form[action*="Curriculum" i], [data-url*="CreditDistribution" i], [data-url*="Curriculum" i]',
    ) !== null
  ) {
    return true;
  }

  let hasExcludedHeading = false;
  let hasGradeHeading = false;
  for (const el of scope.querySelectorAll(
    'h1, h2, h3, h4, .box-title, .box-header, .card-title, .card-header, legend',
  )) {
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) {
      continue;
    }
    if (CREDITS_OR_CURRICULUM_TEXT_RE.test(text)) {
      hasExcludedHeading = true;
    }
    if (GRADE_PAGE_TEXT_RE.test(text)) {
      hasGradeHeading = true;
    }
  }

  if (hasExcludedHeading && !hasGradeHeading) {
    return true;
  }

  const gradeView = safeQuery(scope, '#studentGradeView, #studentGradeHistory');
  if (gradeView && !hasGradeHeading) {
    const action = (gradeView.getAttribute('action') ?? '').trim();
    if (/credit.?distribution|curriculum/i.test(action)) {
      return true;
    }
    const headers = [...gradeView.querySelectorAll('th, tr.tableHeader td, thead td')]
      .map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim())
      .join(' | ');
    const looksLikeCurriculumOrCreditsTable =
      /\b(?:course\s+category|credit\s+distribution|distribution\s+type|credits?\s+required|programme\s+core|program\s+core|programme\s+elective)\b/i.test(
        headers,
      ) &&
      !/\bcgpa\b|\beffective\s+grades\b|\bgrade\s+point\b/i.test(headers);
    if (looksLikeCurriculumOrCreditsTable && !gradeView.querySelector('#semesterSubId')) {
      return true;
    }
  }

  const path = doc.location?.pathname ?? doc.defaultView?.location?.pathname ?? '';
  if (/credit.?distribution|curriculum/i.test(path) && !hasGradeHeading) {
    return true;
  }

  return false;
}

/** Build a VTOP DOM adapter bound to an explicit selector map (defaults to verified VITAP_SELECTORS). */
export function createVitapAdapter(
  selectors: VitapSelectorMap = VITAP_SELECTORS,
): VitapAdapter {
  const isLoggedIn = (doc: Document): boolean => {
    if (safeQuery(doc, selectors.loginFormMarkerSelector)) {
      return false;
    }
    const marker = safeQuery(doc, selectors.loggedInMarkerSelector);
    if (!marker) {
      return false;
    }
    if (selectors === VITAP_SELECTORS && marker.id === 'vtopHeader') {
      const hasStrongProof = safeQuery(doc, STRONG_LOGGED_IN_PROOF_SELECTOR) !== null;
      if (!hasStrongProof) {
        const pathname = doc.location?.pathname ?? doc.defaultView?.location?.pathname ?? '';
        if (
          LOGIN_OR_PRELOGIN_PATH_RE.test(pathname) ||
          doc.querySelector('input[type="password"]') !== null
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const getContentRoot = (doc: Document): HTMLElement | null =>
    safeQuery(doc, selectors.contentRootSelector);

  const detectPage = (doc: Document): VtopPageKind => {
    if (safeQuery(doc, selectors.loginFormMarkerSelector)) {
      return 'login';
    }
    const scope: ParentNode = getContentRoot(doc) ?? doc;
    const excludeCgpaPages =
      selectors === VITAP_SELECTORS && isCreditsOrCurriculumPage(doc);
    for (const [kind, marker] of Object.entries(selectors.pageMarkers) as Array<
      [keyof VitapSelectorMap['pageMarkers'], string | null]
    >) {
      if (kind === 'grade-history' && excludeCgpaPages) {
        continue;
      }
      if (safeQuery(scope, marker)) {
        return kind;
      }
    }
    if (selectors === VITAP_SELECTORS) {
      const headings = scope.querySelectorAll('.box-title, h1, h2, h3, h4');
      for (const heading of headings) {
        if (heading.closest('#sidePanel, #expandedSideBar')) {
          continue;
        }
        const text = (heading.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (/^course\s+page\b/i.test(text)) {
          return 'course-page';
        }
      }
    }
    return isLoggedIn(doc) ? 'dashboard' : 'unknown';
  };

  const triggerNav = (doc: Document, target: VtopNavTarget): AdapterActionResult => {
    const selector = selectors.navTriggers[target];
    if (!selector) {
      return { ok: false, reason: 'selector-not-configured' };
    }
    const trigger = safeQuery(doc, selector);
    if (!trigger) {
      return { ok: false, reason: 'element-not-found' };
    }
    const isAnchor = trigger instanceof HTMLAnchorElement || trigger.tagName === 'A';
    const hrefAttr = isAnchor ? (trigger.getAttribute('href') ?? '') : '';
    const shouldPreventJsHref =
      isAnchor &&
      /^\s*javascript:/i.test(hrefAttr) &&
      (trigger.hasAttribute('data-url') ||
        /^\s*javascript:\s*(?:void\s*\(\s*0?\s*\)\s*;?|;?\s*)$/i.test(hrefAttr));
    if (shouldPreventJsHref) {
      const preventJsHref = (ev: Event) => {
        ev.preventDefault();
      };
      trigger.addEventListener('click', preventJsHref);
      try {
        trigger.click();
      } finally {
        trigger.removeEventListener('click', preventJsHref);
      }
      return { ok: true };
    }
    trigger.click();
    return { ok: true };
  };

  const triggerLogout = (doc: Document): AdapterActionResult => {
    const { logoutTriggerSelector, logoutFormSelector } = selectors;
    if (!logoutTriggerSelector && !logoutFormSelector) {
      return { ok: false, reason: 'selector-not-configured' };
    }
    const trigger = safeQuery(doc, logoutTriggerSelector);
    if (trigger) {
      trigger.click();
      return { ok: true };
    }
    const form = safeQuery(doc, logoutFormSelector);
    if (form instanceof HTMLFormElement) {
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit();
      } else {
        form.submit();
      }
      return { ok: true };
    }
    return { ok: false, reason: 'element-not-found' };
  };

  const getSensitiveElements = (
    doc: Document,
    options: { includeIdentity: boolean },
  ): HTMLElement[] => {
    const groups = [
      ...selectors.privacySensitiveSelectors.marks,
      ...selectors.privacySensitiveSelectors.grades,
      ...selectors.privacySensitiveSelectors.cgpa,
      ...(options.includeIdentity ? selectors.privacySensitiveSelectors.identity : []),
    ];
    return safeQueryAll(doc, groups);
  };

  return {
    selectors,
    isLoggedIn,
    getContentRoot,
    detectPage,
    triggerNav,
    triggerLogout,
    getSensitiveElements,
  };
}

export const vitapAdapter = createVitapAdapter();
