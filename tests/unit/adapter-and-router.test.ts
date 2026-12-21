import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createVitapAdapter,
  vitapAdapter,
  type VitapSelectorMap,
} from '../../src/adapters/vitap';
import { startVtopRouter } from '../../src/core/router';
import { DEFAULT_SETTINGS } from '../../src/core/storage/schema';
import { startCommandPalette } from '../../src/features/command-palette';
import { startCourseMaterialDownloader } from '../../src/features/course-materials';
import { startDarkModeObservers } from '../../src/features/dark-mode';
import { startAvatarFix } from '../../src/features/dark-mode/avatarFix';
import { startMarksInsights } from '../../src/features/insights';
import { startNextClass } from '../../src/features/next-class';
import { startSemesterFilter } from '../../src/features/semester-filter';
import { startTimetableTools } from '../../src/features/timetable-tools';
import contentRaw from '../../src/entrypoints/content.ts?raw';

function makeDocument(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const EMPTY_SELECTORS: VitapSelectorMap = {
  loggedInMarkerSelector: null,
  loginFormMarkerSelector: null,
  contentRootSelector: null,
  logoutTriggerSelector: null,
  logoutFormSelector: null,
  navTriggers: {
    timetable: null,
    marks: null,
    grades: null,
    attendance: null,
    'outing-weekend': null,
    'outing-general': null,
    'course-page': null,
  },
  pageMarkers: {
    timetable: null,
    attendance: null,
    marks: null,
    'grade-history': null,
    'outing-weekend': null,
    'outing-general': null,
    'course-page': null,
  },
  privacySensitiveSelectors: {
    marks: [],
    grades: [],
    cgpa: [],
    identity: [],
  },
};

const TEST_SELECTORS: VitapSelectorMap = {
  loggedInMarkerSelector: '#vtop-sidebar',
  loginFormMarkerSelector: '#vtop-login-form',
  contentRootSelector: '#page-wrapper',
  logoutTriggerSelector: '#logout-btn',
  logoutFormSelector: '#logout-form',
  navTriggers: {
    timetable: '[data-nav="timetable"]',
    marks: '[data-nav="marks"]',
    grades: '[data-nav="grades"]',
    attendance: '[data-nav="attendance"]',
    'outing-weekend': '[data-nav="outing-weekend"]',
    'outing-general': '[data-nav="outing-general"]',
    'course-page': '[data-nav="course-page"]',
  },
  pageMarkers: {
    timetable: '#timetable-view',
    attendance: '#attendance-view',
    marks: '#marks-view',
    'grade-history': '#grade-history-view',
    'outing-weekend': '#outing-weekend-view',
    'outing-general': '#outing-general-view',
    'course-page': '#course-page-view',
  },
  privacySensitiveSelectors: {
    marks: ['.mark-cell'],
    grades: ['.grade-cell'],
    cgpa: ['.cgpa-value'],
    identity: ['.student-name'],
  },
};

describe('vitap adapter (null stubs and injected selectors)', () => {
  it('handles null selector stubs gracefully without throwing', () => {
    const adapter = createVitapAdapter(EMPTY_SELECTORS);
    const doc = makeDocument('<html><body><div id="anything">Hello</div></body></html>');

    expect(adapter.isLoggedIn(doc)).toBe(false);
    expect(adapter.getContentRoot(doc)).toBeNull();
    expect(adapter.detectPage(doc)).toBe('unknown');
    expect(adapter.triggerNav(doc, 'marks')).toEqual({
      ok: false,
      reason: 'selector-not-configured',
    });
    expect(adapter.triggerLogout(doc)).toEqual({
      ok: false,
      reason: 'selector-not-configured',
    });
    expect(adapter.getSensitiveElements(doc, { includeIdentity: true })).toEqual([]);
  });

  it('detects logged-in shell, routes, and dispatches native nav and logout clicks when selectors match', () => {
    const adapter = createVitapAdapter(TEST_SELECTORS);
    const doc = makeDocument(`
      <html>
        <body>
          <aside id="vtop-sidebar">
            <button data-nav="marks">Marks</button>
            <button data-nav="outing-weekend">Weekend</button>
          </aside>
          <form id="logout-form">
            <button id="logout-btn" type="button">Logout</button>
          </form>
          <main id="page-wrapper">
            <div id="marks-view"><span class="mark-cell">45</span></div>
          </main>
          <span class="student-name">Student</span>
        </body>
      </html>
    `);

    const onMarksClick = vi.fn();
    const onLogoutClick = vi.fn();
    doc.querySelector('[data-nav="marks"]')?.addEventListener('click', onMarksClick);
    doc.querySelector('#logout-btn')?.addEventListener('click', onLogoutClick);

    expect(adapter.isLoggedIn(doc)).toBe(true);
    expect(adapter.getContentRoot(doc)?.id).toBe('page-wrapper');
    expect(adapter.detectPage(doc)).toBe('marks');
    expect(adapter.triggerNav(doc, 'marks')).toEqual({ ok: true });
    expect(onMarksClick).toHaveBeenCalledTimes(1);
    expect(adapter.triggerNav(doc, 'attendance')).toEqual({
      ok: false,
      reason: 'element-not-found',
    });
    expect(adapter.triggerLogout(doc)).toEqual({ ok: true });
    expect(onLogoutClick).toHaveBeenCalledTimes(1);
    expect(adapter.getSensitiveElements(doc, { includeIdentity: false })).toHaveLength(1);
    expect(adapter.getSensitiveElements(doc, { includeIdentity: true })).toHaveLength(2);
  });

  it('falls back to submitting logout form when trigger button is missing', () => {
    const adapter = createVitapAdapter({
      ...TEST_SELECTORS,
      logoutTriggerSelector: '#missing-btn',
    });
    const doc = makeDocument('<form id="logout-form"></form>');
    const form = doc.querySelector('#logout-form') as HTMLFormElement;
    const submitSpy = vi.fn();
    form.requestSubmit = submitSpy;

    expect(adapter.triggerLogout(doc)).toEqual({ ok: true });
    expect(submitSpy).toHaveBeenCalledTimes(1);
  });

  it('prevents default javascript: href navigation on VTOP data-url / no-op anchors while preserving delegated clicks and regular links', () => {
    const doc = makeDocument(`
      <html>
        <body>
          <div id="expandedSideBar">
            <a class="systemMainMenu" data-url="academics/common/StudentCoursePage" href="javascript:void(0);">Course Page</a>
            <a class="systemMainMenu" data-url="academics/common/StudentTimeTable" href="/vtop/timetable">Timetable</a>
          </div>
          <a id="noop-js" href="javascript:void(0);">Noop JS</a>
        </body>
      </html>
    `);

    const jsAnchor = doc.querySelector(
      'a[data-url="academics/common/StudentCoursePage"]',
    ) as HTMLAnchorElement;
    const normalAnchor = doc.querySelector(
      'a[data-url="academics/common/StudentTimeTable"]',
    ) as HTMLAnchorElement;
    const noopJsAnchor = doc.getElementById('noop-js') as HTMLAnchorElement;

    let jsDelegatedDefaultPrevented: boolean | null = null;
    let normalDelegatedDefaultPrevented: boolean | null = null;
    let noopDelegatedDefaultPrevented: boolean | null = null;

    const jsElementSpy = vi.fn();
    const jsDelegatedSpy = vi.fn((ev: Event) => {
      if (ev.target === jsAnchor) {
        jsDelegatedDefaultPrevented = ev.defaultPrevented;
      }
    });
    jsAnchor.addEventListener('click', jsElementSpy);
    doc.addEventListener('click', jsDelegatedSpy);

    expect(vitapAdapter.triggerNav(doc, 'course-page')).toEqual({ ok: true });
    expect(jsElementSpy).toHaveBeenCalledTimes(1);
    expect(jsDelegatedSpy).toHaveBeenCalledTimes(1);
    expect(jsDelegatedDefaultPrevented).toBe(true);

    // Confirm listener was cleaned up so subsequent clicks are not forced defaultPrevented
    let cleanupCheckPrevented: boolean | null = null;
    doc.addEventListener(
      'click',
      (ev: Event) => {
        if (ev.target === jsAnchor) cleanupCheckPrevented = ev.defaultPrevented;
      },
      { once: true },
    );
    jsAnchor.click();
    expect(cleanupCheckPrevented).toBe(false);

    // Regular non-javascript: link remains un-prevented
    const normalElementSpy = vi.fn();
    const normalDelegatedSpy = vi.fn((ev: Event) => {
      if (ev.target === normalAnchor) {
        normalDelegatedDefaultPrevented = ev.defaultPrevented;
      }
    });
    normalAnchor.addEventListener('click', normalElementSpy);
    doc.addEventListener('click', normalDelegatedSpy);

    expect(vitapAdapter.triggerNav(doc, 'timetable')).toEqual({ ok: true });
    expect(normalElementSpy).toHaveBeenCalledTimes(1);
    expect(normalDelegatedSpy).toHaveBeenCalledTimes(1);
    expect(normalDelegatedDefaultPrevented).toBe(false);

    // No-op javascript: anchor without data-url is also prevented safely
    const noopAdapter = createVitapAdapter({
      ...TEST_SELECTORS,
      navTriggers: { ...TEST_SELECTORS.navTriggers, marks: '#noop-js' },
    });
    doc.addEventListener('click', (ev: Event) => {
      if (ev.target === noopJsAnchor) {
        noopDelegatedDefaultPrevented = ev.defaultPrevented;
      }
    });
    expect(noopAdapter.triggerNav(doc, 'marks')).toEqual({ ok: true });
    expect(noopDelegatedDefaultPrevented).toBe(true);
  });

  it('detects course-page when #CoursePageLectureDetail form is present without a heading fallback', () => {
    const doc = makeDocument(`
      <html>
        <body>
          <div id="core-container">
            <form id="CoursePageLectureDetail"></form>
          </div>
        </body>
      </html>
    `);

    expect(vitapAdapter.detectPage(doc)).toBe('course-page');
  });
});

describe('MutationObserver SPA router', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('invokes cleanup on route transition, ignores extension shadow hosts, and catches callback errors', async () => {
    vi.useFakeTimers();
    const doc = makeDocument(`
      <html>
        <body>
          <aside id="vtop-sidebar"></aside>
          <main id="page-wrapper">
            <div id="timetable-view"></div>
          </main>
        </body>
      </html>
    `);

    const adapter = createVitapAdapter(TEST_SELECTORS);
    const cleanupSpy = vi.fn();
    const states: string[] = [];

    const router = startVtopRouter({
      doc,
      adapter,
      debounceMs: 50,
      isOwnNode: (node) =>
        node instanceof HTMLElement && node.dataset.vtopHelperHost === 'true',
      onRouteChange: (ctx) => {
        states.push(ctx.page);
        if (ctx.page === 'timetable') {
          return cleanupSpy;
        }
        throw new Error('non-fatal UI failure');
      },
    });

    expect(states).toEqual(['timetable']);

    // Mutating our own shadow host must NOT re-trigger route swaps.
    const ownHost = doc.createElement('div');
    ownHost.dataset.vtopHelperHost = 'true';
    doc.body.appendChild(ownHost);
    await vi.advanceTimersByTimeAsync(100);
    expect(states).toEqual(['timetable']);
    expect(cleanupSpy).not.toHaveBeenCalled();

    // Swapping VTOP's content root triggers cleanup + new page mount (even if handler throws).
    const wrapper = doc.querySelector('#page-wrapper')!;
    wrapper.innerHTML = '<div id="attendance-view"></div>';
    await vi.advanceTimersByTimeAsync(60);

    expect(cleanupSpy).toHaveBeenCalledTimes(1);
    expect(states).toEqual(['timetable', 'attendance']);

    router.stop();
  });

  it('ignores privacy DOM mutations and pauses observer during synchronous onRouteChange DOM work', async () => {
    vi.useFakeTimers();
    const doc = makeDocument(`
      <html>
        <body>
          <main id="page-wrapper">
            <div id="grade-view">
              <table>
                <tbody>
                  <tr><td class="cgpa-cell">9.12</td></tr>
                </tbody>
              </table>
            </div>
          </main>
        </body>
      </html>
    `);

    const adapter = createVitapAdapter({
      ...EMPTY_SELECTORS,
      pageMarkers: {
        ...EMPTY_SELECTORS.pageMarkers,
        'grade-history': '#grade-view',
      },
    });

    let evaluations = 0;
    const router = startVtopRouter({
      doc,
      adapter,
      debounceMs: 40,
      onRouteChange: () => {
        evaluations += 1;
        // Simulate synchronous DOM wrapping without an explicit isOwnNode match for <td>
        const cell = doc.querySelector('.cgpa-cell');
        if (cell && !cell.getAttribute('data-vtop-privacy-wrapped')) {
          const span = doc.createElement('span');
          span.setAttribute('data-vtop-privacy-content', 'true');
          while (cell.firstChild) {
            span.appendChild(cell.firstChild);
          }
          cell.appendChild(span);
          cell.setAttribute('data-vtop-privacy-mask', 'true');
          cell.setAttribute('data-vtop-privacy-wrapped', 'true');
        }
      },
    });

    expect(evaluations).toBe(1);

    // Even if observer ticks, synchronous onRouteChange mutations must NOT loop.
    await vi.advanceTimersByTimeAsync(250);
    expect(evaluations).toBe(1);

    // Later mutations on privacy toolbars, columns, eye buttons, and data-vtop-privacy-* / data-vtop-dark-* attributes must be ignored.
    const wrapper = doc.querySelector('#grade-view')!;
    const toolbar = doc.createElement('div');
    toolbar.setAttribute('data-vtop-privacy-toolbar', 'true');
    wrapper.appendChild(toolbar);

    const cell = doc.querySelector('.cgpa-cell')!;
    cell.setAttribute('data-vtop-privacy-peeked', 'true');
    cell.setAttribute('data-vtop-dark-surface', 'cell');
    cell.setAttribute('data-vtop-dark-text', 'light');
    const eye = doc.createElement('button');
    eye.setAttribute('data-vtop-privacy-eye', 'true');
    cell.appendChild(eye);

    await vi.advanceTimersByTimeAsync(250);
    expect(evaluations).toBe(1);

    router.stop();
  });

  it('keeps dark-mode DOM sanitization idempotent inside router.suppress without MutationObserver flicker loops', async () => {
    vi.useFakeTimers();
    const doc = makeDocument(`
      <html>
        <head></head>
        <body>
          <main id="page-wrapper">
            <div class="ajax-card" style="background-color: #ffffff; color: #333333;">Dean Name</div>
          </main>
        </body>
      </html>
    `);

    const adapter = createVitapAdapter(TEST_SELECTORS);
    let evaluations = 0;

    const router = startVtopRouter({
      doc,
      adapter,
      debounceMs: 30,
      onRouteChange: () => {
        evaluations += 1;
        const card = doc.querySelector('.ajax-card');
        if (card) {
          card.setAttribute('data-vtop-dark-surface', 'elevated');
          card.setAttribute('data-vtop-dark-text', 'light');
        }
      },
    });

    expect(evaluations).toBe(1);
    await vi.advanceTimersByTimeAsync(250);
    expect(evaluations).toBe(1);

    router.suppress(() => {
      const card = doc.querySelector('.ajax-card')!;
      card.removeAttribute('data-vtop-dark-surface');
      card.removeAttribute('data-vtop-dark-text');
    });
    await vi.advanceTimersByTimeAsync(250);
    expect(evaluations).toBe(1);

    router.stop();
  });

  it('registers explicit start/cleanup lifecycles without leaking timers, listeners, or observers (#19)', () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = `<nav id="vtopHeader"></nav><div id="sidePanel"></div>`;
      const addDocSpy = vi.spyOn(document, 'addEventListener');
      const remDocSpy = vi.spyOn(document, 'removeEventListener');
      const addWinSpy = vi.spyOn(window, 'addEventListener');
      const remWinSpy = vi.spyOn(window, 'removeEventListener');
      const clearIntSpy = vi.spyOn(window, 'clearInterval');

      const cleanups = [
        startCommandPalette(document),
        startNextClass(document),
        startTimetableTools(document),
        startMarksInsights(document),
        startAvatarFix(document),
        startSemesterFilter(document),
        startCourseMaterialDownloader(document, () => DEFAULT_SETTINGS),
        startDarkModeObservers(document),
      ];

      expect(addDocSpy).toHaveBeenCalled();
      expect(addWinSpy).toHaveBeenCalled();

      for (const stop of cleanups) {
        stop();
      }

      // 15s and 60s next-class intervals cleared + listeners removed
      expect(clearIntSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(remDocSpy).toHaveBeenCalled();
      expect(remWinSpy).toHaveBeenCalled();

      // Verify content.ts wires every cleanup inside ctx.onInvalidated()
      expect(contentRaw).toContain('stopNextClass()');
      expect(contentRaw).toContain('stopCommandPalette()');
      expect(contentRaw).toContain('stopTimetableTools()');
      expect(contentRaw).toContain('stopMarksInsights()');
      expect(contentRaw).toContain('stopAvatarFix()');
      expect(contentRaw).toContain('stopSemesterFilter()');
      expect(contentRaw).toContain('stopCourseMaterialDownloader()');
      expect(contentRaw).toContain('stopDarkObservers()');

      vi.restoreAllMocks();
      document.body.innerHTML = '';
    } finally {
      vi.useRealTimers();
    }
  });
});
