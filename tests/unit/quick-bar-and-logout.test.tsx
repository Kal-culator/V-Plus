import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { render as preactRender } from 'preact';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { vitapAdapter } from '../../src/adapters/vitap';
import { getSettings, setCachedTimetable } from '../../src/core/storage/client';
import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
} from '../../src/core/storage/schema';
import {
  OPEN_COMMAND_PALETTE_EVENT,
  openCommandPalette,
  startCommandPalette,
} from '../../src/features/command-palette';
import { StandaloneLogout } from '../../src/features/logout';
import { syncNextClassPill } from '../../src/features/next-class';
import {
  QuickBar,
  mountQuickBar,
  resolveQuickBarMountTarget,
} from '../../src/features/quick-bar';
import { cacheParsedTimetable } from '../../src/features/timetable';
import { parseTimetable } from '../../src/parsers/timetable';
import shellHtml from '../fixtures/shell-logged-in.html?raw';
import timetableHtml from '../fixtures/timetable.html?raw';

function loadShellDoc(): Document {
  return new DOMParser().parseFromString(shellHtml, 'text/html');
}

describe('QuickBar and Logout Shadow DOM UI components', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('triggers Timetable, Marks, Grades, Attendance, and Outing (Weekend / General) via vitapAdapter', () => {
    const doc = loadShellDoc();
    const clickSpies = new Map<string, ReturnType<typeof vi.fn>>();
    for (const url of [
      'academics/common/StudentTimeTable',
      'academics/common/StudentCoursePage',
      'examinations/StudentMarkView',
      'examinations/examGradeView/StudentGradeView',
      'academics/common/StudentAttendance',
      'hostel/StudentWeekendOuting',
      'hostel/StudentLeaveSelection',
    ]) {
      const spy = vi.fn();
      clickSpies.set(url, spy);
      let el = doc.querySelector(`#expandedSideBar a.systemMainMenu[data-url="${url}"]`);
      if (!el && url === 'academics/common/StudentCoursePage') {
        const acadMenu = doc.querySelector('#acMenuCollapseHDG0067 .accordion-body');
        el = doc.createElement('a');
        el.className = 'dropdown-item menuFontStyle textColor2 systemMainMenu';
        el.setAttribute('data-url', url);
        el.textContent = 'Course Page';
        acadMenu?.appendChild(el);
      }
      el?.addEventListener('click', spy);
    }

    render(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Timetable' }));
    expect(clickSpies.get('academics/common/StudentTimeTable')).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Course Page' }));
    expect(clickSpies.get('academics/common/StudentCoursePage')).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Marks' }));
    expect(clickSpies.get('examinations/StudentMarkView')).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Grades' }));
    expect(
      clickSpies.get('examinations/examGradeView/StudentGradeView'),
    ).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Attendance' }));
    expect(clickSpies.get('academics/common/StudentAttendance')).toHaveBeenCalledTimes(1);

    // Outing dropdown opens and triggers Weekend / General.
    const outingToggle = screen.getByRole('button', { name: /Outing/i });
    expect(screen.queryByRole('menuitem', { name: 'Weekend' })).toBeNull();
    fireEvent.click(outingToggle);

    const weekendItem = screen.getByRole('menuitem', { name: 'Weekend' });
    fireEvent.click(weekendItem);
    expect(clickSpies.get('hostel/StudentWeekendOuting')).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menuitem', { name: 'Weekend' })).toBeNull();

    fireEvent.click(outingToggle);
    fireEvent.click(screen.getByRole('menuitem', { name: 'General' }));
    expect(clickSpies.get('hostel/StudentLeaveSelection')).toHaveBeenCalledTimes(1);
  });

  it('toggles Dark Mode and Privacy Mode persistently from the top bar', async () => {
    const doc = loadShellDoc();
    render(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Dark Mode/i }));
    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.features.darkMode).toBe(false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Privacy/i }));
    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.features.privacyMode).toBe(true);
    });
  });

  it('triggers VTOP native logout from QuickBar and hides Logout button when logout feature is off', () => {
    const doc = loadShellDoc();
    const logoutBtn = doc.querySelector('#logoutForm1 button[type="submit"]');
    const logoutSpy = vi.fn((e: Event) => e.preventDefault());
    logoutBtn?.addEventListener('click', logoutSpy);

    const { rerender } = render(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
      />,
    );

    const quickLogout = screen.getByRole('button', { name: /Logout/i });
    expect(quickLogout.querySelector('svg')).not.toBeNull();
    fireEvent.click(quickLogout);
    expect(logoutSpy).toHaveBeenCalledTimes(1);

    rerender(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={{
          ...DEFAULT_SETTINGS,
          features: { ...DEFAULT_SETTINGS.features, logout: false },
        }}
      />,
    );
    expect(screen.queryByRole('button', { name: /Logout/i })).toBeNull();
  });

  it('keeps Outing dropdown functional inside a real ShadowRoot using composedPath', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const mountPoint = document.createElement('div');
    shadow.appendChild(mountPoint);

    preactRender(
      <QuickBar doc={document} adapter={vitapAdapter} settings={DEFAULT_SETTINGS} />,
      mountPoint,
    );

    const outingBtn = shadow.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement;
    fireEvent.click(outingBtn);

    await waitFor(() => {
      expect(shadow.querySelector('[role="menuitem"]')).not.toBeNull();
    });

    // Clicking inside ShadowRoot must NOT trigger outside-close.
    const weekendInShadow = shadow.querySelector('[role="menuitem"]') as HTMLButtonElement;
    fireEvent.mouseDown(weekendInShadow);
    expect(shadow.querySelector('[role="menuitem"]')).not.toBeNull();

    // Outside click on document.body closes the dropdown.
    fireEvent.mouseDown(document.body);
    await waitFor(() => {
      expect(shadow.querySelector('[role="menuitem"]')).toBeNull();
    });

    preactRender(null, mountPoint);
    host.remove();
  });

  it('triggers VTOP native logout from StandaloneLogout fallback when QuickBar is disabled', () => {
    const doc = loadShellDoc();
    const logoutBtn = doc.querySelector('#logoutForm1 button[type="submit"]');
    const logoutSpy = vi.fn((e: Event) => e.preventDefault());
    logoutBtn?.addEventListener('click', logoutSpy);

    render(<StandaloneLogout doc={doc} adapter={vitapAdapter} />);
    fireEvent.click(screen.getByRole('button', { name: /Logout/i }));
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it('renders native flat links on the left and icon-only Dark/Privacy, profile, and Logout icon on the right', async () => {
    document.body.innerHTML = '';
    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;
    document.body.style.paddingTop = '61px';

    const ctx = new ContentScriptContext('test-quickbar');
    const handle = await mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS);
    expect(handle).not.toBeNull();

    const barControl = document.querySelector('#vtopHeaderBarControl');
    const host = barControl?.querySelector('vtop-helper-quick-bar');
    const actionsHost = barControl?.querySelector('vtop-helper-nav-actions');
    const logoutHost = barControl?.querySelector('vtop-helper-nav-logout');
    const profileNav = barControl?.querySelector('.navbar-nav.ms-auto');
    expect(host).not.toBeNull();
    expect(actionsHost).not.toBeNull();
    expect(logoutHost).not.toBeNull();

    // Left: flat links first; Right cluster: Dark/Privacy icons -> student profile -> Logout icon
    expect(barControl?.firstElementChild).toBe(host);
    expect(actionsHost?.nextElementSibling).toBe(profileNav);
    expect(profileNav?.nextElementSibling).toBe(logoutHost);
    expect(barControl?.lastElementChild).toBe(logoutHost);

    // Left quick-bar holds Quick Search button first, followed by Course Page right next to Timetable
    const leftButtons = [...(host?.shadowRoot?.querySelectorAll('button') ?? [])];
    expect(leftButtons[0]?.getAttribute('aria-label')).toBe('Quick Search (Ctrl+K)');
    expect(leftButtons[0]?.querySelector('svg')).not.toBeNull();
    expect(leftButtons[0]?.querySelector('.vh-search-label')?.textContent).toBe('Search');
    expect(leftButtons.map((b) => b.textContent?.trim())).toEqual([
      'Search',
      'Timetable',
      'Course Page',
      'Marks',
      'Grades',
      'Attendance',
      'Outing ▾',
    ]);

    // Right actions host holds icon-only Dark Mode and Privacy Mode toggle buttons with tooltips + SVGs
    const actionButtons = [...(actionsHost?.shadowRoot?.querySelectorAll('button') ?? [])];
    expect(actionButtons).toHaveLength(2);
    expect(actionButtons[0]?.getAttribute('aria-label')).toMatch(/Dark Mode/i);
    expect(actionButtons[0]?.getAttribute('title')).toMatch(/Dark Mode/i);
    expect(actionButtons[0]?.querySelector('svg')).not.toBeNull();
    expect(actionButtons[0]?.textContent?.trim()).toBe('');
    expect(actionButtons[1]?.getAttribute('aria-label')).toMatch(/Privacy Mode/i);
    expect(actionButtons[1]?.getAttribute('title')).toMatch(/Privacy Mode/i);
    expect(actionButtons[1]?.querySelector('svg')).not.toBeNull();
    expect(actionButtons[1]?.textContent?.trim()).toBe('');

    // Logout host holds icon-only Logout button with tooltip + SVG
    const logoutBtn = logoutHost?.shadowRoot?.querySelector('button') as HTMLButtonElement;
    expect(logoutBtn).not.toBeNull();
    expect(logoutBtn.getAttribute('aria-label')).toBe('Logout');
    expect(logoutBtn.getAttribute('title')).toBe('Logout');
    expect(logoutBtn.querySelector('svg')).not.toBeNull();
    expect(logoutBtn.textContent?.trim()).toBe('');

    const nativeLogoutSpy = vi.fn((e: Event) => e.preventDefault());
    document
      .querySelector('#logoutForm1 button[type="submit"]')
      ?.addEventListener('click', nativeLogoutSpy);
    logoutBtn.click();
    expect(nativeLogoutSpy).toHaveBeenCalledTimes(1);

    handle?.update({
      ...DEFAULT_SETTINGS,
      features: { ...DEFAULT_SETTINGS.features, logout: false },
    });
    expect(logoutHost?.shadowRoot?.querySelector('button')).toBeNull();

    expect(document.body.style.paddingTop).toBe('61px');
    expect(document.documentElement.dataset.vtopQuickbar).toBeUndefined();

    // Native flat link CSS (no chunky pill borders/glows)
    const shadowCss = host?.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(shadowCss).toContain(':host');
    expect(shadowCss).toContain('background: transparent');
    expect(shadowCss).toContain('border: 0');
    expect(shadowCss).toContain('border-radius: 6px');
    expect(shadowCss).not.toContain('position: fixed');

    const actionsShadowCss = actionsHost?.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(actionsShadowCss).toContain('margin-left: auto');
    expect(actionsShadowCss).not.toContain('margin-left: auto !important');
    expect(actionsShadowCss).not.toContain('all:initial !important');
    expect(actionsShadowCss).not.toContain('all: initial !important');
    expect(actionsShadowCss).toContain('border-radius: 999px');

    const logoutShadowCss = logoutHost?.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(logoutShadowCss).toContain('border-radius: 999px');

    const lightNavCss =
      document.querySelector('style[data-vtop-helper-style="quickbar-nav"]')
        ?.textContent ?? '';
    expect(lightNavCss).toContain('#vtopHeader #quickLinks');
    expect(lightNavCss).toContain('display: none !important');
    expect(lightNavCss).toContain('justify-content: flex-start !important');
    expect(lightNavCss).toContain('vtop-helper-nav-actions');
    expect(lightNavCss).toContain('margin-left: auto !important');
    expect(lightNavCss).toContain('vtop-helper-nav-logout');
    expect(lightNavCss).toContain('flex-wrap: nowrap !important');
    expect(lightNavCss).toContain('strong.mx-auto');

    handle?.unmount();
    ctx.notifyInvalidated();

    // Live VTOP DOM with <div id="quickLinks" class="d-inline-block me-auto"> and <strong class="mx-auto"></strong>:
    // resolveQuickBarMountTarget MUST skip strong.mx-auto and mount quick-bar flush-left as first child of #vtopHeaderBarControl.
    const barWithLiveSpacer = document.querySelector('#vtopHeaderBarControl')!;
    const liveQuickLinks = document.createElement('div');
    liveQuickLinks.id = 'quickLinks';
    liveQuickLinks.className = 'd-inline-block me-auto';
    const liveStrongSpacer = document.createElement('strong');
    liveStrongSpacer.className = 'mx-auto fw-bold text-light bg-danger';
    barWithLiveSpacer.prepend(liveQuickLinks, liveStrongSpacer);

    const liveTarget = resolveQuickBarMountTarget(document);
    expect(liveTarget?.anchor).toBe(barWithLiveSpacer);
    expect(liveTarget?.append).toBe('first');

    const ctxLive = new ContentScriptContext('test-quickbar-live-spacer');
    const handleLive = await mountQuickBar(ctxLive, document, vitapAdapter, DEFAULT_SETTINGS, 'timetable');
    const liveHost = barWithLiveSpacer.querySelector('vtop-helper-quick-bar');
    expect(barWithLiveSpacer.firstElementChild).toBe(liveHost);
    expect(
      liveHost?.shadowRoot?.querySelector('button[aria-current="page"]')?.textContent,
    ).toContain('Timetable');
    handleLive?.unmount();
    ctxLive.notifyInvalidated();
    liveQuickLinks.remove();
    liveStrongSpacer.remove();

    // When native Home/Print icons + populated #quickLinks.d-inline-block exist inside #vtopHeaderBarControl,
    // mountQuickBar MUST anchor after Home/Print (never relative to #quickLinks) as a direct child of #vtopHeaderBarControl.
    const barWithQuickLinks = document.querySelector('#vtopHeaderBarControl')!;
    const homeBtn = document.createElement('button');
    homeBtn.id = 'homeBtn';
    const printBtn = document.createElement('button');
    printBtn.id = 'printBtn';
    const quickLinks = document.createElement('div');
    quickLinks.id = 'quickLinks';
    quickLinks.className = 'd-inline-block';
    const starBtn = document.createElement('button');
    starBtn.textContent = '★ Quick Links';
    quickLinks.appendChild(starBtn);
    barWithQuickLinks.prepend(homeBtn, printBtn, quickLinks);

    const target = resolveQuickBarMountTarget(document);
    expect(target?.anchor).toBe(printBtn);
    expect(target?.append).toBe('after');
    expect(target?.anchor).not.toBe(quickLinks);
    expect(target?.hiddenQuickLinksEl).toBe(quickLinks);

    const ctx2 = new ContentScriptContext('test-quickbar-2');
    const handle2 = await mountQuickBar(ctx2, document, vitapAdapter, DEFAULT_SETTINGS);
    expect(quickLinks.dataset.vtopHelperReplaced).toBe('true');
    const host2 = barWithQuickLinks.querySelector('vtop-helper-quick-bar');
    expect(host2?.parentElement).toBe(barWithQuickLinks);
    expect(printBtn.nextElementSibling).toBe(host2);
    expect(host2?.nextElementSibling).toBe(quickLinks);

    handle2?.unmount();
    expect(quickLinks.dataset.vtopHelperReplaced).toBeUndefined();
    ctx2.notifyInvalidated();
    document.body.innerHTML = '';
    document.body.style.paddingTop = '';
  });

  it('highlights the active VTOP page pill (Marks, Grades on grade-history, Attendance, Outing)', () => {
    const doc = loadShellDoc();
    const { rerender } = render(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
        activePage="grade-history"
      />,
    );

    const gradesBtn = screen.getByRole('button', { name: 'Grades' });
    expect(gradesBtn.getAttribute('aria-current')).toBe('page');
    expect(gradesBtn.classList.contains('is-active')).toBe(true);
    expect(screen.getByRole('button', { name: 'Marks' }).getAttribute('aria-current')).toBeNull();

    rerender(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
        activePage="course-page"
      />,
    );
    const coursePageBtn = screen.getByRole('button', { name: 'Course Page' });
    expect(coursePageBtn.getAttribute('aria-current')).toBe('page');
    expect(coursePageBtn.classList.contains('is-active')).toBe(true);

    rerender(
      <QuickBar
        doc={doc}
        adapter={vitapAdapter}
        settings={DEFAULT_SETTINGS}
        activePage="outing-weekend"
      />,
    );
    const outingBtn = screen.getByRole('button', { name: /Outing/i });
    expect(outingBtn.classList.contains('is-active')).toBe(true);

    // Adapter detects course-page only when Course Page view content is present, not from sidebar links
    const shellOnly = loadShellDoc();
    shellOnly.querySelector('#expandedSideBar a[data-url="academics/common/StudentTimeTable"]')?.setAttribute('data-url', 'academics/common/StudentCoursePage');
    expect(vitapAdapter.detectPage(shellOnly)).toBe('dashboard');
    shellOnly.querySelector('#page-wrapper')!.innerHTML = '<form id="studentCoursePage" action="/vtop/academics/common/StudentCoursePage"></form>';
    expect(vitapAdapter.detectPage(shellOnly)).toBe('course-page');
  });

  it('prevents duplicate mounts when mountQuickBar is invoked concurrently or repeatedly', async () => {
    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;

    const ctx = new ContentScriptContext('test-quickbar-dedupe');
    const handles = await Promise.all([
      mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS),
      mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS),
      mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS),
    ]);

    expect(document.querySelectorAll('vtop-helper-quick-bar')).toHaveLength(1);
    expect(document.querySelectorAll('vtop-helper-nav-actions')).toHaveLength(1);
    expect(document.querySelectorAll('vtop-helper-nav-logout')).toHaveLength(1);

    const freshHandle = await mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS);
    expect(document.querySelectorAll('vtop-helper-quick-bar')).toHaveLength(1);
    expect(document.querySelectorAll('vtop-helper-nav-actions')).toHaveLength(1);
    expect(document.querySelectorAll('vtop-helper-nav-logout')).toHaveLength(1);

    for (const h of handles) {
      h?.unmount();
    }
    freshHandle?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('adapts Outing dropdown and NEXT/NOW pill for Light Mode and mounts NOW pill cleanly inside navbar flow without clipping right controls', async () => {
    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;
    delete document.documentElement.dataset.vtopDark;

    const ttDoc = new DOMParser().parseFromString(timetableHtml, 'text/html');
    const parsedTt = parseTimetable(ttDoc);
    expect(parsedTt.ok).toBe(true);
    if (!parsedTt.ok) return;
    await cacheParsedTimetable(parsedTt.data);

    const lightSettings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      features: { ...DEFAULT_SETTINGS.features, darkMode: false },
    };

    const ctx = new ContentScriptContext('test-quickbar-light-now');
    const handle = await mountQuickBar(
      ctx,
      document,
      vitapAdapter,
      lightSettings,
      'timetable',
    );

    const qbarHost = document.querySelector('vtop-helper-quick-bar');
    const actionsHost = document.querySelector('vtop-helper-nav-actions');
    const logoutHost = document.querySelector('vtop-helper-nav-logout');
    const qbar = qbarHost?.shadowRoot?.querySelector('.vh-qbar') as HTMLElement;
    expect(qbar?.dataset.theme).toBe('light');

    const shadowCss = qbarHost?.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(shadowCss).toContain('.vh-qbar[data-theme="light"] .vh-dropdown-menu');

    // Open Outing dropdown in Light Mode
    const outingBtn = qbarHost?.shadowRoot?.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    outingBtn.click();
    await waitFor(() => {
      expect(
        qbarHost?.shadowRoot?.querySelector('.vh-dropdown-menu'),
      ).not.toBeNull();
    });

    // Tuesday 09:15 -> STS2011 Live Now
    await syncNextClassPill(document, new Date(2026, 11, 8, 9, 15, 0));

    const pill = document.querySelector('#vh-next-class') as HTMLElement;
    expect(pill).not.toBeNull();
    const barControl = document.querySelector('#vtopHeaderBarControl');
    expect(pill.parentElement).toBe(barControl);
    expect(pill.nextElementSibling).toBe(actionsHost);
    expect(logoutHost?.parentElement).toBe(barControl);
    expect(pill.classList.contains('live')).toBe(true);

    // Insights style uses sleek translucent chip without clunky heavy shadow box and includes light-mode pill styling
    const insightsCss = document.querySelector('#vh-insights-style')?.textContent ?? '';
    expect(insightsCss).not.toContain('right: 390px');
    expect(insightsCss).toContain('html:not([data-vtop-dark="true"]) #vh-next-class');

    // Light nav CSS anchors #vh-next-class to the right (margin-left: auto) before nav-actions, leaving left links alone
    // and gating #vh-next-class.show ~ vtop-helper-nav-actions inside @media (min-width: 992px) so hidden #vh-next-class
    // (on weekends or smaller viewports) never drops margin-left: auto from vtop-helper-nav-actions
    const lightNavCss =
      document.querySelector('style[data-vtop-helper-style="quickbar-nav"]')?.textContent ?? '';
    expect(lightNavCss).toContain('@media (min-width: 992px)');
    expect(lightNavCss).toContain('#vtopHeader #vtopHeaderBarControl > #vh-next-class.show');
    expect(lightNavCss).toContain('margin-right: 10px !important');
    expect(lightNavCss).toContain('#vtopHeader #vtopHeaderBarControl > #vh-next-class.show ~ vtop-helper-nav-actions');
    expect(lightNavCss).toContain(':not(#vh-next-class)');

    // Repeating syncNextClassPill when classes end (weekend/Sunday) removes .show/.live cleanly without duplicate nodes
    await syncNextClassPill(document, new Date(2026, 11, 9, 10, 0, 0));
    expect(document.querySelectorAll('#vh-next-class')).toHaveLength(1);
    const pillNow = document.querySelector('#vh-next-class') as HTMLElement;
    expect(pillNow.classList.contains('show')).toBe(true);

    // Clicking NOW pill triggers timetable navigation
    const navSpy = vi
      .spyOn(vitapAdapter, 'triggerNav')
      .mockReturnValue({ ok: true });
    pill.click();
    expect(navSpy).toHaveBeenCalledWith(document, 'timetable');
    navSpy.mockRestore();

    // Session expiry removing #vtopHeader clears .show/.live cleanly without throwing
    document.querySelector('nav#vtopHeader')?.remove();
    await syncNextClassPill(document, new Date(2026, 11, 9, 10, 0, 0));
    expect(pill.classList.contains('show')).toBe(false);
    expect(pill.classList.contains('live')).toBe(false);

    pill.remove();
    document.querySelector('#vh-insights-style')?.remove();
    handle?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('renders Quick Search icon right before Timetable, opens Ctrl+K Command Palette on click without bubbling, and styles Light & Dark modes', async () => {
    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;

    const bar = document.querySelector('#vtopHeaderBarControl') as HTMLElement;
    const printBtn = document.createElement('a');
    printBtn.id = 'printVTOPCoreDocument';
    printBtn.textContent = 'Print';
    bar.prepend(printBtn);

    const navBubbleSpy = vi.fn();
    bar.closest('nav')?.addEventListener('click', navBubbleSpy);

    const ctx = new ContentScriptContext('test-quickbar-search');
    const stopPalette = startCommandPalette(document);
    const handle = await mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS, 'timetable');

    const qbarHost = document.querySelector('vtop-helper-quick-bar') as HTMLElement;
    expect(printBtn.nextElementSibling).toBe(qbarHost);

    const shadow = qbarHost.shadowRoot!;
    const qbarGroup = shadow.querySelector('.vh-qbar-group')!;
    const buttons = [...qbarGroup.querySelectorAll('button')];
    const searchBtn = shadow.querySelector('button[aria-label^="Quick Search ("]') as HTMLButtonElement;
    expect(searchBtn).not.toBeNull();
    expect(searchBtn.getAttribute('aria-label')).toMatch(/^Quick Search \((?:Ctrl\+K|⌘K)\)$/);
    expect(searchBtn.getAttribute('title')).toBe(searchBtn.getAttribute('aria-label'));
    expect(searchBtn.querySelector('svg')).not.toBeNull();
    expect(searchBtn.querySelector('.vh-search-label')?.textContent).toBe('Search');
    // Immediately before Timetable inside the left group (after Print icon in navbar)
    expect(buttons[0]).toBe(searchBtn);
    expect(buttons[1]?.textContent?.trim()).toBe('Timetable');

    const shadowCss = shadow.querySelector('style')?.textContent ?? '';
    expect(shadowCss).toContain('.vh-search-btn');
    expect(shadowCss).toContain('width: auto;');
    expect(shadowCss).toContain('padding: 0 10px;');
    expect(shadowCss).toContain('gap: 6px;');
    expect(shadowCss).toContain('.vh-search-label');
    expect(shadowCss).toContain('@media (max-width: 1120px)');
    expect(shadowCss).toContain('.vh-qbar[data-theme="light"] .vh-search-btn');

    // Clicking Search button opens #vh-palette and focuses its input without bubbling to #vtopHeader
    fireEvent.click(searchBtn);
    const palette = document.getElementById('vh-palette') as HTMLElement;
    expect(palette).not.toBeNull();
    expect(palette.classList.contains('open')).toBe(true);
    expect(document.activeElement).toBe(palette.querySelector('input'));
    expect(navBubbleSpy).not.toHaveBeenCalled();

    // Clicking Search button again or triggering custom event toggles / opens cleanly with zero duplicate palette DOM nodes
    fireEvent.click(searchBtn);
    expect(palette.classList.contains('open')).toBe(false);

    window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
    expect(palette.classList.contains('open')).toBe(true);
    expect(document.querySelectorAll('#vh-palette')).toHaveLength(1);
    expect(document.querySelectorAll('#vh-palette-style')).toHaveLength(1);

    palette.remove();
    document.getElementById('vh-palette-style')?.remove();
    stopPalette();
    handle?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('keeps #vtopHeaderBarControl full-width, pins vtop-helper-nav-actions right, and survives VTOP DOM mutations without wiping #vh-next-class', async () => {
    const ttDoc = new DOMParser().parseFromString(timetableHtml, 'text/html');
    const parsedTt = parseTimetable(ttDoc);
    expect(parsedTt.ok).toBe(true);
    if (!parsedTt.ok) return;

    await setCachedTimetable({
      ...parsedTt.data,
      semesterLabel: 'Fall Semester 2026-27',
      updatedAt: Date.now(),
    });

    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;

    const ctx = new ContentScriptContext('test-quickbar-stability');
    const mountedEventSpy = vi.fn();
    document.addEventListener('vtop-helper:quickbar-mounted', mountedEventSpy);

    const handle = await mountQuickBar(ctx, document, vitapAdapter, DEFAULT_SETTINGS, 'dashboard');
    expect(mountedEventSpy).toHaveBeenCalled();

    const lightNavCss =
      document.querySelector('style[data-vtop-helper-style="quickbar-nav"]')?.textContent ?? '';
    expect(lightNavCss).toContain('nav#vtopHeader#vtopHeader');
    expect(lightNavCss).toContain('nav#vtopHeader#vtopHeader > .container-fluid');
    expect(lightNavCss).toContain('nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl');
    expect(lightNavCss).toContain('width: 100% !important;');
    expect(lightNavCss).toContain('max-width: none !important;');
    expect(lightNavCss).toContain('#vtopHeader > div');
    expect(lightNavCss).toContain('#vtopHeader .container-fluid');
    expect(lightNavCss).not.toMatch(/#vtopHeaderBarControl\s*\{[^}]*width:\s*auto\s*!important/);

    // Simulate tight desktop geometry (>= 992px) where barControl reports smaller offsetWidth/rect (380px)
    // and combined children approach #vtopHeader.clientWidth (1000px) with .vh-search-btn ("Search") rendered:
    // syncNextClassPill MUST NOT strip .show via JS width math on desktop or set inline max-width,
    // letting CSS flexbox size #vh-next-class.show naturally and keeping right controls flush right.
    const prevInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
    const navEl = document.querySelector('#vtopHeader') as HTMLElement;
    const brandEl = document.querySelector('#vtopHeader .navbar-brand') as HTMLElement;
    const qbarHost = document.querySelector('vtop-helper-quick-bar') as HTMLElement;
    const actionsHost = document.querySelector('vtop-helper-nav-actions') as HTMLElement;
    const profileNav = document.querySelector('#vtopHeaderBarControl .navbar-nav.ms-auto') as HTMLElement;
    const logoutHost = document.querySelector('vtop-helper-nav-logout') as HTMLElement;
    const barControl = document.querySelector('#vtopHeaderBarControl') as HTMLElement;

    expect(qbarHost.shadowRoot?.querySelector('.vh-search-btn .vh-search-label')?.textContent).toBe('Search');
    Object.defineProperty(navEl, 'clientWidth', { value: 1000, configurable: true });
    Object.defineProperty(barControl, 'offsetWidth', { value: 380, configurable: true });
    Object.defineProperty(barControl, 'getBoundingClientRect', {
      value: () => ({ width: 380, height: 50, top: 0, left: 220, right: 600, bottom: 50 }),
      configurable: true,
    });
    const mockWidth = (el: Element | null, w: number) => {
      if (!el) return;
      Object.defineProperty(el, 'getBoundingClientRect', {
        value: () => ({ width: w, height: 36, top: 0, left: 0, right: w, bottom: 36 }),
        configurable: true,
      });
    };
    mockWidth(brandEl, 170);
    mockWidth(qbarHost, 420);
    mockWidth(actionsHost, 68);
    mockWidth(profileNav, 260);
    mockWidth(logoutHost, 34);

    // Mount NEXT chip on a Tuesday class time (09:15)
    await syncNextClassPill(document, new Date(2026, 11, 8, 9, 15, 0));
    const pill = document.querySelector('#vh-next-class') as HTMLElement;
    expect(pill).not.toBeNull();
    expect(pill.classList.contains('show')).toBe(true);
    expect(pill.style.maxWidth).toBe('');
    expect(pill.parentElement).toBe(barControl);
    expect(pill.nextElementSibling).toBe(actionsHost);

    const insightsCss = document.querySelector('#vh-insights-style')?.textContent ?? '';
    expect(insightsCss).toContain('display: inline-flex !important;');
    expect(insightsCss).toContain('flex: 0 1 auto !important;');
    expect(insightsCss).toContain('max-width: clamp(150px, 24vw, 300px) !important;');

    // QuickBar Preact re-renders (e.g., activePage / settings update) never detach or hide #vh-next-class
    handle?.update(
      {
        ...DEFAULT_SETTINGS,
        features: { ...DEFAULT_SETTINGS.features, darkMode: false },
      },
      'marks',
    );
    expect(pill.isConnected).toBe(true);
    expect(pill.classList.contains('show')).toBe(true);
    expect(pill.parentElement).toBe(barControl);

    // Simulate VTOP jQuery/AJAX Spotlight mutating navbar DOM (e.g. re-inserting #quickLinks or moving nodes)
    const strayBadge = document.createElement('strong');
    strayBadge.className = 'mx-auto fw-bold text-light bg-danger';
    barControl.insertBefore(strayBadge, actionsHost);
    // Detach or misplace #vh-next-class like a DOM re-order would
    barControl.appendChild(pill);
    await syncNextClassPill(document, new Date(2026, 11, 8, 9, 15, 0));

    expect(pill.classList.contains('show')).toBe(true);
    expect(pill.nextElementSibling).toBe(actionsHost);

    Object.defineProperty(window, 'innerWidth', { value: prevInnerWidth, configurable: true });

    // When hidden (e.g. empty slots / weekend with no classes), vtop-helper-nav-actions retains margin-left: auto
    expect(lightNavCss).toMatch(
      /vtop-helper-nav-actions\s*\{[^}]*margin-left:\s*auto\s*!important;/,
    );
    expect(lightNavCss).toMatch(
      /#vh-next-class:not\(\.show\)[^{]*\{[^}]*display:\s*none\s*!important;/,
    );

    document.removeEventListener('vtop-helper:quickbar-mounted', mountedEventSpy);
    pill.remove();
    document.querySelector('#vh-insights-style')?.remove();
    handle?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('prevents Ctrl+K "out" from matching Sign out (#1), gates palette/next-class on real login (#14), and detects Outing pages (#26)', async () => {
    // 1) #1: Typing "out" + Enter in Command Palette opens Outing, NEVER Sign out
    const parsedShell = loadShellDoc();
    document.body.innerHTML = parsedShell.body.innerHTML;

    const logoutBtn = document.querySelector('#logoutForm1 button[type="submit"]') as HTMLButtonElement;
    const logoutSpy = vi.fn((e: Event) => e.preventDefault());
    logoutBtn.addEventListener('click', logoutSpy);

    const outingLink = document.querySelector(
      '#sidePanel a[data-url="hostel/StudentWeekendOuting"]',
    ) as HTMLElement;
    const outingSpy = vi.fn();
    outingLink.addEventListener('click', outingSpy);

    const stopPalette = startCommandPalette(document);
    openCommandPalette(document);

    const palette = document.getElementById('vh-palette') as HTMLElement;
    const input = palette.querySelector('input') as HTMLInputElement;
    expect(palette.getAttribute('data-vtop-helper-host')).toBe('true');
    expect(document.getElementById('vh-palette-style')?.getAttribute('data-vtop-helper-style')).toBe('palette');

    input.value = 'out';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(palette.textContent).not.toContain('Sign out');
    expect(palette.textContent).toContain('Weekend Outing');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(logoutSpy).not.toHaveBeenCalled();
    expect(outingSpy).toHaveBeenCalledTimes(1);

    // 2) #14: On login page with #vtopHeader + #vtopLoginForm, '/' and Ctrl+K do not preventDefault or open,
    //    and syncNextClassPill does not mount #vh-next-class to document.body
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <form id="vtopLoginForm" action="/vtop/login">
        <input name="username" />
        <input type="password" name="password" />
      </form>
    `;
    const slashEvent = new KeyboardEvent('keydown', { key: '/', cancelable: true, bubbles: true });
    document.dispatchEvent(slashEvent);
    expect(slashEvent.defaultPrevented).toBe(false);
    expect(palette.classList.contains('open')).toBe(false);

    const ctrlKEvent = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true, bubbles: true });
    document.dispatchEvent(ctrlKEvent);
    expect(ctrlKEvent.defaultPrevented).toBe(false);

    await syncNextClassPill(document, new Date(2026, 11, 8, 9, 15, 0));
    expect(document.getElementById('vh-next-class')).toBeNull();

    // 3) #26: Adapter detects outing-general and outing-weekend markers and QuickBar highlights Outing
    document.body.innerHTML = `<div id="core-container"><div class="ls-wrap"></div></div><nav id="vtopHeader"></nav><form id="logoutForm1"></form>`;
    expect(vitapAdapter.detectPage(document)).toBe('outing-general');

    document.body.innerHTML = `<div id="core-container"><table data-vh-weekend-table="true"></table></div><nav id="vtopHeader"></nav><form id="logoutForm1"></form>`;
    expect(vitapAdapter.detectPage(document)).toBe('outing-weekend');

    const { rerender } = render(
      <QuickBar doc={document} adapter={vitapAdapter} settings={DEFAULT_SETTINGS} activePage="outing-general" />,
    );
    expect(screen.getByRole('button', { name: /Outing/i }).classList.contains('is-active')).toBe(true);
    rerender(
      <QuickBar doc={document} adapter={vitapAdapter} settings={DEFAULT_SETTINGS} activePage="outing-weekend" />,
    );
    expect(screen.getByRole('button', { name: /Outing/i }).classList.contains('is-active')).toBe(true);

    stopPalette();
    palette.remove();
    document.getElementById('vh-palette-style')?.remove();
    document.body.innerHTML = '';
  });
});
