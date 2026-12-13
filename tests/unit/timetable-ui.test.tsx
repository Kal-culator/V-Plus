import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { getCachedTimetable, getSettings } from '../../src/core/storage/client';
import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
} from '../../src/core/storage/schema';
import { applyDarkMode } from '../../src/features/dark-mode';
import {
  TimetableGrid,
  cacheParsedTimetable,
  mountTimetableUi,
  setNativeTimetableVisibility,
} from '../../src/features/timetable';
import {
  exportTimetableIcs,
  validateUntilDate,
} from '../../src/features/timetable-tools';
import { parseTimetable } from '../../src/parsers/timetable';
import timetableHtml from '../fixtures/timetable.html?raw';

function makeTimetableDoc(): Document {
  return new DOMParser().parseFromString(timetableHtml, 'text/html');
}

describe('Redesigned Timetable Shadow DOM UI', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders proportional time-blocked weekly calendar with merged labs, TUE-SAT headers, 08:00-19:00 axis, per-course colors, and live time indicator', async () => {
    const doc = makeTimetableDoc();
    const parsed = parseTimetable(doc);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    await cacheParsedTimetable(parsed.data);
    const cached = await getCachedTimetable();
    expect(cached?.semesterLabel).toBe('Winter Semester 2026-27');
    expect(cached?.slots.length).toBe(parsed.data.slots.length);

    // Tuesday 09:15 local time -> TUE is today, A1 (09:00-09:50) is Live Now!
    const tuesdayMorning = new Date(2026, 11, 8, 9, 15, 0); // Dec 8, 2026 is Tuesday

    const { container } = render(
      <TimetableGrid
        doc={doc}
        data={parsed.data}
        settings={DEFAULT_SETTINGS}
        now={tuesdayMorning}
      />,
    );

    expect(screen.getByText(/Winter Semester 2026-27/)).toBeTruthy();
    expect(screen.getByText('Today')).toBeTruthy();

    // TUE - SAT day columns present on VIT-AP schedule
    for (const dayCode of ['TUE', 'WED', 'THU', 'FRI', 'SAT']) {
      expect(container.querySelector(`[data-day-col="${dayCode}"]`)).not.toBeNull();
    }

    // Left time axis spans 08:00 - 19:00
    for (const hourLabel of ['08:00', '09:00', '12:00', '15:00', '19:00']) {
      expect(screen.getByText(hourLabel)).toBeTruthy();
    }

    // Live current-time indicator pill & line during weekday class hours
    const nowPill = screen.getByTestId('tt-now-pill');
    expect(nowPill.textContent).toBe('09:15');
    expect(screen.getByTestId('tt-now-line')).toBeTruthy();

    // Compact Up Next / Today status pill in toolbar
    expect(screen.getByTestId('tt-status-pill').textContent).toMatch(/Live: STS2011|Up Next/i);

    // Merged 2-slot lab appears as ONE continuous block (09:50 - 11:30, 121-CB • L3+L4)
    expect(screen.getByText(/09:50 – 11:30/)).toBeTruthy();
    expect(screen.getByText(/121-CB • L3\+L4/)).toBeTruthy();

    // Proportional sizing: 100-min Lab block height is 2x 50-min Theory block height
    const theoryBlock = container.querySelector('[data-slot-id="TUE-A1-09:00"]') as HTMLElement;
    const labBlock = container.querySelector('[data-slot-id="TUE-L3+L4-09:50"]') as HTMLElement;
    expect(theoryBlock).not.toBeNull();
    expect(labBlock).not.toBeNull();
    const theoryHeight = parseFloat(theoryBlock.style.height);
    const labHeight = parseFloat(labBlock.style.height);
    expect(theoryHeight).toBeGreaterThan(0);
    expect(labHeight).toBe(theoryHeight * 2);

    // Distinct per-course color accents (STS2011 vs MAT1010 vs CSE1005)
    const seBlock = container.querySelector('[data-slot-id="TUE-A2-15:00"]') as HTMLElement;
    expect(theoryBlock.style.borderLeftColor).not.toBe('');
    expect(theoryBlock.style.borderLeftColor).not.toBe(labBlock.style.borderLeftColor);
    expect(theoryBlock.style.borderLeftColor).not.toBe(seBlock.style.borderLeftColor);

    // Blocks stay ultra-clean (no faculty clutter inside block; faculty lives in detail popover)
    expect(theoryBlock.textContent).not.toContain('FACULTY_STS');
    expect(screen.getAllByText('THEORY').length).toBeGreaterThan(0);
    expect(screen.getAllByText('LAB').length).toBeGreaterThan(0);
  });

  it('filters visible blocks via All / Theory / Lab pills and opens click-to-inspect detail popover', async () => {
    const doc = makeTimetableDoc();
    const parsed = parseTimetable(doc);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const { container } = render(
      <TimetableGrid
        doc={doc}
        data={parsed.data}
        settings={DEFAULT_SETTINGS}
        now={new Date(2026, 11, 8, 9, 15, 0)}
      />,
    );

    // Filter pills: All (default), Theory, Lab
    const allBtn = screen.getByRole('button', { name: 'All' });
    const theoryBtn = screen.getByRole('button', { name: 'Theory' });
    const labBtn = screen.getByRole('button', { name: 'Lab' });
    expect(allBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(labBtn);
    expect(labBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.vh-tt-block')).toHaveLength(1);
    expect(screen.getByText(/121-CB • L3\+L4/)).toBeTruthy();

    fireEvent.click(theoryBtn);
    expect(theoryBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.vh-tt-block')).toHaveLength(6);
    expect(screen.queryByText(/121-CB • L3\+L4/)).toBeNull();

    fireEvent.click(allBtn);
    expect(container.querySelectorAll('.vh-tt-block')).toHaveLength(7);

    // Click-to-inspect popover opens with full course title, code, slot, time, venue, faculty, and type
    const labBlock = container.querySelector('[data-slot-id="TUE-L3+L4-09:50"]') as HTMLElement;
    fireEvent.click(labBlock);

    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Probability and Statistics');
    expect(dialog.textContent).toContain('MAT1010');
    expect(dialog.textContent).toContain('L3+L4');
    expect(dialog.textContent).toContain('09:50 – 11:30');
    expect(dialog.textContent).toContain('121-CB');
    expect(dialog.textContent).toContain('FACULTY_MAT_LAB');
    expect(dialog.textContent).toContain('LAB');

    // Escape closes popover
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    // Re-open and close via close button
    fireEvent.click(labBlock);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close/i }));
    expect(screen.queryByRole('dialog')).toBeNull();

    // Re-open and close via backdrop click
    fireEvent.click(labBlock);
    const backdrop = screen.getByRole('dialog').parentElement!;
    fireEvent.click(backdrop);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('toggles ONLY VTOP slot-grid #ttview cleanly under Dark Mode CSS and AJAX swaps without hiding Registered Courses, syncing button label', async () => {
    const parsedDoc = makeTimetableDoc();
    document.body.innerHTML = `<div id="core-container">${parsedDoc.body.innerHTML}</div>`;
    applyDarkMode(document, true);

    const parsed = parseTimetable(document);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const nativeEl = document.querySelector('#ttview') as HTMLElement;
    const coursesWrap = document.querySelector('#getStudentDetails .table-responsive') as HTMLElement;
    expect(nativeEl).not.toBeNull();
    expect(coursesWrap).not.toBeNull();
    expect(coursesWrap.id).not.toBe('ttview');

    setNativeTimetableVisibility(document, false);
    expect(nativeEl.style.display).toBe('none');
    expect(nativeEl.getAttribute('data-vh-original-hidden')).toBe('true');
    expect(getComputedStyle(nativeEl).display).toBe('none');
    // Registered Courses list must stay visible
    expect(coursesWrap.hasAttribute('data-vh-original-hidden')).toBe(false);
    expect(getComputedStyle(coursesWrap).display).not.toBe('none');

    let currentSettings: ExtensionSettings = { ...DEFAULT_SETTINGS };
    const { rerender, unmount } = render(
      <TimetableGrid
        doc={document}
        data={parsed.data}
        settings={currentSettings}
        now={new Date(2026, 11, 8, 9, 15, 0)}
      />,
    );

    // Click "Show Original Table" -> label flips to "Hide Original Table" and restores #ttview
    const showBtn = screen.getByRole('button', { name: /Show Original Table/i });
    fireEvent.click(showBtn);

    expect(screen.getByRole('button', { name: /Hide Original Table/i })).toBeTruthy();
    expect(nativeEl.style.display).toBe('');
    expect(nativeEl.hasAttribute('data-vh-original-hidden')).toBe(false);
    expect(getComputedStyle(nativeEl).display).not.toBe('none');
    expect(getComputedStyle(coursesWrap).display).not.toBe('none');

    await waitFor(async () => {
      const updated = await getSettings();
      expect(updated.showNativeTimetable).toBe(true);
    });

    currentSettings = await getSettings();
    rerender(
      <TimetableGrid
        doc={document}
        data={parsed.data}
        settings={currentSettings}
        now={new Date(2026, 11, 8, 9, 15, 0)}
      />,
    );

    // Click "Hide Original Table" -> label flips to "Show Original Table" and hides ONLY #ttview
    fireEvent.click(screen.getByRole('button', { name: /Hide Original Table/i }));
    expect(screen.getByRole('button', { name: /Show Original Table/i })).toBeTruthy();
    expect(nativeEl.getAttribute('data-vh-original-hidden')).toBe('true');
    expect(getComputedStyle(nativeEl).display).toBe('none');
    expect(coursesWrap.hasAttribute('data-vh-original-hidden')).toBe(false);
    expect(getComputedStyle(coursesWrap).display).not.toBe('none');

    // Simulated VTOP AJAX reload / semester switch keeps freshly replaced #ttview hidden while Registered Courses stays visible
    const freshCoursesWrap = document.createElement('div');
    freshCoursesWrap.className = 'table-responsive';
    const freshCoursesTable = document.createElement('table');
    freshCoursesTable.className = 'tt-table';
    freshCoursesWrap.appendChild(freshCoursesTable);
    const freshTtView = document.createElement('div');
    freshTtView.id = 'ttview';
    freshTtView.className = 'table-responsive';
    const detailsEl = document.querySelector('#getStudentDetails')!;
    detailsEl.replaceChildren(freshCoursesWrap, freshTtView);

    await waitFor(() => {
      expect(freshTtView.getAttribute('data-vh-original-hidden')).toBe('true');
      expect(freshCoursesWrap.hasAttribute('data-vh-original-hidden')).toBe(false);
    });

    unmount();
    delete document.documentElement.dataset.vtopDark;
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('prevents duplicate Weekly Schedule stacks when mountTimetableUi is called concurrently or repeatedly', async () => {
    const parsedDoc = makeTimetableDoc();
    document.body.innerHTML = parsedDoc.body.innerHTML;

    const ctx = new ContentScriptContext('test-timetable-dedupe');
    const handles = await Promise.all([
      mountTimetableUi(ctx, document, DEFAULT_SETTINGS),
      mountTimetableUi(ctx, document, DEFAULT_SETTINGS),
      mountTimetableUi(ctx, document, DEFAULT_SETTINGS),
    ]);

    expect(document.querySelectorAll('vtop-helper-timetable')).toHaveLength(1);

    const freshHandle = await mountTimetableUi(ctx, document, DEFAULT_SETTINGS);
    expect(document.querySelectorAll('vtop-helper-timetable')).toHaveLength(1);
    expect(freshHandle?.isConnected()).toBe(true);

    // Exact DOM order: #semesterSubId -> Registered Courses list -> vtop-helper-timetable -> #ttview
    const host = document.querySelector('vtop-helper-timetable')!;
    const semSelect = document.querySelector('#semesterSubId')!;
    const coursesWrap = document.querySelector('#getStudentDetails .table-responsive')!;
    const coursesTable = document.querySelector('table.tt-table')!;
    const ttCredits = document.querySelector('.tt-credits')!;
    const ttView = document.querySelector('#ttview')!;
    expect(
      Boolean(semSelect.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(coursesWrap.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(coursesTable.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(ttCredits.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(host.compareDocumentPosition(ttView) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    for (const h of handles) {
      h?.unmount();
    }
    freshHandle?.unmount();
    expect(document.querySelectorAll('vtop-helper-timetable')).toHaveLength(0);
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('switches cleanly between dark and light themes via settings.features.darkMode', () => {
    const doc = makeTimetableDoc();
    const parsed = parseTimetable(doc);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const lightSettings: ExtensionSettings = {
      ...DEFAULT_SETTINGS,
      features: {
        ...DEFAULT_SETTINGS.features,
        darkMode: false,
      },
    };

    const { container, rerender } = render(
      <TimetableGrid
        doc={doc}
        data={parsed.data}
        settings={lightSettings}
        now={new Date(2026, 11, 8, 9, 15, 0)}
      />,
    );

    const root = container.querySelector('.vh-tt-root') as HTMLElement;
    expect(root).not.toBeNull();
    expect(root.dataset.theme).toBe('light');

    const lightBlock = container.querySelector('[data-slot-id="TUE-A1-09:00"]') as HTMLElement;
    expect(lightBlock.style.backgroundColor).not.toBe('');

    rerender(
      <TimetableGrid
        doc={doc}
        data={parsed.data}
        settings={DEFAULT_SETTINGS}
        now={new Date(2026, 11, 8, 9, 15, 0)}
      />,
    );
    expect(root.dataset.theme).toBe('dark');
  });

  it('cleans up free gaps on filtered/empty columns (#3), enforces [start, end) live boundary (#20), ticks live clock (#5), and validates active-view .ics export (#4, #30)', async () => {
    const doc = makeTimetableDoc();
    const parsed = parseTimetable(doc);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // #20: At exact endTime 09:50 of 09:00-09:50 STS2011 block, STS2011 is NO longer Live while L3+L4 (09:50-11:30) IS Live
    const exactBoundary = new Date(2026, 11, 8, 9, 50, 0); // Tue Dec 8, 09:50
    const { container, unmount } = render(
      <TimetableGrid
        doc={doc}
        data={parsed.data}
        settings={DEFAULT_SETTINGS}
        now={exactBoundary}
      />,
    );

    const stsBlock = container.querySelector('[data-slot-id="TUE-A1-09:00"]') as HTMLElement;
    const labBlock = container.querySelector('[data-slot-id="TUE-L3+L4-09:50"]') as HTMLElement;
    expect(stsBlock.getAttribute('data-active-slot')).toBeNull();
    expect(labBlock.getAttribute('data-active-slot')).toBe('true');

    // #3: Find free gaps renders between L3+L4 (ends 11:30) and A2 (starts 15:00) on TUE,
    // and disappears cleanly when filtering to Lab (leaving only 1 slot on TUE)
    const gapBtn = container.querySelector('[data-vh-tt-tool="gaps"]') as HTMLButtonElement;
    expect(gapBtn).not.toBeNull();
    fireEvent.click(gapBtn);
    expect(gapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelectorAll('.vh-gap').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Lab' }));
    expect(container.querySelectorAll('.vh-gap')).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(container.querySelectorAll('.vh-gap').length).toBeGreaterThan(0);
    unmount();

    // #30: Date validation rejects calendar rollovers & pre-DTSTART dates
    expect(validateUntilDate('2026-99-99', '20261208').ok).toBe(false);
    expect(validateUntilDate('2026-02-30', '20261208').ok).toBe(false);
    expect(validateUntilDate('2026-12-01', '20261208').ok).toBe(false);
    expect(validateUntilDate('2027-04-30', '20261208')).toEqual({
      ok: true,
      ymd: '20270430',
    });

    // #4: Export .ics exports active-view slots (not stale cache) and tags toast as own host
    await cacheParsedTimetable({ ...parsed.data, semesterLabel: 'Cached Stale Sem', slots: [] });
    let capturedBlob: Blob | null = null;
    const createUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation((blob: Blob | MediaSource) => {
        capturedBlob = blob as Blob;
        return 'blob:mock-ics';
      });
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const exported = await exportTimetableIcs({
      slots: parsed.data.slots,
      doc,
      now: exactBoundary,
      promptFn: () => '2027-04-30',
    });
    expect(exported).toBe(true);
    expect(capturedBlob).not.toBeNull();
    const toast = doc.querySelector('[data-vh-toast="true"]') as HTMLElement;
    expect(toast).not.toBeNull();
    expect(toast.getAttribute('data-vtop-helper-host')).toBe('true');
    toast.remove();
    createUrlSpy.mockRestore();
    revokeSpy.mockRestore();
    anchorClickSpy.mockRestore();

    // #5: Omitting now prop activates 30s live clock ticker and cleans up on unmount
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 8, 9, 15, 0));
      const { getByTestId, unmount: unmountLive } = render(
        <TimetableGrid doc={doc} data={parsed.data} settings={DEFAULT_SETTINGS} />,
      );
      expect(getByTestId('tt-now-pill').textContent).toBe('09:15');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(getByTestId('tt-now-pill').textContent).toBe('09:16');
      unmountLive();
    } finally {
      vi.useRealTimers();
    }
  });
});
