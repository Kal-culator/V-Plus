import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createVitapAdapter, vitapAdapter, type VitapSelectorMap } from '../../src/adapters/vitap';
import { startVtopRouter } from '../../src/core/router';
import { DEFAULT_SETTINGS } from '../../src/core/storage/schema';
import { mountCgpaCalcUi } from '../../src/features/cgpa-calc';
import {
  applyDarkMode,
  findWeekendOutingTable,
  startDarkModeObservers,
  stopDarkModeObservers,
} from '../../src/features/dark-mode';
import { tagAvatar } from '../../src/features/dark-mode/avatarFix';
import { applyEarlyDarkMode } from '../../src/features/dark-mode/early';
import earlyEntryRaw from '../../src/entrypoints/early.content.ts?raw';
import {
  ensureBaseLayoutFix,
  syncSidePanelClearance,
} from '../../src/features/shared/layoutFix';
import {
  applyEarlyPrivacyAttributes,
  applyPrivacyMode,
  maskSensitiveValue,
} from '../../src/features/privacy-mode';
import { parseGradeHistory } from '../../src/parsers/grades';
import gradeHistoryHtml from '../fixtures/grade-history.html?raw';
import marksHtml from '../fixtures/marks.html?raw';

function makeDoc(html = '<html><head></head><body></body></html>'): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

const PRIVACY_SELECTORS: VitapSelectorMap = {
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
    marks: ['.mark-val'],
    grades: ['.grade-val'],
    cgpa: ['.cgpa-val'],
    identity: ['.reg-no'],
  },
};

describe('dark mode foundation', () => {
  it('injects scoped dark CSS variables once and toggles html data-vtop-dark attribute', () => {
    const doc = makeDoc();

    applyDarkMode(doc, true);
    expect(doc.documentElement.dataset.vtopDark).toBe('true');
    const styleEls = doc.querySelectorAll('style[data-vtop-helper-style="dark"]');
    expect(styleEls).toHaveLength(1);
    expect(styleEls[0]?.textContent).toContain('html[data-vtop-dark="true"]');

    // Re-applying true does not duplicate the style tag.
    applyDarkMode(doc, true);
    expect(doc.querySelectorAll('style[data-vtop-helper-style="dark"]')).toHaveLength(1);

    // Disabling removes the attribute cleanly so native VTOP styles remain intact.
    applyDarkMode(doc, false);
    expect(doc.documentElement.dataset.vtopDark).toBeUndefined();
  });

  it('uses obsidian design tokens, frosted glass #vtopHeader, futuristic sidebar/tables, and fixes Outing dark mode', () => {
    const doc = makeDoc();
    applyDarkMode(doc, true);
    const css =
      doc.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';

    // Obsidian design system tokens
    expect(css).toContain('--vh-bg: #090d16');
    expect(css).toContain('--vh-surface: #111827');
    expect(css).toContain('rgba(17, 24, 39, 0.78)');
    expect(css).toContain('rgba(148, 163, 184, 0.14)');
    expect(css).toContain('--vh-text: #f1f5f9');
    expect(css).toContain('--vh-text-muted: #94a3b8');

    // Frosted translucent glass #vtopHeader + high-specificity full-width flex chain
    expect(css).toContain('#vtopHeader');
    expect(css).toContain('nav#vtopHeader#vtopHeader');
    expect(css).toContain('nav#vtopHeader#vtopHeader > .container-fluid');
    expect(css).toContain('nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl');
    expect(css).toContain('rgba(9, 13, 22, 0.78)');
    expect(css).toContain('backdrop-filter: blur(16px) saturate(160%)');

    // Runtime computed-style sanitizer rules
    expect(css).toContain('html[data-vtop-dark="true"] body [data-vtop-dark-surface="elevated"]');
    expect(css).toContain('html[data-vtop-dark="true"] body [data-vtop-dark-surface="cell"]');
    expect(css).toContain('html[data-vtop-dark="true"] body [data-vtop-dark-text="light"]');

    // Sidebar rail parity (Light & Dark), frosted translucent flyout menus, DataTables, and credits accent strip
    expect(css).toContain('#sidePanel');
    expect(css).toContain('#expandedSideBar');
    expect(css).toContain('.SideBarMenuBtn');
    expect(css).toContain('.SideBarMenuDropDown');
    expect(css).toContain('z-index: 1090 !important;');
    expect(css).not.toMatch(/#sidePanel[^{]*\.(?:SideBarMenuDropDown|dropdown-menu)[^{]*\{[^}]*backdrop-filter:\s*none/s);
    expect(css).toContain('rgba(255, 255, 255, 0.88) !important');
    expect(css).toContain('rgba(15, 23, 42, 0.86) !important');
    expect(css).toContain('blur(16px) saturate(150%) !important');
    expect(css).toContain('max-height: calc(100vh - 82px) !important;');
    expect(css).toContain('overflow-y: auto !important;');
    expect(css).toContain('overscroll-behavior: contain !important;');
    expect(css).toContain('.SideBarMenuDropDown::before');
    expect(css).toContain('.btn-group.dropend > .dropdown-menu::before');
    expect(css).toContain('left: -16px !important;');
    expect(css).toContain('width: 18px !important;');
    expect(css).toContain('.btn-group.dropend:is(:hover, :focus-within)::after');
    expect(css).toContain('.btn-group.dropend:is(:hover, :focus-within) > .dropdown-menu');
    expect(css).toContain('width: 52px !important;');
    expect(css).toContain('height: 66px !important;');
    expect(css).toContain('.dataTables_wrapper');
    expect(css).toContain('.paginate_button');
    expect(css).toContain('.tt-credits');
    expect(css).toContain('rgba(56, 189, 248, 0.12)');

    // Bootstrap table & card surfaces
    expect(css).toContain('--bs-table-bg: #111827');
    expect(css).toContain('--bs-table-striped-bg: #0d1320');
    expect(css).toContain('.table > :not(caption) > * > *');
    expect(css).toContain('.bootstrap3-iso table');
    expect(css).toContain('.WhiteBackground');
    expect(css).toContain('.list-group-item');
    expect(css).toContain('#fb7185');

    // Weekend Outing & Hostel Leave Outing dark mode fixes
    expect(css).toContain('#161f30');
    expect(css).toContain('border-collapse: collapse');
    expect(css).toContain('input[type="submit"]');
    expect(css).toContain('#0f172a');
    expect(css).toContain('#334155');
    expect(css).toContain('.rounded-pill');
    expect(css).toContain('lightgrey');
    expect(css).toContain('[style*="background-color: #f" i]');
    expect(css).toContain('rgb(2');

    // Timetable Note info banner & Bootstrap alerts / callouts
    expect(css).toContain('.alert-info');
    expect(css).toContain('.alert-warning');
    expect(css).toContain('.callout-info');
    expect(css).toContain('.note-box');
  });

  it('sanitizes AJAX-injected light backgrounds and dark text via computed styles, preserves colorful accents, beats fragment <style>, and cleans up on disable', () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <vtop-helper-quick-bar data-vtop-helper-host="true">
        <div style="background-color: #ffffff; color: #111111;">Own Host</div>
      </vtop-helper-quick-bar>
      <div id="core-container">
        <div id="b5-pagewrapper">
          <style>
            #core-container #b5-pagewrapper table.ajax-form td.ajax-weekend-td { background-color: rgb(233, 236, 239) !important; color: #222222 !important; }
            #core-container #b5-pagewrapper .card .ajax-outing-body { background-color: #ffffff !important; }
            #core-container #b5-pagewrapper .ajax-counter-pill { background-color: #f1f5f9 !important; color: #333333 !important; }
            #core-container #b5-pagewrapper .ajax-leadership-val { color: #444444 !important; }
            #core-container #b5-pagewrapper .ajax-accent-hdr { background-color: #0284c7 !important; color: #ffffff !important; }
            #core-container #b5-pagewrapper .ajax-amber-hdr { background-color: #f59e0b !important; color: #ffffff !important; }
          </style>
          <table class="ajax-form">
            <tbody>
              <tr>
                <td class="ajax-weekend-td">Choose place of visit*</td>
              </tr>
            </tbody>
          </table>
          <div class="card">
            <div class="ajax-accent-hdr">Outing Header</div>
            <div class="ajax-amber-hdr">Vacation Header</div>
            <div class="ajax-outing-body">
              <span class="ajax-counter-pill">0 General Outing requests</span>
              <div class="ajax-leadership-val">Dr. School Dean</div>
              <a href="#details" style="color: #38bdf8;">Details</a>
            </div>
          </div>
          <table id="timeTableStyle">
            <tbody>
              <tr><td bgcolor="#CCFF33" style="background-color: #ccff33;">Registered</td></tr>
            </tbody>
          </table>
          <img src="test.png" style="background-color: #ffffff;" />
          <svg style="background-color: #ffffff;"><rect /></svg>
          <canvas style="background-color: #ffffff;"></canvas>
        </div>
      </div>
    `;

    try {
      applyDarkMode(document, true);

      const styleEl = document.querySelector('style[data-vtop-helper-style="dark"]')!;
      const fragmentStyle = document.querySelector('#b5-pagewrapper style')!;
      expect(
        Boolean(fragmentStyle.compareDocumentPosition(styleEl) & Node.DOCUMENT_POSITION_FOLLOWING),
      ).toBe(true);

      const weekendTd = document.querySelector('.ajax-weekend-td')!;
      expect(weekendTd.getAttribute('data-vtop-dark-surface')).toBe('cell');
      expect(weekendTd.getAttribute('data-vtop-dark-text')).toBe('light');

      const outingBody = document.querySelector('.ajax-outing-body')!;
      expect(outingBody.getAttribute('data-vtop-dark-surface')).toBe('elevated');

      const counterPill = document.querySelector('.ajax-counter-pill')!;
      expect(counterPill.getAttribute('data-vtop-dark-surface')).toBe('elevated');
      expect(counterPill.getAttribute('data-vtop-dark-text')).toBe('light');

      const leadershipVal = document.querySelector('.ajax-leadership-val')!;
      expect(leadershipVal.getAttribute('data-vtop-dark-text')).toBe('light');

      // Colorful headers, bright #38bdf8 links, #CCFF33 cells, media, and own hosts stay untouched
      expect(document.querySelector('.ajax-accent-hdr')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('.ajax-amber-hdr')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('a[href="#details"]')?.getAttribute('data-vtop-dark-text')).toBeNull();
      expect(document.querySelector('#timeTableStyle td[bgcolor="#CCFF33"]')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('img')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('svg')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('canvas')?.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(document.querySelector('vtop-helper-quick-bar div')?.getAttribute('data-vtop-dark-surface')).toBeNull();

      // Disabling Dark Mode cleanly strips all data-vtop-dark-* attributes
      applyDarkMode(document, false);
      expect(document.documentElement.dataset.vtopDark).toBeUndefined();
      expect(document.querySelectorAll('[data-vtop-dark-surface]')).toHaveLength(0);
      expect(document.querySelectorAll('[data-vtop-dark-text]')).toHaveLength(0);
    } finally {
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('adds left clearance when fixed #sidePanel overlaps #core-container without double-padding flex layouts', () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div class="hstack">
        <div id="sidePanel" style="position: fixed; left: 0; width: 56px;">
          <div class="btn-toolbar"></div>
        </div>
        <div id="core-container">
          <div id="b5wrapper">
            <div id="b5-pagewrapper">
              <h3>Weekend Outing Request</h3>
              <div class="dataTables_wrapper">Show 10 entries</div>
            </div>
          </div>
        </div>
      </div>
    `;

    try {
      ensureBaseLayoutFix(document);
      const layoutStyle =
        document.querySelector('style[data-vtop-helper-style="layout-fix"]')
          ?.textContent ?? '';
      expect(layoutStyle).toContain('#core-container .row');
      expect(layoutStyle).toContain('margin-left: 0 !important');
      expect(layoutStyle).toContain('#b5-pagewrapper');

      const sidePanel = document.querySelector('#sidePanel') as HTMLElement;
      const coreContainer = document.querySelector('#core-container') as HTMLElement;

      // Simulate fixed #sidePanel (0..56px) overlapping #core-container (left: 0) -> >= 68px (56px + 16px gutter = 72px)
      sidePanel.getBoundingClientRect = () =>
        ({ left: 0, right: 56, width: 56, height: 600, top: 60, bottom: 660, x: 0, y: 60, toJSON: () => ({}) }) as DOMRect;
      coreContainer.getBoundingClientRect = () =>
        ({ left: 0, right: 1200, width: 1200, height: 600, top: 60, bottom: 660, x: 0, y: 60, toJSON: () => ({}) }) as DOMRect;

      syncSidePanelClearance(document);
      expect(coreContainer.style.getPropertyValue('padding-left')).toBe('72px');
      expect(coreContainer.getAttribute('data-vtop-helper-clearance')).toBe('72');

      // Calling repeatedly never compounds clearance
      syncSidePanelClearance(document);
      expect(coreContainer.style.getPropertyValue('padding-left')).toBe('72px');

      // When #core-container already starts to the right of #sidePanel (flex layout), zero extra clearance is added
      coreContainer.getBoundingClientRect = () =>
        ({ left: 56, right: 1200, width: 1144, height: 600, top: 60, bottom: 660, x: 56, y: 60, toJSON: () => ({}) }) as DOMRect;
      syncSidePanelClearance(document);
      expect(coreContainer.style.getPropertyValue('padding-left')).toBe('');
      expect(coreContainer.hasAttribute('data-vtop-helper-clearance')).toBe(false);

      // When coreAddedPx > 0 on #core-container, an inner #b5-pagewrapper already positioned after the rail
      // must NOT get double-padded; only inner elements genuinely under #sidePanel receive clearance
      const pageWrapper = document.querySelector('#b5-pagewrapper') as HTMLElement;
      coreContainer.getBoundingClientRect = () =>
        ({ left: 0, right: 1200, width: 1200, height: 600, top: 60, bottom: 660, x: 0, y: 60, toJSON: () => ({}) }) as DOMRect;
      pageWrapper.getBoundingClientRect = () =>
        ({ left: 72, right: 1200, width: 1128, height: 500, top: 60, bottom: 560, x: 72, y: 60, toJSON: () => ({}) }) as DOMRect;
      syncSidePanelClearance(document);
      expect(coreContainer.getAttribute('data-vtop-helper-clearance')).toBe('72');
      expect(pageWrapper.hasAttribute('data-vtop-helper-clearance')).toBe(false);

      // Even if #core-container's box edge is 56px, if an inner #b5-pagewrapper / .dataTables_wrapper starts at 20px (e.g. negative margin under #sidePanel), syncSidePanelClearance clears it + 16px gutter
      coreContainer.getBoundingClientRect = () =>
        ({ left: 56, right: 1200, width: 1144, height: 600, top: 60, bottom: 660, x: 56, y: 60, toJSON: () => ({}) }) as DOMRect;
      pageWrapper.getBoundingClientRect = () =>
        ({ left: 20, right: 1200, width: 1180, height: 500, top: 60, bottom: 560, x: 20, y: 60, toJSON: () => ({}) }) as DOMRect;
      syncSidePanelClearance(document);
      expect(pageWrapper.style.getPropertyValue('padding-left')).toBe('52px');
      expect(pageWrapper.getAttribute('data-vtop-helper-clearance')).toBe('52');

      // Expanded sidebar (#expandedSideBar.show) at desktop width ensures full >= 280px clearance via CSS/JS
      const expandedSidebar = document.createElement('div');
      expandedSidebar.id = 'expandedSideBar';
      expandedSidebar.className = 'offcanvas offcanvas-start show';
      expandedSidebar.getBoundingClientRect = () =>
        ({ left: 0, right: 264, width: 264, height: 600, top: 66, bottom: 666, x: 0, y: 66, toJSON: () => ({}) }) as DOMRect;
      document.body.appendChild(expandedSidebar);
      coreContainer.getBoundingClientRect = () =>
        ({ left: 0, right: 1200, width: 1200, height: 600, top: 66, bottom: 666, x: 0, y: 66, toJSON: () => ({}) }) as DOMRect;
      syncSidePanelClearance(document);
      expect(getComputedStyle(coreContainer).paddingLeft).toBe('280px');
      expandedSidebar.remove();
      coreContainer.getBoundingClientRect = () =>
        ({ left: 56, right: 1200, width: 1144, height: 600, top: 60, bottom: 660, x: 56, y: 60, toJSON: () => ({}) }) as DOMRect;
      pageWrapper.getBoundingClientRect = () =>
        ({ left: 72, right: 1200, width: 1128, height: 500, top: 60, bottom: 560, x: 72, y: 60, toJSON: () => ({}) }) as DOMRect;

      // Collapsed CSS clearance rules enforce >= 68px (52px rail + 16px gutter) across #page-wrapper, #pageHolder, .main-content & body:has(#sidePanel)
      expect(layoutStyle).toContain('padding-left: 68px !important;');
      expect(layoutStyle).toContain('#pageHolder');
      expect(layoutStyle).toContain('.main-content');
      expect(layoutStyle).toContain('padding-left: 280px !important;');

      // Top alignment parity: with a 66px #vtopHeader, syncSidePanelClearance uses exact 66px,
      // and shrinks cleanly down from e.g. 90px to 72px when header height > 66px (#31)
      const headerNav = document.createElement('nav');
      headerNav.id = 'vtopHeader';
      headerNav.getBoundingClientRect = () =>
        ({ left: 0, right: 1200, width: 1200, height: 66, top: 0, bottom: 66, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      document.body.prepend(headerNav);
      document.body.style.paddingTop = '50px';
      syncSidePanelClearance(document);
      expect(document.body.style.paddingTop).toBe('66px');

      headerNav.getBoundingClientRect = () =>
        ({ left: 0, right: 1200, width: 1200, height: 72, top: 0, bottom: 72, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
      document.body.style.paddingTop = '90px';
      syncSidePanelClearance(document);
      expect(document.body.style.paddingTop).toBe('72px');
    } finally {
      document.head.innerHTML = '';
      document.body.innerHTML = '';
      document.body.style.paddingTop = '';
    }
  });

  it('enforces Light/Dark sidebar top-flush parity without hover-close race or dead zone', async () => {
    vi.useFakeTimers();
    try {
      delete document.documentElement.dataset.vhSidebarHover;
      document.head.innerHTML = '';
      document.body.innerHTML = `
        <nav id="vtopHeader" class="navbar fixed-top py-0"></nav>
        <div class="hstack">
          <div id="sidePanel">
            <div class="btn-toolbar">
              <div class="btn-group-vertical">
                <div class="btn-group dropend" id="acadDrop">
                  <button type="button" id="acadBtn" class="btn SideBarMenuBtn">A</button>
                  <div class="dropdown-menu SideBarMenuDropDown" id="acadMenu">
                    <a class="dropdown-item" href="#">Time Table</a>
                  </div>
                </div>
                <button type="button" id="jsRailBtn" class="btn SideBarMenuBtn">B</button>
                <div id="jsFlyout" style="display: none;">Custom Menu</div>
              </div>
            </div>
          </div>
        </div>
      `;

      const origMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('hover: hover'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;

      applyDarkMode(document, false);
      const css =
        document.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';

      // Shared Light & Dark geometry eliminates the 16px Light Mode top gap and keeps 52px rail + 66px header
      expect(css).toMatch(/body:has\([^{]*#vtopHeader[^{]*\)[^{]*\{[^}]*padding-top:\s*66px !important;/s);
      expect(css).toMatch(/(?:^|\n)nav#vtopHeader#vtopHeader\s*\{[^}]*height:\s*66px !important;/s);
      expect(css).toMatch(/(?:^|\n)#sidePanel#sidePanel\s*\{[^}]*width:\s*52px !important;[^}]*margin-top:\s*0 !important;/s);

      // 1) CSS-visible inline .dropdown-menu under .btn-group.dropend must NOT be double-clicked/toggled closed by bindSidebarHover
      const acadDrop = document.getElementById('acadDrop') as HTMLElement;
      const acadBtn = document.getElementById('acadBtn') as HTMLElement;
      const acadMenu = document.getElementById('acadMenu') as HTMLElement;
      const acadClickSpy = vi.fn();
      acadBtn.addEventListener('click', acadClickSpy);
      Object.defineProperty(acadMenu, 'offsetWidth', { value: 220, configurable: true });
      Object.defineProperty(acadMenu, 'offsetHeight', { value: 180, configurable: true });
      const origMatches = Element.prototype.matches;
      const hoveredEls = new Set<Element>([acadDrop, acadBtn]);
      const matchesSpy = vi
        .spyOn(Element.prototype, 'matches')
        .mockImplementation(function (this: Element, selector: string) {
          if (selector === ':hover') {
            return hoveredEls.has(this);
          }
          return origMatches.call(this, selector);
        });

      acadBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(200);
      expect(acadClickSpy).not.toHaveBeenCalled();

      // 2) For a JS-controlled flyout outside/detached from the button, hovering opens it,
      // crossing onto the flyout keeps it open, and leaving both triggers a ~150ms grace close
      const jsBtn = document.getElementById('jsRailBtn') as HTMLElement;
      const jsFlyout = document.getElementById('jsFlyout') as HTMLElement;
      Object.defineProperty(jsBtn, 'offsetWidth', { value: 40, configurable: true });
      Object.defineProperty(jsBtn, 'offsetHeight', { value: 40, configurable: true });
      let flyoutOpen = false;
      jsBtn.addEventListener('click', () => {
        flyoutOpen = !flyoutOpen;
        jsFlyout.style.display = flyoutOpen ? 'block' : 'none';
        Object.defineProperty(jsFlyout, 'offsetWidth', {
          value: flyoutOpen ? 220 : 0,
          configurable: true,
        });
        Object.defineProperty(jsFlyout, 'offsetHeight', {
          value: flyoutOpen ? 160 : 0,
          configurable: true,
        });
      });

      hoveredEls.clear();
      hoveredEls.add(jsBtn);
      jsBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(200);
      expect(flyoutOpen).toBe(true);
      await vi.advanceTimersByTimeAsync(500);

      // Moving pointer into the flyout panel: mouseout on jsBtn -> jsFlyout must keep it open!
      hoveredEls.clear();
      hoveredEls.add(jsFlyout);
      jsBtn.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: jsFlyout }),
      );
      await vi.advanceTimersByTimeAsync(200);
      expect(flyoutOpen).toBe(true);

      // Leaving flyout panel to main content waits ~150ms grace period before closing
      hoveredEls.clear();
      jsFlyout.dispatchEvent(
        new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }),
      );
      await vi.advanceTimersByTimeAsync(80);
      expect(flyoutOpen).toBe(true);
      await vi.advanceTimersByTimeAsync(120);
      expect(flyoutOpen).toBe(false);

      matchesSpy.mockRestore();
      window.matchMedia = origMatchMedia;
    } finally {
      vi.useRealTimers();
      delete document.documentElement.dataset.vtopDark;
      delete document.documentElement.dataset.vhSidebarHover;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('clamps tall sidebar flyouts inside viewport without overlapping #vtopHeader', async () => {
    vi.useFakeTimers();
    try {
      delete document.documentElement.dataset.vhSidebarHover;
      document.head.innerHTML = '';
      document.body.innerHTML = `
        <nav id="vtopHeader" class="navbar fixed-top"></nav>
        <div id="sidePanel">
          <div class="btn-toolbar">
            <div class="btn-group-vertical">
              <div class="btn-group dropend" id="tallDrop">
                <button type="button" id="tallBtn" class="btn SideBarMenuBtn">Acad</button>
                <div class="dropdown-menu SideBarMenuDropDown" id="tallMenu">
                  <a class="dropdown-item" href="#">ECS</a>
                  <a class="dropdown-item" href="#">CAPSTONE</a>
                  <a class="dropdown-item" href="#">SDP</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;

      const origMatchMedia = window.matchMedia;
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('hover: hover'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })) as unknown as typeof window.matchMedia;

      const origInnerHeight = window.innerHeight;
      Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });

      const nav = document.getElementById('vtopHeader') as HTMLElement;
      nav.getBoundingClientRect = () =>
        ({ top: 0, bottom: 66, left: 0, right: 1200, width: 1200, height: 66, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

      const tallBtn = document.getElementById('tallBtn') as HTMLElement;
      const tallMenu = document.getElementById('tallMenu') as HTMLElement;
      Object.defineProperty(tallMenu, 'offsetWidth', { value: 230, configurable: true });
      Object.defineProperty(tallMenu, 'offsetHeight', { value: 420, configurable: true });
      tallMenu.getBoundingClientRect = () => {
        const shift = Number.parseFloat(tallMenu.style.getPropertyValue('--vh-flyout-shift') || '0') || 0;
        const top = 300 + shift;
        return {
          top,
          bottom: top + 420,
          left: 62,
          right: 292,
          width: 230,
          height: 420,
          x: 62,
          y: top,
          toJSON: () => ({}),
        } as DOMRect;
      };

      applyDarkMode(document, true);
      tallBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(50);

      // bottom was 300 + 420 = 720, viewport limit is 600 - 12 = 588 => must shift up by 132px (new top = 168 >= 70, bottom = 588)
      const shiftVal = Number.parseFloat(tallMenu.style.getPropertyValue('--vh-flyout-shift'));
      expect(shiftVal).toBeLessThanOrEqual(-132);
      expect(tallMenu.getBoundingClientRect().top).toBeGreaterThanOrEqual(70);
      expect(tallMenu.getBoundingClientRect().bottom).toBeLessThanOrEqual(588);

      Object.defineProperty(window, 'innerHeight', { value: origInnerHeight, configurable: true });
      window.matchMedia = origMatchMedia;
    } finally {
      vi.useRealTimers();
      delete document.documentElement.dataset.vtopDark;
      delete document.documentElement.dataset.vhSidebarHover;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('styles SweetAlert v1/v2 & soft alerts in Dark Mode, sanitizes DYOD pastel boxes, fixes Academic Regulation PDF stacking, and brings sleek parity to Light Mode', () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <div id="core-container">
        <div id="b5-pagewrapper">
          <style>
            #core-container #b5-pagewrapper .dyod-warn-ajax { background-color: rgb(255, 243, 205) !important; color: #664d03 !important; }
            #core-container #b5-pagewrapper .dyod-muted-ajax { background-color: rgb(248, 249, 250) !important; color: #495057 !important; }
          </style>
          <div id="dyodWarnInline" style="background-color: rgb(255, 243, 205); color: #664d03;">DYOD inline notice</div>
          <div id="dyodWarn" class="dyod-warn-ajax">DYOD registration opens soon</div>
          <div id="dyodMuted" class="dyod-muted-ajax">No HONOURS/DYOD programs offered</div>
          <div id="academicSection">
            <div class="row" id="regRow">
              <div class="col-md-4"><button type="button" class="btn btn-primary">Click here To Open Academic Regulation</button></div>
              <div class="col-md-8"><embed id="regEmbed" type="application/pdf" src="" /></div>
            </div>
          </div>
        </div>
      </div>
      <div class="swal2-container">
        <div class="swal2-popup">
          <h2 class="swal2-title">Notice</h2>
          <div class="swal2-html-container">
            <span style="background-color: rgb(224, 247, 250); color: #111111;">Session updated</span>
            <div class="swal-ajax-box" style="background-color: rgb(224, 247, 250); color: #111111;">Details</div>
            <div class="swal-ajax-darktext" style="color: #222222;">Footnote</div>
          </div>
          <button class="swal2-confirm">OK</button>
        </div>
      </div>
      <div class="sweet-alert visible">
        <h2 style="background-color: rgb(209, 250, 229); color: #155724;">No Records Found</h2>
        <p style="background-color: rgb(212, 237, 218);"><span style="background-color: rgb(209, 250, 229); color: #065f46;">Grades have been published</span></p>
        <section class="swal-custom-mint" style="background-color: rgb(209, 250, 229); color: #064e3b;">Custom highlight strip</section>
        <div class="sa-button-container">
          <div class="sa-confirm-button-container">
            <button class="confirm" style="background-color: rgb(140, 212, 245);">OK</button>
          </div>
        </div>
      </div>
    `;

    try {
      applyDarkMode(document, true);
      const css =
        document.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';

      // 1) SweetAlert v1 & v2, mint highlight removal, #2563eb OK button & soft alerts
      expect(css).toContain('.sweet-alert h2');
      expect(css).toContain('.sweet-alert p');
      expect(css).toContain('.sweet-alert span');
      expect(css).toContain('.swal-title');
      expect(css).toContain('.swal-text');
      expect(css).toContain('.swal-modal');
      expect(css).toContain('.swal2-popup');
      expect(css).toContain('.swal-overlay');
      expect(css).toContain('.swal2-container');
      expect(css).toContain('.swal2-html-container');
      expect(css).toContain('.swal2-confirm');
      expect(css).toContain('background: transparent !important');
      expect(css).toContain('#2563eb');
      expect(css).toContain('.sa-icon');
      expect(css).toContain('rgba(245, 158, 11, 0.14)');
      expect(css).toContain('rgba(245, 158, 11, 0.34)');
      expect(css).toContain('#fde68a');
      expect(css).toContain('rgba(30, 41, 59, 0.72)');

      // Collapsed sidebar clearance parity (68px = 52px rail + 16px gutter) across Light & Dark CSS
      expect(css).toContain('padding-left: 68px !important;');
      expect(css).toContain('#pageHolder');
      expect(css).toContain('.main-content');
      expect(css).toContain('.panel-body');

      expect(document.getElementById('dyodWarn')?.getAttribute('data-vtop-dark-surface')).toBe('warning');
      expect(document.getElementById('dyodMuted')?.getAttribute('data-vtop-dark-surface')).toBe('elevated');
      const dyodInlineBg = getComputedStyle(document.getElementById('dyodWarnInline')!).backgroundColor;
      expect(dyodInlineBg).toContain('0.14');

      const swalSpan = document.querySelector('.swal2-html-container span')!;
      expect(getComputedStyle(swalSpan).color.toLowerCase()).toBe('rgb(226, 232, 240)');
      expect(getComputedStyle(swalSpan).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      const swalBox = document.querySelector('.swal2-html-container .swal-ajax-box')!;
      expect(getComputedStyle(swalBox).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      expect(getComputedStyle(swalBox).color.toLowerCase()).toBe('rgb(226, 232, 240)');

      const saTitle = document.querySelector('.sweet-alert h2')!;
      const saParagraph = document.querySelector('.sweet-alert p')!;
      const saSpan = document.querySelector('.sweet-alert p span')!;
      const saConfirm = document.querySelector('.sweet-alert button.confirm')!;
      expect(getComputedStyle(saTitle).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      expect(getComputedStyle(saParagraph).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      expect(getComputedStyle(saSpan).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      expect(getComputedStyle(saSpan).color.toLowerCase()).toBe('rgb(226, 232, 240)');
      expect(getComputedStyle(saConfirm).backgroundColor).toBe('rgb(37, 99, 235)');
      expect(getComputedStyle(saConfirm).color).toBe('rgb(255, 255, 255)');
      expect(getComputedStyle(document.querySelector('.swal-ajax-darktext')!).color.toLowerCase()).toBe('rgb(226, 232, 240)');
      const swalCustomMint = document.querySelector('.sweet-alert .swal-custom-mint')!;
      expect(swalCustomMint.getAttribute('data-vtop-dark-surface')).toBe('transparent');
      expect(swalCustomMint.getAttribute('data-vtop-dark-text')).toBe('light');

      // 2) Academic Regulation PDF stacking & uninitialized viewer hiding
      expect(css).toContain('flex-direction: column !important;');
      expect(css).toContain('embed[src=""]');
      expect(css).toContain('iframe[src="about:blank"]');
      expect(css).toContain('object:not([data])');
      expect(css).toContain('min-height: 75vh !important;');

      // 3) Full Light Mode sleek structural/table/tabs/buttons/DataTables parity & Credits Distribution centering
      expect(css).toContain('html:not([data-vtop-dark="true"]) #core-container');
      expect(css).toContain('#eff6ff');
      expect(css).toContain('#e2e8f0');
      expect(css).toContain('.nav-tabs');
      expect(css).toContain('.fixedTableContainer');
      expect(css).toContain('padding: 12px 14px !important;');
    } finally {
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('preserves SweetAlert error/success icon bars, un-traps nested modals above backdrop, fixes Credits Distribution stacking, themes ECS cream banner & processing overlays, and wraps Timetable status', async () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="core-container">
        <div id="page-wrapper">
          <div class="card" id="attCard">
            <div class="card-body" id="attCardBody">
              <div class="modal fade" id="attDetailModal" tabindex="-1">
                <div class="modal-dialog"><div class="modal-content"><div class="modal-body">Details</div></div></div>
              </div>
            </div>
          </div>

          <div class="card" id="creditsCard">
            <div class="card-header">CREDITS DISTRIBUTION</div>
            <div class="card-body" id="creditsBody">
              <div class="row" id="creditsRow">
                <h4>CREDITS DISTRIBUTION</h4>
                <div class="fixedTableContainer" id="creditsTableWrap">
                  <table class="table"><tbody><tr><td>PC</td><td>60</td></tr></tbody></table>
                </div>
              </div>
            </div>
          </div>

          <div id="ecsBanner" style="background-color: #fffbeb; color: #1e293b;">
            <span class="badge">1</span> HOW TO REGISTER: Click Select Guide -> Save
          </div>
          <div id="ecsGradientBanner" style="background: linear-gradient(135deg, #fefce8, #fff8e1); color: #334155;">
            Step 2: Add Team Members
          </div>

          <div class="table-responsive">
            <table class="tt-table">
              <thead><tr><th>Sl</th><th>Status</th></tr></thead>
              <tbody><tr><td>1</td><td><span>Registered, Invoice Generated, Approved by Academics and Faculty</span></td></tr></tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="sweet-alert visible">
        <div class="sa-icon sa-error">
          <span class="sa-x-mark">
            <span class="sa-line sa-left"></span>
            <span class="sa-line sa-right"></span>
          </span>
        </div>
        <div class="sa-icon sa-success">
          <span class="sa-line sa-tip"></span>
          <span class="sa-line sa-long"></span>
          <div class="sa-fix"></div>
        </div>
        <div class="sa-icon sa-warning">
          <span class="sa-body"></span>
          <span class="sa-dot"></span>
        </div>
        <h2>Error</h2>
        <p>Already registered</p>
      </div>
      <div class="swal-icon--error"><span class="swal-icon--error__line"></span></div>
      <div class="swal2-icon swal2-error"><span class="swal2-x-mark"><span class="swal2-x-mark-line-left"></span><span class="swal2-x-mark-line-right"></span></span></div>

      <div class="blockUI blockOverlay"></div>
      <div class="blockUI blockMsg blockPage" style="background-color: rgb(255, 255, 255); color: rgb(0, 0, 0);">Please wait...</div>
      <div class="dataTables_processing" style="background-color: #ffffff; color: #111111;">Processing...</div>
      <div id="customProcOverlay" style="position: fixed; background-color: rgb(255, 255, 255); color: #222222;">Processing request...</div>
      <div class="modal-backdrop show"></div>
    `;

    try {
      applyDarkMode(document, true);
      const css =
        document.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';

      // 1) SweetAlert icon bars keep solid accent colors while text nodes stay transparent
      expect(getComputedStyle(document.querySelector('.sa-icon.sa-error .sa-left')!).backgroundColor).toBe('rgb(248, 113, 113)');
      expect(getComputedStyle(document.querySelector('.swal-icon--error__line')!).backgroundColor).toBe('rgb(248, 113, 113)');
      expect(getComputedStyle(document.querySelector('.swal2-x-mark-line-left')!).backgroundColor).toBe('rgb(248, 113, 113)');
      expect(getComputedStyle(document.querySelector('.sa-icon.sa-success .sa-tip')!).backgroundColor).toBe('rgb(74, 222, 128)');
      expect(getComputedStyle(document.querySelector('.sa-icon.sa-success .sa-fix')!).backgroundColor).toBe('rgb(15, 23, 42)');
      expect(getComputedStyle(document.querySelector('.sa-icon.sa-warning .sa-dot')!).backgroundColor).toBe('rgb(251, 191, 36)');
      expect(getComputedStyle(document.querySelector('.sweet-alert h2')!).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);
      expect(getComputedStyle(document.querySelector('.sweet-alert p')!).backgroundColor).toMatch(/transparent|rgba\(0,\s*0,\s*0,\s*0\)/);

      // 2) Modal stacking: .card/.card-body have no backdrop-filter/transform trapping child modals,
      // and opening a nested .modal.show hoists it directly under body above .modal-backdrop
      const attCard = document.getElementById('attCard')!;
      expect(getComputedStyle(attCard).getPropertyValue('backdrop-filter')).toMatch(/^(none|)$/);
      expect(css).toContain('z-index: 1060 !important;');
      expect(css).toContain('padding-top: 72px !important;');
      const modal = document.getElementById('attDetailModal')!;
      modal.classList.add('show');
      modal.style.display = 'block';
      await new Promise((r) => setTimeout(r, 20));
      expect(modal.parentElement).toBe(document.body);

      // 3) Credits Distribution stacks vertically without horizontal flex displacement on the table
      const creditsBody = document.getElementById('creditsBody')!;
      const creditsRow = document.getElementById('creditsRow')!;
      expect(getComputedStyle(creditsBody).display).toBe('block');
      expect(getComputedStyle(creditsRow).flexDirection).toBe('column');
      expect(getComputedStyle(document.getElementById('creditsTableWrap')!).width).toBe('100%');

      // 4) ECS cream / ivory / gradient banner turns to dark slate in Dark Mode
      const ecsBanner = document.getElementById('ecsBanner')!;
      const ecsGrad = document.getElementById('ecsGradientBanner')!;
      expect(ecsBanner.getAttribute('data-vtop-dark-surface')).toBe('banner');
      expect(ecsGrad.getAttribute('data-vtop-dark-surface')).toBe('banner');
      expect(css).toContain('rgba(30, 41, 59, 0.85)');

      // 5) Timetable registration status cell wraps instead of clipping
      const statusCell = document.querySelector('table.tt-table tbody td:last-child')!;
      const statusSpan = statusCell.querySelector('span')!;
      expect(getComputedStyle(statusCell).whiteSpace).toBe('normal');
      expect(getComputedStyle(statusSpan).whiteSpace).toBe('normal');
      expect(getComputedStyle(statusSpan).overflowWrap).toBe('break-word');

      // 6) Processing / loading overlays render obsidian dark in Dark Mode and clean white in Light Mode
      const blockMsg = document.querySelector('.blockUI.blockMsg')!;
      const dtProc = document.querySelector('.dataTables_processing')!;
      const customProc = document.getElementById('customProcOverlay')!;
      expect(getComputedStyle(blockMsg).color).toBe('rgb(226, 232, 240)');
      expect(getComputedStyle(dtProc).color).toBe('rgb(226, 232, 240)');
      expect(customProc.getAttribute('data-vtop-dark-surface')).toBe('loader');
      expect(css).toContain('.blockUI.blockMsg');
      expect(css).toContain('.dataTables_processing');

      applyDarkMode(document, false);
      expect(getComputedStyle(dtProc).backgroundColor).toBe('rgb(255, 255, 255)');
      expect(document.querySelector('[data-vtop-dark-surface]')).toBeNull();
    } finally {
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('prevents .bootstrap3-iso float/flex .row collapse on CREDITS DISTRIBUTION and excludes its form#studentGradeView from CGPA Calc', async () => {
    document.head.innerHTML = '';
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="core-container">
        <div id="b3wrapper">
          <div id="page-wrapper" class="bootstrap3-iso">
            <div class="box box-info">
              <div class="box-header"><h3 class="box-title">CREDITS DISTRIBUTION</h3></div>
              <div class="box-body" id="outerBoxBody">
                <form id="studentGradeView">
                  <div class="col-md-12">
                    <div id="creditsParentDiv">
                      <div style="float: left;">Category Header</div>
                      <div class="row" id="bs3CreditsRow">
                        <div class="col-md-12" id="bs3ColOuter">
                          <div class="col-md-12" id="bs3ColInner">
                            <div class="box-body table-responsive" id="bs3NestedTableBox">
                              <table class="table table-hover table-bordered" id="bs3CreditsTable">
                                <thead><tr><th>Distribution Type</th><th>Credits Required</th><th>Earned</th></tr></thead>
                                <tbody><tr><td>Foundation Core</td><td>40</td><td>24</td></tr></tbody>
                              </table>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    try {
      for (const darkEnabled of [true, false]) {
        applyDarkMode(document, darkEnabled);
        ensureBaseLayoutFix(document);
        const css =
          document.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';

        expect(css).toContain('.bootstrap3-iso .row');
        expect(css).toContain('clear: both !important;');
        expect(css).toContain('#page-wrapper.bootstrap3-iso .col-md-12');

        const row = document.getElementById('bs3CreditsRow')!;
        const colOuter = document.getElementById('bs3ColOuter')!;
        const form = document.getElementById('studentGradeView')!;
        const nestedTableBox = document.getElementById('bs3NestedTableBox')!;
        const creditsTable = document.getElementById('bs3CreditsTable')!;

        expect(getComputedStyle(row).display).toBe('block');
        expect(getComputedStyle(row).clear).toBe('both');
        expect(getComputedStyle(row).width).toBe('100%');
        expect(getComputedStyle(colOuter).width).toBe('100%');
        expect(getComputedStyle(form).display).toBe('flow-root');
        expect(getComputedStyle(nestedTableBox).boxShadow).toBe('none');
        expect(getComputedStyle(nestedTableBox).width).toBe('100%');
        expect(getComputedStyle(creditsTable).width).toBe('100%');
      }

      // CREDITS DISTRIBUTION reuses form#studentGradeView but MUST NOT trigger CGPA calculator
      expect(vitapAdapter.detectPage(document)).toBe('dashboard');
      const ctx = new ContentScriptContext('test-credits-dist-bs3');
      const cgpaHandle = await mountCgpaCalcUi(ctx, document, DEFAULT_SETTINGS);
      expect(cgpaHandle).toBeNull();
      expect(document.querySelector('vtop-helper-cgpa-calc')).toBeNull();
      ctx.notifyInvalidated();
    } finally {
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });
});

describe('privacy mode foundation', () => {
  it('masks sensitive academic figures and optionally identity, clearing cleanly when disabled', () => {
    const doc = makeDoc(`
      <html>
        <head></head>
        <body>
          <span class="mark-val">48/50</span>
          <span class="grade-val">S</span>
          <span class="cgpa-val">9.42</span>
          <span class="reg-no">22BCE0000</span>
        </body>
      </html>
    `);
    const adapter = createVitapAdapter(PRIVACY_SELECTORS);

    applyPrivacyMode(
      doc,
      { enabled: true, peek: false, includeIdentity: false },
      adapter,
    );
    expect(doc.documentElement.dataset.vtopPrivacy).toBe('true');
    expect(doc.documentElement.dataset.vtopPrivacyPeek).toBe('false');
    expect(doc.querySelectorAll('[data-vtop-privacy-mask="true"]')).toHaveLength(3);
    expect(doc.querySelector('.reg-no')?.getAttribute('data-vtop-privacy-mask')).toBeNull();

    // Click does NOT reveal when peek is disabled.
    const markEl = doc.querySelector('.mark-val') as HTMLElement;
    markEl.click();
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBeNull();

    // Enabling identity masking adds the reg-no element.
    applyPrivacyMode(
      doc,
      { enabled: true, peek: true, includeIdentity: true },
      adapter,
    );
    expect(doc.documentElement.dataset.vtopPrivacyPeek).toBe('true');
    expect(doc.querySelectorAll('[data-vtop-privacy-mask="true"]')).toHaveLength(4);

    // Clicking reveals and toggles off when peek is explicitly enabled.
    markEl.click();
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    markEl.click();
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBeNull();

    // Early attribute updates do not wipe existing element masks.
    applyEarlyPrivacyAttributes(doc, true, false);
    expect(doc.querySelectorAll('[data-vtop-privacy-mask="true"]')).toHaveLength(4);

    // Disabling strips all privacy attributes cleanly.
    applyPrivacyMode(
      doc,
      { enabled: false, peek: true, includeIdentity: true },
      adapter,
    );
    expect(doc.documentElement.dataset.vtopPrivacy).toBeUndefined();
    expect(doc.documentElement.dataset.vtopPrivacyPeek).toBeUndefined();
    expect(doc.querySelectorAll('[data-vtop-privacy-mask="true"]')).toHaveLength(0);
  });

  it('masks string values for Shadow DOM components only when enabled', () => {
    expect(maskSensitiveValue('9.42', false)).toBe('9.42');
    expect(maskSensitiveValue('9.42', true)).toBe('••••');
  });

  it('injects a per-item clickable eye toggle beside each sensitive value without affecting siblings and unwraps cleanly on disable', () => {
    const doc = makeDoc(`
      <html>
        <head></head>
        <body>
          <span class="mark-val"><output>48/50</output></span>
          <span class="grade-val">S</span>
          <span class="cgpa-val">9.42</span>
          <span class="empty-val mark-val"></span>
          <span class="reg-no">22BCE0000</span>
        </body>
      </html>
    `);
    const adapter = createVitapAdapter(PRIVACY_SELECTORS);

    // privacyPeek is false globally, yet per-item eye buttons still reveal only their own item.
    applyPrivacyMode(
      doc,
      { enabled: true, peek: false, includeIdentity: false },
      adapter,
    );

    const markEl = doc.querySelector('.mark-val:not(.empty-val)') as HTMLElement;
    const gradeEl = doc.querySelector('.grade-val') as HTMLElement;
    const emptyEl = doc.querySelector('.empty-val') as HTMLElement;

    expect(markEl.getAttribute('data-vtop-privacy-wrapped')).toBe('true');
    expect(markEl.querySelector('[data-vtop-privacy-content="true"]')?.textContent).toBe('48/50');
    expect(emptyEl.querySelector('[data-vtop-privacy-eye="true"]')).toBeNull();

    const markEye = markEl.querySelector('[data-vtop-privacy-eye="true"]') as HTMLButtonElement;
    const gradeEye = gradeEl.querySelector('[data-vtop-privacy-eye="true"]') as HTMLButtonElement;
    expect(markEye).not.toBeNull();
    expect(gradeEye).not.toBeNull();
    expect(markEye.getAttribute('aria-pressed')).toBe('false');

    // Click eye button for markEl ONLY -> reveals markEl, leaves gradeEl masked and global privacy ON
    markEye.click();
    expect(doc.documentElement.dataset.vtopPrivacy).toBe('true');
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(markEye.getAttribute('aria-pressed')).toBe('true');
    expect(gradeEl.getAttribute('data-vtop-privacy-peeked')).toBeNull();

    // Re-running applyPrivacyMode preserves per-item revealed state and does not duplicate eye buttons
    applyPrivacyMode(
      doc,
      { enabled: true, peek: false, includeIdentity: false },
      adapter,
    );
    expect(markEl.querySelectorAll('[data-vtop-privacy-eye="true"]')).toHaveLength(1);
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBe('true');

    // Click again re-hides markEl
    markEye.click();
    expect(markEl.getAttribute('data-vtop-privacy-peeked')).toBeNull();
    expect(markEye.getAttribute('aria-pressed')).toBe('false');

    // Disabling Privacy Mode cleanly unwraps nodes and removes eye buttons
    applyPrivacyMode(
      doc,
      { enabled: false, peek: false, includeIdentity: false },
      adapter,
    );
    expect(doc.querySelectorAll('[data-vtop-privacy-eye="true"]')).toHaveLength(0);
    expect(doc.querySelectorAll('[data-vtop-privacy-wrapped="true"]')).toHaveLength(0);
    expect(markEl.querySelector('output')?.textContent).toBe('48/50');
  });

  it('injects ONE row-level eye toggle in a dedicated Marks column + Show All/Hide All toggle and keeps Grade History row toggles cleanly synced', () => {
    const marksDoc = makeDoc(marksHtml);
    applyPrivacyMode(
      marksDoc,
      { enabled: true, peek: false, includeIdentity: false },
      vitapAdapter,
    );

    // Each nested marks table gets a matching <th> in header row and <td> after Remark per assessment row
    const nestedHeaders = marksDoc.querySelectorAll(
      '#studentMarkView .tableHeader-level1',
    );
    expect(nestedHeaders).toHaveLength(2);
    for (const hdr of nestedHeaders) {
      expect(hdr.lastElementChild?.tagName).toBe('TH');
      expect(
        hdr.lastElementChild?.getAttribute('data-vtop-privacy-col'),
      ).toBe('true');
    }

    const markEyes = marksDoc.querySelectorAll('[data-vtop-privacy-eye="true"]');
    expect(markEyes).toHaveLength(3);

    const rows = marksDoc.querySelectorAll('#studentMarkView .tableContent-level1');
    const row1Weightage = rows[0]?.querySelector('td:nth-child(7)') as HTMLElement;
    const row1EyeCol = rows[0]?.lastElementChild as HTMLElement;
    expect(row1Weightage.querySelector('[data-vtop-privacy-eye="true"]')).toBeNull();
    expect(row1EyeCol.tagName).toBe('TD');
    expect(row1EyeCol.getAttribute('data-vtop-privacy-col')).toBe('true');
    expect(row1EyeCol.querySelector('[data-vtop-privacy-eye="true"]')).not.toBeNull();

    // Clicking row 1's dedicated eye toggles BOTH Scored Mark & Weightage Mark in row 1 only
    const row1Scored = rows[0]?.querySelector('td:nth-child(6)') as HTMLElement;
    const row2Scored = rows[1]?.querySelector('td:nth-child(6)') as HTMLElement;
    (markEyes[0] as HTMLButtonElement).click();
    expect(row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(row1Weightage.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(row2Scored.getAttribute('data-vtop-privacy-peeked')).toBeNull();

    // Show All / Hide All toolbar appears above Course Mode area and stays synced with row eyes
    const toggleAllBtn = marksDoc.querySelector(
      '#studentMarkView [data-vtop-privacy-toggle-all="true"]',
    ) as HTMLButtonElement;
    expect(toggleAllBtn).not.toBeNull();
    expect(toggleAllBtn.textContent).toBe('Show All');

    // Click remaining two row eyes manually -> Show All flips automatically to Hide All
    (markEyes[1] as HTMLButtonElement).click();
    (markEyes[2] as HTMLButtonElement).click();
    expect(toggleAllBtn.textContent).toBe('Hide All');

    // Click Hide All -> hides ALL rows and flips back to Show All
    toggleAllBtn.click();
    expect(toggleAllBtn.textContent).toBe('Show All');
    expect(row1Scored.getAttribute('data-vtop-privacy-peeked')).toBeNull();
    expect(row2Scored.getAttribute('data-vtop-privacy-peeked')).toBeNull();
    expect(markEyes[0]?.getAttribute('aria-pressed')).toBe('false');

    // Click Show All -> reveals ALL rows and sets all row eyes aria-pressed="true"
    toggleAllBtn.click();
    expect(toggleAllBtn.textContent).toBe('Hide All');
    expect(row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(row2Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(markEyes[2]?.getAttribute('aria-pressed')).toBe('true');

    // Disabling Privacy Mode cleanly removes dedicated columns, eyes, course toggles, and Show All toolbar
    applyPrivacyMode(
      marksDoc,
      { enabled: false, peek: false, includeIdentity: false },
      vitapAdapter,
    );
    expect(marksDoc.querySelectorAll('[data-vtop-privacy-col="true"]')).toHaveLength(0);
    expect(marksDoc.querySelectorAll('[data-vtop-privacy-course-toggle="true"]')).toHaveLength(0);
    expect(marksDoc.querySelectorAll('[data-vtop-privacy-toolbar="true"]')).toHaveLength(0);
    expect(marksDoc.querySelectorAll('[data-vtop-privacy-eye="true"]')).toHaveLength(0);

    // Per-course Show All / Hide All toggles + capture-phase Show All work even when early attributes ran first or native form stops propagation
    const marksDoc2 = makeDoc(marksHtml);
    applyEarlyPrivacyAttributes(marksDoc2, true, false);
    applyPrivacyMode(
      marksDoc2,
      { enabled: true, peek: false, includeIdentity: false },
      vitapAdapter,
    );
    const markForm2 = marksDoc2.querySelector('#studentMarkView')!;
    markForm2.addEventListener('click', (e) => e.stopPropagation());

    const courseToggles = marksDoc2.querySelectorAll(
      '#studentMarkView [data-vtop-privacy-course-toggle="true"]',
    );
    expect(courseToggles).toHaveLength(2);
    const course1Toggle = courseToggles[0] as HTMLButtonElement;
    const course2Toggle = courseToggles[1] as HTMLButtonElement;
    const globalToggle2 = marksDoc2.querySelector(
      '#studentMarkView [data-vtop-privacy-toggle-all="true"]',
    ) as HTMLButtonElement;

    const rows2 = marksDoc2.querySelectorAll('#studentMarkView .tableContent-level1');
    const c1Row1Scored = rows2[0]?.querySelector('td:nth-child(6)') as HTMLElement;
    const c1Row2Scored = rows2[1]?.querySelector('td:nth-child(6)') as HTMLElement;
    const c2Row1Scored = rows2[2]?.querySelector('td:nth-child(6)') as HTMLElement;

    // Click Course 1 Show All -> reveals ONLY Course 1 rows
    course1Toggle.click();
    expect(course1Toggle.textContent).toBe('Hide All');
    expect(course2Toggle.textContent).toBe('Show All');
    expect(globalToggle2.textContent).toBe('Show All');
    expect(c1Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(c1Row2Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(c2Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBeNull();

    // Click Course 2 Show All -> reveals Course 2 AND auto-syncs global button to Hide All
    course2Toggle.click();
    expect(course2Toggle.textContent).toBe('Hide All');
    expect(c2Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(globalToggle2.textContent).toBe('Hide All');

    // Click Course 1 Hide All -> hides Course 1 ONLY, keeps Course 2 revealed, flips global to Show All
    course1Toggle.click();
    expect(course1Toggle.textContent).toBe('Show All');
    expect(c1Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBeNull();
    expect(c2Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(course2Toggle.textContent).toBe('Hide All');
    expect(globalToggle2.textContent).toBe('Show All');

    // Click Global Show All -> reveals everything and sets both course toggles to Hide All
    globalToggle2.click();
    expect(globalToggle2.textContent).toBe('Hide All');
    expect(course1Toggle.textContent).toBe('Hide All');
    expect(course2Toggle.textContent).toBe('Hide All');
    expect(c1Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(c2Row1Scored.getAttribute('data-vtop-privacy-peeked')).toBe('true');

    const gradeDoc = makeDoc(gradeHistoryHtml);
    applyPrivacyMode(
      gradeDoc,
      { enabled: true, peek: false, includeIdentity: false },
      vitapAdapter,
    );

    // 12 Effective Grades rows + 1 detail row + 1 CGPA Details summary row = 14 row-level eye buttons
    expect(
      gradeDoc.querySelectorAll('[data-vtop-privacy-eye="true"]'),
    ).toHaveLength(14);

    // Clicking the CGPA summary row's eye reveals Credits & CGPA together
    const cgpaRow = gradeDoc.querySelector('#studentGradeView .box table.table tbody tr') as HTMLElement;
    const cgpaEye = cgpaRow.querySelector('[data-vtop-privacy-eye="true"]') as HTMLButtonElement;
    expect(cgpaEye).not.toBeNull();
    cgpaEye.click();
    const cgpaCells = cgpaRow.querySelectorAll('td');
    expect(cgpaCells[0]?.getAttribute('data-vtop-privacy-peeked')).toBe('true');
    expect(cgpaCells[2]?.getAttribute('data-vtop-privacy-peeked')).toBe('true');

    // SVG eye buttons keep cell textContent clean so grade-history parser still pulls 7.53 CGPA!
    const parsed = parseGradeHistory(gradeDoc);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.cgpa).toBe(7.53);
      expect(parsed.data.gradedCredits).toBe(40);
    }
  });

  it('keeps Grade History privacy masks idempotent without triggering a MutationObserver loop', async () => {
    vi.useFakeTimers();
    try {
      const gradeDoc = makeDoc(gradeHistoryHtml);
      let routeCalls = 0;

      const router = startVtopRouter({
        doc: gradeDoc,
        adapter: vitapAdapter,
        debounceMs: 30,
        onRouteChange: () => {
          routeCalls += 1;
          applyPrivacyMode(
            gradeDoc,
            { enabled: true, peek: false, includeIdentity: false },
            vitapAdapter,
          );
        },
      });

      expect(routeCalls).toBe(1);
      await vi.advanceTimersByTimeAsync(300);
      expect(routeCalls).toBe(1);

      const cgpaCell = gradeDoc.querySelector(
        '#studentGradeView .box table.table tbody tr td',
      ) as HTMLElement;
      const contentBefore = cgpaCell.querySelector('[data-vtop-privacy-content="true"]');
      const cgpaEye = gradeDoc.querySelector(
        '#studentGradeView .box table.table tbody tr [data-vtop-privacy-eye="true"]',
      ) as HTMLButtonElement;
      cgpaEye.click();
      expect(cgpaCell.getAttribute('data-vtop-privacy-peeked')).toBe('true');

      // Re-evaluating privacy mode preserves the existing content node and peeked state cleanly.
      applyPrivacyMode(
        gradeDoc,
        { enabled: true, peek: false, includeIdentity: false },
        vitapAdapter,
      );
      await vi.advanceTimersByTimeAsync(300);
      expect(routeCalls).toBe(1);
      expect(cgpaCell.querySelector('[data-vtop-privacy-content="true"]')).toBe(
        contentBefore,
      );
      expect(cgpaCell.getAttribute('data-vtop-privacy-peeked')).toBe('true');

      // Toggling privacy off inside router.suppress must not spuriously re-trigger routes either.
      router.suppress(() => {
        applyPrivacyMode(
          gradeDoc,
          { enabled: false, peek: false, includeIdentity: false },
          vitapAdapter,
        );
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(routeCalls).toBe(1);

      router.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces Light Mode parity on Outing pages (no forced dark when OFF), tags data-vh-weekend-table cleanly without empty form card, and styles login reCAPTCHA/addons/autofill', async () => {
    vi.useFakeTimers();
    try {
      delete document.documentElement.dataset.vhSidebarHover;
      document.head.innerHTML = '';
      document.body.innerHTML = `
        <form id="logoutForm1" action="/vtop/logout"></form>
        <div id="core-container">
          <div id="b5-pagewrapper">
            <h3>Weekend Outing Request</h3>
            <form id="emptyFosteredForm" action="/vtop/weekend"></form>
            <form id="weekendOutingForm">
              <table id="weekendTable">
                <tbody>
                  <tr>
                    <td>Choose place of visit*</td>
                    <td><select name="place"><option>Vijayawada</option></select></td>
                  </tr>
                  <tr>
                    <td>Date*</td>
                    <td><br /><input type="date" name="date" /></td>
                  </tr>
                  <tr>
                    <td>Choose Time:*</td>
                    <td><input type="text" name="time" value="10:00 AM" /></td>
                  </tr>
                  <tr>
                    <td></td>
                    <td><button type="submit">SUBMIT</button></td>
                  </tr>
                </tbody>
              </table>
            </form>
            <div class="ls-wrap">
              <div class="ls-grid"></div>
            </div>
          </div>
        </div>
      `;

      let routeCalls = 0;
      const router = startVtopRouter({
        doc: document,
        adapter: vitapAdapter,
        debounceMs: 30,
        onRouteChange: () => {
          routeCalls += 1;
          applyDarkMode(document, false);
        },
      });

      expect(routeCalls).toBe(1);
      applyDarkMode(document, false);
      await vi.advanceTimersByTimeAsync(200);
      expect(routeCalls).toBe(1);

      expect(document.documentElement.dataset.vtopDark).toBeUndefined();
      const emptyForm = document.querySelector('#emptyFosteredForm') as HTMLElement;
      const weekendForm = document.querySelector('#weekendOutingForm') as HTMLElement;
      const weekendTable = document.querySelector('#weekendTable') as HTMLElement;
      const logoutForm = document.querySelector('#logoutForm1') as HTMLElement;
      const pageWrapper = document.querySelector('#b5-pagewrapper') as HTMLElement;
      const coreContainer = document.querySelector('#core-container') as HTMLElement;

      expect(emptyForm.getAttribute('data-vh-weekend-table')).toBeNull();
      expect(emptyForm.getAttribute('data-vh-weekend-shell')).toBe('true');
      expect(weekendForm.getAttribute('data-vh-weekend-shell')).toBe('true');
      expect(weekendTable.getAttribute('data-vh-weekend-table')).toBe('true');
      expect(logoutForm.getAttribute('data-vh-weekend-table')).toBeNull();
      expect(pageWrapper.getAttribute('data-vh-outing-surface')).toBe('true');
      expect(coreContainer.getAttribute('data-vh-outing-surface')).toBe('true');

      const darkStyleCss =
        document.querySelector('style[data-vtop-helper-style="dark"]')?.textContent ?? '';
      // Light mode defaults come first for Outing & Weekend Outing table card; empty/shell forms get zero card styling
      expect(darkStyleCss).toContain('#f8fafc');
      expect(darkStyleCss).toContain('#0f172a');
      expect(darkStyleCss).toContain('[data-vh-weekend-shell="true"]');
      expect(darkStyleCss).toContain('[data-vh-weekend-table="true"]');
      expect(darkStyleCss).toContain('[data-vh-weekend-table="true"] td br');
      expect(darkStyleCss).toContain('html[data-vtop-dark="true"] .ls-wrap');
      expect(darkStyleCss).toContain('html[data-vtop-dark="true"] [data-vh-outing-surface="true"]');
      expect(darkStyleCss).toContain('html[data-vtop-dark="true"] body #core-container table[data-vh-weekend-table="true"]');
      expect(darkStyleCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
      expect(darkStyleCss).toContain('max-width: 780px');

      // Enabling Dark Mode must NOT stamp data-vtop-dark-surface="cell" on <td> inside Weekend Outing table
      const weekendTd = weekendTable.querySelector('td') as HTMLElement;
      weekendTd.style.backgroundColor = 'rgb(240, 240, 240)';
      applyDarkMode(document, true);
      expect(weekendTd.getAttribute('data-vtop-dark-surface')).toBeNull();

      // Login page Dark Mode: separate :-webkit-autofill and :autofill rule blocks, zero :-moz-autofill
      expect(darkStyleCss).toContain('.input-group-text');
      expect(darkStyleCss).toContain('.input-group-addon');
      expect(darkStyleCss).not.toContain(':-moz-autofill');
      expect(darkStyleCss).toMatch(
        /html\[data-vtop-dark="true"\] input:-webkit-autofill[^{]*\{[^}]*box-shadow:\s*0 0 0 1000px #0f172a inset !important;[^}]*background-color:\s*#0f172a !important;[^}]*background-image:\s*none !important;[^}]*-webkit-text-fill-color:\s*#f1f5f9 !important;[^}]*color:\s*#f1f5f9 !important;[^}]*caret-color:\s*#f1f5f9 !important;[^}]*transition:\s*background-color 99999s ease-in-out 0s;/,
      );
      expect(darkStyleCss).toMatch(
        /html\[data-vtop-dark="true"\] input:autofill[^{]*\{[^}]*box-shadow:\s*0 0 0 1000px #0f172a inset !important;[^}]*background-color:\s*#0f172a !important;[^}]*background-image:\s*none !important;[^}]*-webkit-text-fill-color:\s*#f1f5f9 !important;[^}]*color:\s*#f1f5f9 !important;[^}]*caret-color:\s*#f1f5f9 !important;[^}]*transition:\s*background-color 99999s ease-in-out 0s;/,
      );

      // Login page CAPTCHA: .g-recaptcha, .grecaptcha-badge & iframe reCAPTCHA containment scoped strictly to reCAPTCHA, #captchaBlock img protected
      expect(darkStyleCss).toContain('.card:has(.g-recaptcha)');
      expect(darkStyleCss).toContain('.card:has(iframe[src*="recaptcha" i])');
      expect(darkStyleCss).toContain('.card-body:has(.g-recaptcha)');
      expect(darkStyleCss).toContain('.g-recaptcha');
      expect(darkStyleCss).toContain('.grecaptcha-badge');
      expect(darkStyleCss).toContain('iframe[src*="recaptcha" i]');
      expect(darkStyleCss).toContain('iframe[title*="recaptcha" i]');
      expect(darkStyleCss).toContain('[data-vh-hidden-recaptcha="true"]');
      expect(darkStyleCss).toContain('visibility: hidden !important;');
      expect(darkStyleCss).toContain('width: min(304px, 100%) !important;');
      expect(darkStyleCss).toContain('container-type: inline-size;');
      expect(darkStyleCss).toContain('@container (max-width: 310px)');
      expect(darkStyleCss).not.toMatch(/#captchaBlock,\s*\.g-recaptcha/);
      expect(darkStyleCss).toContain('#captchaBlock img');
      expect(darkStyleCss).toContain('img[alt*="captcha" i]');
      expect(darkStyleCss).toContain('img[src^="data:image"]');
      expect(darkStyleCss).toContain('.form-control:not(img)');
      expect(darkStyleCss).toContain('display: inline-block !important;');
      expect(darkStyleCss).toContain('background: transparent !important;');

      // Sanitizer leaves #captchaBlock and its <img> untouched in Dark Mode
      const captchaBlock = document.createElement('div');
      captchaBlock.id = 'captchaBlock';
      captchaBlock.style.backgroundColor = 'rgb(255, 255, 255)';
      const captchaImg = document.createElement('img');
      captchaImg.className = 'form-control img-fluid bg-light';
      captchaImg.alt = 'vtopCaptcha';
      captchaImg.src = 'data:image/png;base64,AAA';
      captchaBlock.appendChild(captchaImg);
      pageWrapper.appendChild(captchaBlock);
      applyDarkMode(document, true);
      expect(captchaBlock.getAttribute('data-vtop-dark-surface')).toBeNull();
      expect(captchaImg.getAttribute('data-vtop-dark-surface')).toBeNull();
      captchaBlock.remove();

      // Registered Courses table (.tt-table) uncramping styles work in BOTH Light & Dark modes,
      // align every th & td column dead-straight, and use clean dot typography instead of boxy status pills
      expect(darkStyleCss).toContain('table.tt-table');
      expect(darkStyleCss).toContain('padding: 12px 14px');
      expect(darkStyleCss).toContain('min-width: 240px');
      expect(darkStyleCss).toContain('min-width: 190px');
      expect(darkStyleCss).toContain('white-space: nowrap');
      expect(darkStyleCss).toContain('table.tt-table :is(th, td):last-child');
      expect(darkStyleCss).toContain('table.tt-table td:last-child > :is(span, font)::before');
      expect(darkStyleCss).toContain('#16a34a');
      expect(darkStyleCss).toContain('#dc2626');
      expect(darkStyleCss).toContain('#34d399');
      expect(darkStyleCss).not.toContain('td:last-child > :is(span, font) {\n  display: inline-block !important;\n  padding: 3px 10px');

      // Navigating away / replacing table content strips outing tags cleanly
      weekendTable.textContent = 'Regular Table';
      applyDarkMode(document, false);
      expect(weekendTable.getAttribute('data-vh-weekend-table')).toBeNull();
      expect(weekendForm.getAttribute('data-vh-weekend-shell')).toBeNull();
      expect(emptyForm.getAttribute('data-vh-weekend-shell')).toBeNull();

      pageWrapper.innerHTML = '<div>Regular Page</div>';
      applyDarkMode(document, false);
      expect(pageWrapper.getAttribute('data-vh-outing-surface')).toBeNull();
      expect(coreContainer.getAttribute('data-vh-outing-surface')).toBeNull();
      expect(document.querySelector('[data-vh-weekend-table]')).toBeNull();

      router.stop();
    } finally {
      stopDarkModeObservers(document);
      vi.useRealTimers();
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });

  it('retains closed hoisted modals on the same page, removes orphaned hoisted modals on navigation (#10), scopes findWeekendOutingTable to headings (#11), syncs single-cell Marks clicks with row eyes (#27), keeps early paint slim (#13), skips direct nav hover (#15), and detects narrow-viewport avatars (#32)', () => {
    try {
      // #10: Closed hoisted modal stays in body on same page (re-openable), then removes on navigation
      document.head.innerHTML = '';
      document.body.innerHTML = `
        <div id="core-container">
          <div id="page-wrapper">
            <div class="card" id="attCard">
              <div class="modal show" id="attDetailModal" style="display: block;">Details</div>
            </div>
          </div>
        </div>
      `;
      applyDarkMode(document, true);
      const modal = document.getElementById('attDetailModal') as HTMLElement;
      expect(modal.parentElement).toBe(document.body);
      expect(modal.getAttribute('data-vh-hoisted-modal')).toBe('true');

      // Close modal while staying on same page -> still preserved in body for re-open
      modal.classList.remove('show');
      modal.style.display = 'none';
      applyDarkMode(document, true);
      expect(document.getElementById('attDetailModal')).toBe(modal);

      // Navigate away (replace #page-wrapper contents) -> closed hoisted modal is removed
      document.getElementById('page-wrapper')!.innerHTML = '<div>Next Page</div>';
      applyDarkMode(document, true);
      expect(document.getElementById('attDetailModal')).toBeNull();

      // #11: findWeekendOutingTable ignores notice paragraph text mentioning "weekend outing" unless heading matches
      const noticePage = document.createElement('div');
      noticePage.innerHTML = `
        <p>Please complete your weekend outing approval before leaving hostel.</p>
        <table><tbody><tr><td>Remark</td><td><input type="text" /></td></tr></tbody></table>
      `;
      expect(findWeekendOutingTable(noticePage)).toBeNull();

      const headingPage = document.createElement('div');
      headingPage.innerHTML = `
        <h3>Weekend Outing Request</h3>
        <table id="wkTbl"><tbody><tr><td>Out Time</td><td><select><option>10:00</option></select></td></tr></tbody></table>
      `;
      expect(findWeekendOutingTable(headingPage)?.id).toBe('wkTbl');

      // #27: Single-cell click-to-peek in Marks keeps row eye unrevealed until ALL masked cells in that row are peeked
      const marksDoc = makeDoc(marksHtml);
      applyPrivacyMode(
        marksDoc,
        { enabled: true, peek: true, includeIdentity: false },
        vitapAdapter,
      );
      const row1 = marksDoc.querySelector('#studentMarkView .tableContent-level1') as HTMLElement;
      const scoredCell = row1.querySelector('td:nth-child(6)') as HTMLElement;
      const weightCell = row1.querySelector('td:nth-child(7)') as HTMLElement;
      const rowEye = row1.querySelector('[data-vtop-privacy-eye="true"]') as HTMLButtonElement;

      scoredCell.click();
      expect(scoredCell.getAttribute('data-vtop-privacy-peeked')).toBe('true');
      expect(weightCell.getAttribute('data-vtop-privacy-peeked')).toBeNull();
      expect(rowEye.getAttribute('aria-pressed')).toBe('false');

      weightCell.click();
      expect(rowEye.getAttribute('aria-pressed')).toBe('true');

      scoredCell.click();
      expect(rowEye.getAttribute('aria-pressed')).toBe('false');

      // #13: Early paint helper toggles data-vtop-dark without running sanitizer or observer hooks,
      //      and early.content.ts imports applyEarlyDarkMode (not heavy dark-mode index)
      const earlyDoc = makeDoc('<html><head></head><body><div style="background: #fff;">X</div></body></html>');
      applyEarlyDarkMode(earlyDoc, true);
      expect(earlyDoc.documentElement.dataset.vtopDark).toBe('true');
      expect(earlyDoc.querySelector('style[data-vtop-helper-style="dark"]')).not.toBeNull();
      expect(earlyDoc.querySelector('[data-vtop-dark-surface]')).toBeNull();
      expect(earlyDoc.documentElement.hasAttribute('data-vh-sidebar-hover')).toBe(false);
      expect(earlyEntryRaw).toContain('applyEarlyDarkMode');
      expect(earlyEntryRaw).not.toContain("from '../features/dark-mode'");

      // #15: bindSidebarHover skips direct <a data-url="..."> navigation links
      vi.useFakeTimers();
      try {
        stopDarkModeObservers(document);
        document.body.innerHTML = `
          <div id="sidePanel">
            <div class="btn-toolbar">
              <div class="btn-group-vertical">
                <a id="directNavLink" data-url="academics/common/StudentTimeTable" href="#">Time Table</a>
              </div>
            </div>
          </div>
        `;
        const origMatchMedia = window.matchMedia;
        window.matchMedia = vi.fn().mockImplementation((q: string) => ({
          matches: q.includes('hover: hover'),
          media: q,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })) as unknown as typeof window.matchMedia;

        const stopObs = startDarkModeObservers(document);
        const navLink = document.getElementById('directNavLink') as HTMLElement;
        const clickSpy = vi.fn((e: Event) => e.preventDefault());
        navLink.addEventListener('click', clickSpy);
        navLink.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        vi.advanceTimersByTime(300);
        expect(clickSpy).not.toHaveBeenCalled();

        stopObs();
        window.matchMedia = origMatchMedia;
      } finally {
        vi.useRealTimers();
      }

      // #32: Direct /vtop/users/image/ avatar detection works even on narrow viewports
      const origInnerWidth = window.innerWidth;
      Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true });
      document.body.innerHTML = `
        <nav id="vtopHeader">
          <img id="avatarNarrow" src="/vtop/users/image/?id=25BCE0001" />
        </nav>
      `;
      const narrowImg = document.getElementById('avatarNarrow') as HTMLImageElement;
      narrowImg.getBoundingClientRect = () =>
        ({ left: 10, width: 32, height: 32, top: 10, right: 42, bottom: 42, x: 10, y: 10, toJSON: () => ({}) }) as DOMRect;
      tagAvatar(document);
      expect(narrowImg.getAttribute('data-vh-avatar')).toBe('true');
      Object.defineProperty(window, 'innerWidth', { value: origInnerWidth, configurable: true });
    } finally {
      stopDarkModeObservers(document);
      delete document.documentElement.dataset.vtopDark;
      document.head.innerHTML = '';
      document.body.innerHTML = '';
    }
  });
});
