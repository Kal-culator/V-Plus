import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  getCachedGradeSummary,
  setCachedTimetable,
} from '../../src/core/storage/client';
import { DEFAULT_SETTINGS } from '../../src/core/storage/schema';
import { vitapAdapter } from '../../src/adapters/vitap';
import {
  CgpaCalcPanel,
  mountCgpaCalcUi,
} from '../../src/features/cgpa-calc';
import { parseGradeHistory } from '../../src/parsers/grades';
import { parseTimetable } from '../../src/parsers/timetable';
import gradeHistoryHtml from '../fixtures/grade-history.html?raw';
import timetableHtml from '../fixtures/timetable.html?raw';

function loadParsedGrades() {
  const doc = new DOMParser().parseFromString(gradeHistoryHtml, 'text/html');
  const res = parseGradeHistory(doc);
  if (!res.ok) {
    throw new Error('Expected grade-history fixture to parse');
  }
  return res.data;
}

describe('CGPA & Target CGPA Planner Shadow DOM UI', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('pre-fills parsed CGPA & graded credits and handles reachable, unreachable, and already-met targets', () => {
    const gradeData = loadParsedGrades();

    render(<CgpaCalcPanel gradeData={gradeData} settings={DEFAULT_SETTINGS} />);

    const currCgpaInput = screen.getByLabelText(/^Current CGPA$/i) as HTMLInputElement;
    const doneCreditsInput = screen.getByLabelText(/^Completed Credits$/i) as HTMLInputElement;
    const targetCgpaInput = screen.getByLabelText(/^Expected \/ Target CGPA$/i) as HTMLInputElement;
    const nextCreditsInput = screen.getByLabelText(/^Next Sem Credits$/i) as HTMLInputElement;

    expect(currCgpaInput.value).toBe('7.53');
    expect(doneCreditsInput.value).toBe('40');

    // Reachable case: target 7.90 with 24 next credits => (7.90*64 - 7.53*40)/24 = 8.5167 -> 8.52
    fireEvent.input(targetCgpaInput, { target: { value: '7.90' } });
    fireEvent.input(nextCreditsInput, { target: { value: '24' } });
    expect(screen.getByTestId('required-sgpa').textContent).toContain('8.52');

    // Unreachable case: target 9.50 with 24 next credits => > 10.0; max = (7.53*40 + 10*24)/64 = 8.46
    fireEvent.input(targetCgpaInput, { target: { value: '9.50' } });
    expect(screen.getByText(/Unreachable in one semester/i)).toBeTruthy();
    expect(screen.getByTestId('max-possible-cgpa').textContent).toContain('8.46');

    // Already met even at 0.0 SGPA: target 4.00
    fireEvent.input(targetCgpaInput, { target: { value: '4.00' } });
    expect(screen.getByText(/Already achieved/i)).toBeTruthy();
  });

  it('groups cached timetable courses into per-course grade sliders and computes live SGPA & CGPA', async () => {
    const gradeData = loadParsedGrades();
    const ttDoc = new DOMParser().parseFromString(timetableHtml, 'text/html');
    const parsedTt = parseTimetable(ttDoc);
    if (!parsedTt.ok) throw new Error('Expected timetable fixture to parse');

    await setCachedTimetable({
      semesterLabel: parsedTt.data.semesterLabel,
      updatedAt: 1733660000000,
      slots: parsedTt.data.slots,
      courses: parsedTt.data.courses,
    });

    render(
      <CgpaCalcPanel
        gradeData={gradeData}
        cachedCourses={parsedTt.data.courses}
        settings={DEFAULT_SETTINGS}
      />,
    );

    // MAT1010 had Embedded Theory (3) + Embedded Lab (1) -> grouped into 4 credits
    const matRow = screen.getByTestId('slider-course-MAT1010');
    const matCredits = matRow.querySelector('input[type="number"]') as HTMLInputElement;
    expect(matCredits.value).toBe('4');

    // Move MAT1010 slider to index 6 (S = 10), check live SGPA updates
    const matSlider = matRow.querySelector('input[type="range"]') as HTMLInputElement;
    expect(matSlider).not.toBeNull();
    fireEvent.input(matSlider, { target: { value: '6' } });
    expect(matRow.textContent).toContain('S (10)');

    // Add a manual course row and verify live SGPA container exists
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Course/i }));
    expect(screen.getByTestId('live-sem-sgpa').textContent).toMatch(/\d+\.\d{2}/);
  });

  it('masks CGPA and SGPA numbers when Privacy Mode is enabled and toggles per-item eye button independently', () => {
    const gradeData = loadParsedGrades();
    render(
      <CgpaCalcPanel
        gradeData={gradeData}
        settings={{
          ...DEFAULT_SETTINGS,
          features: { ...DEFAULT_SETTINGS.features, privacyMode: true },
        }}
      />,
    );

    const requiredBox = screen.getByTestId('required-sgpa');
    const semSgpaBox = screen.getByTestId('live-sem-sgpa');
    expect(requiredBox.textContent).toBe('••••');
    expect(semSgpaBox.textContent).toBe('••••');

    const requiredEye = requiredBox.querySelector('button[aria-label*="Reveal" i]') as HTMLButtonElement;
    expect(requiredEye).not.toBeNull();

    // Clicking eye reveals ONLY Required SGPA while leaving Sem SGPA masked
    fireEvent.click(requiredEye);
    expect(requiredBox.textContent).toBe('10.03');
    expect(semSgpaBox.textContent).toBe('••••');

    // Target CGPA Planner input fields are also masked in Privacy Mode until their own eye toggle is clicked
    const targetInput = screen.getByLabelText(/^Expected \/ Target CGPA$/i) as HTMLInputElement;
    const currCgpaInput = screen.getByLabelText(/^Current CGPA$/i) as HTMLInputElement;
    const doneCreditsInput = screen.getByLabelText(/^Completed Credits$/i) as HTMLInputElement;

    expect(targetInput.value).toBe('••••');
    expect(currCgpaInput.value).toBe('••••');
    expect(doneCreditsInput.value).toBe('••••');

    const revealCurrEye = screen.getByRole('button', {
      name: /Reveal Current CGPA/i,
    });
    fireEvent.click(revealCurrEye);
    expect((screen.getByLabelText(/^Current CGPA$/i) as HTMLInputElement).value).toBe('7.53');
    expect(targetInput.value).toBe('••••');
    expect(doneCreditsInput.value).toBe('••••');

    // Clicking Hide Current CGPA masks it again
    fireEvent.click(screen.getByRole('button', { name: /Hide Current CGPA/i }));
    expect((screen.getByLabelText(/^Current CGPA$/i) as HTMLInputElement).value).toBe('••••');

    // Clicking again hides Required SGPA back to masked
    const hideEye = requiredBox.querySelector('button[aria-label*="Hide" i]') as HTMLButtonElement;
    fireEvent.click(hideEye);
    expect(requiredBox.textContent).toBe('••••');
  });

  it('caches parsed Grade History CGPA in chrome.storage.local, pre-fills Grades before semester selection, and applies responsive grid constraints', async () => {
    // 1) Visit Grade History -> parses & caches 7.53 CGPA / 40 graded credits
    document.body.innerHTML = gradeHistoryHtml;
    const ctxHistory = new ContentScriptContext('test-cgpa-history');
    const historyHandle = await mountCgpaCalcUi(ctxHistory, document, DEFAULT_SETTINGS);
    expect(historyHandle).not.toBeNull();

    const cached = await getCachedGradeSummary();
    expect(cached).toMatchObject({
      cgpa: 7.53,
      creditsEarned: 42,
      gradedCredits: 40,
    });

    const host = document.querySelector('vtop-helper-cgpa-calc');
    const styleText = host?.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(styleText).toContain('width: 100% !important');
    expect(styleText).toContain('max-width: 100% !important');
    expect(styleText).toContain('box-sizing: border-box');
    expect(styleText).toContain('max-height: none');
    expect(styleText).toContain('overflow: visible');
    expect(styleText).toContain('grid-template-columns: 1fr');

    historyHandle?.unmount();
    ctxHistory.notifyInvalidated();

    // 2) Visit Grades page before selecting a semester -> #studentGradeView has no summary table yet
    document.body.innerHTML = `
      <form id="studentGradeView">
        <select id="semesterSubId"><option value="">-- Choose Semester --</option></select>
      </form>
    `;
    const ctxGrades = new ContentScriptContext('test-cgpa-grades');
    const gradesHandle = await mountCgpaCalcUi(ctxGrades, document, DEFAULT_SETTINGS);
    expect(gradesHandle).not.toBeNull();

    const gradesShadow = document.querySelector('vtop-helper-cgpa-calc')?.shadowRoot;
    const currCgpaInput = gradesShadow?.querySelector('#vh-curr-cgpa') as HTMLInputElement;
    const doneCreditsInput = gradesShadow?.querySelector('#vh-done-credits') as HTMLInputElement;
    expect(currCgpaInput?.value).toBe('7.53');
    expect(doneCreditsInput?.value).toBe('40');

    gradesHandle?.unmount();
    ctxGrades.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('prevents duplicate mounts when mountCgpaCalcUi is invoked concurrently or repeatedly', async () => {
    const parsedDoc = new DOMParser().parseFromString(gradeHistoryHtml, 'text/html');
    document.body.innerHTML = parsedDoc.body.innerHTML;

    const ctx = new ContentScriptContext('test-cgpa-dedupe');
    const handles = await Promise.all([
      mountCgpaCalcUi(ctx, document, DEFAULT_SETTINGS),
      mountCgpaCalcUi(ctx, document, DEFAULT_SETTINGS),
    ]);

    expect(document.querySelectorAll('vtop-helper-cgpa-calc')).toHaveLength(1);
    const fresh = await mountCgpaCalcUi(ctx, document, DEFAULT_SETTINGS);
    expect(document.querySelectorAll('vtop-helper-cgpa-calc')).toHaveLength(1);
    expect(fresh?.isConnected()).toBe(true);

    for (const h of handles) {
      h?.unmount();
    }
    fresh?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('switches CGPA & Target Calculator cleanly between light and dark themes', async () => {
    const parsedDoc = new DOMParser().parseFromString(gradeHistoryHtml, 'text/html');
    document.body.innerHTML = parsedDoc.body.innerHTML;

    const ctx = new ContentScriptContext('test-cgpa-theme');
    const lightSettings = {
      ...DEFAULT_SETTINGS,
      features: { ...DEFAULT_SETTINGS.features, darkMode: false },
    };
    const handle = await mountCgpaCalcUi(ctx, document, lightSettings);
    const shadow = document.querySelector('vtop-helper-cgpa-calc')?.shadowRoot;
    const root = shadow?.querySelector('.vh-cgpa-root') as HTMLElement;
    const styleCss = shadow?.querySelector('style')?.textContent ?? '';

    expect(root.dataset.theme).toBe('light');
    expect(styleCss).toContain('.vh-cgpa-root[data-theme="light"]');

    handle?.update(DEFAULT_SETTINGS);
    expect(root.dataset.theme).toBe('dark');

    handle?.unmount();
    ctx.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('restricts detectPage and CGPA Calculator strictly to Grades and Grade History, never mounting on Credits Distribution or My Curriculum', async () => {
    // 1) My Credits Distribution (even if VTOP reuses #studentGradeView or .box)
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="core-container">
        <div id="main-section">
          <div class="box box-info">
            <div class="box-header"><h3 class="box-title">My Credits Distribution</h3></div>
            <div class="box-body">
              <form id="studentGradeView" action="/vtop/academics/common/StudentCreditDistribution">
                <div class="fixedTableContainer">
                  <table class="customTable">
                    <thead><tr class="tableHeader"><th>Course Category</th><th>Credits Required</th><th>Credits Earned</th></tr></thead>
                    <tbody><tr><td>Programme Core (PC)</td><td>60</td><td>24</td></tr></tbody>
                  </table>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    `;
    expect(vitapAdapter.detectPage(document)).toBe('dashboard');
    const ctxCredits = new ContentScriptContext('test-cgpa-credits-dist');
    const creditsHandle = await mountCgpaCalcUi(ctxCredits, document, DEFAULT_SETTINGS);
    expect(creditsHandle).toBeNull();
    expect(document.querySelector('vtop-helper-cgpa-calc')).toBeNull();
    ctxCredits.notifyInvalidated();

    // 2) My Curriculum (tabs like Programme Core / Programme Elective)
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="core-container">
        <div id="main-section">
          <div class="card">
            <div class="card-header"><h4 class="card-title">My Curriculum</h4></div>
            <div class="card-body">
              <ul class="nav nav-tabs">
                <li class="nav-item"><a class="nav-link active" href="#">Programme Core</a></li>
                <li class="nav-item"><a class="nav-link" href="#">Programme Elective</a></li>
              </ul>
              <div id="studentGradeView">
                <table class="table"><thead><tr><th>Category</th><th>Credits Required</th></tr></thead></table>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    expect(vitapAdapter.detectPage(document)).toBe('dashboard');
    const ctxCurr = new ContentScriptContext('test-cgpa-curriculum');
    const currHandle = await mountCgpaCalcUi(ctxCurr, document, DEFAULT_SETTINGS);
    expect(currHandle).toBeNull();
    expect(document.querySelector('vtop-helper-cgpa-calc')).toBeNull();
    ctxCurr.notifyInvalidated();

    // 3) Real Grade History and Grades still detect as 'grade-history' and mount cleanly
    document.body.innerHTML = `<div id="core-container">${gradeHistoryHtml}</div>`;
    expect(vitapAdapter.detectPage(document)).toBe('grade-history');

    document.body.innerHTML = `
      <div id="core-container">
        <div id="main-section">
          <form id="studentGradeView">
            <select id="semesterSubId"><option value="">-- Choose Semester --</option></select>
          </form>
        </div>
      </div>
    `;
    expect(vitapAdapter.detectPage(document)).toBe('grade-history');
    const ctxGrades = new ContentScriptContext('test-cgpa-real-grades');
    const gradesHandle = await mountCgpaCalcUi(ctxGrades, document, DEFAULT_SETTINGS);
    expect(gradesHandle).not.toBeNull();
    expect(document.querySelector('vtop-helper-cgpa-calc')).not.toBeNull();
    gradesHandle?.unmount();
    ctxGrades.notifyInvalidated();
    document.body.innerHTML = '';
  });

  it('preserves 0-credit courses in SGPA sliders (#25), mounts on #studentGradeHistory, and exposes Open Grade History fallback button (#23)', async () => {
    render(
      <CgpaCalcPanel
        gradeData={null}
        cachedGradeSummary={null}
        cachedCourses={[
          {
            courseCode: 'STS1001',
            courseTitle: 'Zero Credit Skill Course',
            courseType: 'THEORY',
            credits: 0,
            slot: 'A1',
            venue: '101',
            faculty: 'FAC1',
          },
          {
            courseCode: 'CSE1001',
            courseTitle: 'Core CS',
            courseType: 'THEORY',
            credits: 4,
            slot: 'B1',
            venue: '102',
            faculty: 'FAC2',
          },
        ]}
        settings={DEFAULT_SETTINGS}
      />,
    );

    const zeroRow = screen.getByTestId('slider-course-STS1001');
    const zeroCredits = zeroRow.querySelector('input[type="number"]') as HTMLInputElement;
    expect(zeroCredits.value).toBe('0');
    cleanup();

    // Manual banner shows Open Grade History trigger that clicks VTOP native StudentGradeHistory link
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="sidePanel">
        <a data-url="examinations/examGradeView/StudentGradeHistory" href="javascript:void(0);">Grade History</a>
      </div>
      <div id="core-container">
        <div id="main-section">
          <div id="studentGradeHistory">
            <select id="semesterSubId"><option value="">-- Choose --</option></select>
          </div>
        </div>
      </div>
    `;
    const historyLinkSpy = vi.fn();
    document
      .querySelector('a[data-url="examinations/examGradeView/StudentGradeHistory"]')
      ?.addEventListener('click', historyLinkSpy);

    expect(vitapAdapter.detectPage(document)).toBe('grade-history');
    const ctxHistory = new ContentScriptContext('test-cgpa-grade-history-id');
    const handle = await mountCgpaCalcUi(ctxHistory, document, DEFAULT_SETTINGS);
    expect(handle).not.toBeNull();

    const shadow = document.querySelector('vtop-helper-cgpa-calc')?.shadowRoot;
    const openBtn = [...(shadow?.querySelectorAll('button') ?? [])].find((b) =>
      /Open Grade History/i.test(b.textContent ?? ''),
    ) as HTMLButtonElement;
    expect(openBtn).not.toBeUndefined();
    openBtn.click();
    expect(historyLinkSpy).toHaveBeenCalledTimes(1);

    handle?.unmount();
    ctxHistory.notifyInvalidated();
    document.body.innerHTML = '';
  });
});
