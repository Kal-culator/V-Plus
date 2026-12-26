import { beforeEach, describe, expect, it } from 'vitest';
import { vitapAdapter } from '../../src/adapters/vitap';
import { renderMarksSummary } from '../../src/features/insights/marks';
import { applyPrivacyMode } from '../../src/features/privacy-mode';

const INTERLEAVED_MARKS_HTML = `
  <div id="main-section">
    <form id="studentMarkView">
      <div id="fixedTableContainer">
        <table class="customTable">
          <tbody>
            <tr class="tableHeader">
              <td>Sl.No.</td><td>ClassNbr</td><td>Course Code</td><td>Course Title</td>
              <td>Course Type</td><td>Course System</td><td>Faculty</td><td>Slot</td><td>Course Mode</td>
            </tr>
            <tr class="tableContent">
              <td>1</td><td>C1</td><td>CSE1022</td><td>Programming Logic</td><td>Embedded Theory</td>
              <td>FFCS</td><td>FAC1</td><td>A1</td><td>CBL</td>
            </tr>
            <tr class="tableContent">
              <td colspan="9">
                <table class="customTable-level1"><tbody>
                  <tr class="tableHeader-level1">
                    <td>Sl.No.</td><td>Mark Title</td><td>Max. Mark</td><td>Weightage %</td><td>Status</td><td>Scored Mark</td><td>Weightage Mark</td><td>Remark</td>
                  </tr>
                  <tr class="tableContent-level1">
                    <td>1</td><td>CAT1</td><td>50</td><td>20</td><td>Present</td><td>41.5</td><td>16.6</td><td>-</td>
                  </tr>
                </tbody></table>
              </td>
            </tr>
            <tr class="tableContent">
              <td>2</td><td>C2</td><td>ECS2003</td><td>Digital Circuits</td><td>Theory Only</td>
              <td>FFCS</td><td>FAC2</td><td>B1</td><td>CBL</td>
            </tr>
            <tr class="tableContent">
              <td colspan="9">
                <table class="customTable-level1"><tbody>
                  <tr class="tableHeader-level1">
                    <td>Sl.No.</td><td>Mark Title</td><td>Max. Mark</td><td>Weightage %</td><td>Status</td><td>Scored Mark</td><td>Weightage Mark</td><td>Remark</td>
                  </tr>
                  <tr class="tableContent-level1">
                    <td>1</td><td>CAT1</td><td>50</td><td>20</td><td>Present</td><td>37.25</td><td>14.9</td><td>-</td>
                  </tr>
                </tbody></table>
              </td>
            </tr>
            <tr class="tableContent">
              <td>3</td><td>C3</td><td>CSE1022</td><td>Programming Logic</td><td>Embedded Lab</td>
              <td>FFCS</td><td>FAC1</td><td>L1+L2</td><td>CBL</td>
            </tr>
            <tr class="tableContent">
              <td colspan="9">
                <table class="customTable-level1"><tbody>
                  <tr class="tableHeader-level1">
                    <td>Sl.No.</td><td>Mark Title</td><td>Max. Mark</td><td>Weightage %</td><td>Status</td><td>Scored Mark</td><td>Weightage Mark</td><td>Remark</td>
                  </tr>
                  <tr class="tableContent-level1">
                    <td>1</td><td>Lab 1</td><td>25</td><td>25</td><td>Present</td><td>21</td><td>21</td><td>-</td>
                  </tr>
                  <tr class="tableContent-level1">
                    <td>2</td><td>FAT</td><td>50</td><td>40</td><td>Present</td><td>40</td><td>32</td><td>-</td>
                  </tr>
                </tbody></table>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </form>
  </div>
`;

describe('Marks summary grouping, alignment, and privacy masking', () => {
  beforeEach(() => {
    delete document.documentElement.dataset.vtopPrivacy;
    delete document.documentElement.dataset.vtopPrivacyPeek;
    document.head.innerHTML = '';
    document.body.innerHTML = INTERLEAVED_MARKS_HTML;
  });

  it('pairs Theory and Lab by course code, enforces grid alignment & decimal precision, and expands/collapses all', () => {
    renderMarksSummary(document);

    const card = document.getElementById('vh-marks-card') as HTMLElement;
    expect(card).not.toBeNull();

    // Theory + Lab grouped adjacent: CSE1022 Theory -> CSE1022 Lab -> ECS2003 Theory
    const rows = [...card.querySelectorAll('details.vh-course')] as HTMLDetailsElement[];
    expect(rows).toHaveLength(3);
    const labels = rows.map((r) => r.querySelector('.vh-code')?.textContent?.trim());
    expect(labels[0]).toContain('CSE1022');
    expect(labels[0]).toContain('Theory');
    expect(labels[1]).toContain('CSE1022');
    expect(labels[1]).toContain('Lab');
    expect(labels[2]).toContain('ECS2003');

    // Consistent single-decimal formatting using overall posted marks (83.0%, (21+32)/(25+40)=81.5%, 74.5%)
    const pcts = rows.map((r) => r.querySelector('.vh-sum-pct')?.textContent?.trim());
    expect(pcts).toEqual(['83.0%', '81.5%', '74.5%']);
    expect(rows[0]!.textContent).toContain('Internals 16.6 / 20 posted');
    expect(rows[1]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[1]!.querySelector('.vh-exam')?.textContent).toBe('Internals 21 / 25 · Exam 32 / 40');
    expect(rows[2]!.textContent).toContain('Internals 14.9 / 20 posted');

    // No subtitle / average line in header
    expect(card.querySelector('.vh-card-sub')).toBeNull();
    const headText = card.querySelector('.vh-card-head')?.textContent ?? '';
    expect(headText).not.toMatch(/average|marks posted so far/i);

    // Expand all toggles <details>.open cleanly
    const expandBtn = [...card.querySelectorAll('button')].find((b) =>
      /Expand all/i.test(b.textContent ?? ''),
    ) as HTMLButtonElement;
    expandBtn.click();
    expect(rows.every((r) => r.open)).toBe(true);
    expect(expandBtn.textContent).toBe('Collapse all');

    // Shared CSS grid tracks on summary row
    const styleCss = document.getElementById('vh-insights-style')?.textContent ?? '';
    expect(styleCss).toContain('minmax(260px, 1.35fr) minmax(240px, 1.2fr) 76px auto');
  });

  it('masks row scores/percentages/bars in Privacy Mode, places Show All in card header, and syncs per-row eyes', () => {
    renderMarksSummary(document);
    applyPrivacyMode(
      document,
      { enabled: true, peek: false, includeIdentity: false },
      vitapAdapter,
    );

    const card = document.getElementById('vh-marks-card') as HTMLElement;
    expect(card.querySelector('.vh-card-sub')).toBeNull();
    expect(card.querySelector('.vh-card-head')?.textContent ?? '').not.toMatch(
      /average|marks posted so far/i,
    );

    // Show All button is seated inside Marks summary .vh-chips toolbar next to Expand all
    const chips = card.querySelector('.vh-card-head .vh-chips') as HTMLElement;
    const showAllBtn = chips.querySelector(
      '[data-vtop-privacy-toggle-all="true"]',
    ) as HTMLButtonElement;
    expect(showAllBtn).not.toBeNull();
    expect(showAllBtn.textContent).toBe('Show All');

    const rows = [...card.querySelectorAll('details.vh-course')] as HTMLDetailsElement[];
    const cseLab = rows[1]!;
    expect(cseLab.querySelector('.vh-sum-pct')?.textContent).toBe('••••');
    expect(cseLab.querySelector('.vh-overall')).toBeNull();
    expect(cseLab.textContent).toContain('Internals •••• · Exam ••••');
    expect(cseLab.textContent).not.toContain('81.5%');
    expect(cseLab.textContent).not.toContain('32 / 40');

    // Progress bar fill is neutralized (--w: 0) when masked
    const labBarFill = cseLab.querySelector('.vh-sum-mid .vh-bar > i') as HTMLElement;
    expect(labBarFill.style.getPropertyValue('--w')).toBe('0');

    // Clicking per-row eye peeks ONLY that course without toggling <details>.open
    const labEye = cseLab.querySelector('.vh-marks-eye') as HTMLButtonElement;
    expect(labEye).not.toBeNull();
    labEye.click();
    expect(cseLab.open).toBe(false);
    expect(cseLab.querySelector('.vh-sum-pct')?.textContent).toBe('81.5%');
    expect(cseLab.querySelector('.vh-exam')?.textContent).toBe('Internals 21 / 25 · Exam 32 / 40');
    expect(Number(labBarFill.style.getPropertyValue('--w'))).toBeCloseTo((53 / 65) * 100, 4);
    // Sibling row remains masked
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('••••');

    // Clicking Show All reveals BOTH summary rows AND native table rows
    showAllBtn.click();
    expect(showAllBtn.textContent).toBe('Hide All');
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('83.0%');
    expect(
      document
        .querySelector('#studentMarkView .tableContent-level1 td:nth-child(6)')
        ?.getAttribute('data-vtop-privacy-peeked'),
    ).toBe('true');

    // Clicking Hide All re-masks everything
    showAllBtn.click();
    expect(showAllBtn.textContent).toBe('Show All');
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('••••');
    expect(rows[1]!.querySelector('.vh-sum-pct')?.textContent).toBe('••••');

    // Disabling Privacy Mode restores unmasked marks cleanly
    applyPrivacyMode(
      document,
      { enabled: false, peek: false, includeIdentity: false },
      vitapAdapter,
    );
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('83.0%');
    expect(rows[1]!.querySelector('.vh-sum-pct')?.textContent).toBe('81.5%');
    expect(card.querySelector('[data-vtop-privacy-toolbar="true"]')).toBeNull();
  });

  it('tags host/style elements (#12) and omits the header average subtitle', () => {
    document.body.innerHTML = `
      <div id="main-section">
        <form id="studentMarkView">
          <table class="customTable">
            <tbody>
              <tr class="tableContent">
                <td>1</td><td>C1</td><td>CSE1001</td><td>Posted Course</td><td>Theory Only</td><td>FFCS</td><td>FAC1</td><td>A1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>CAT1</td><td>50</td><td>20</td><td>Present</td><td>40</td><td>16</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
              <tr class="tableContent">
                <td>2</td><td>C2</td><td>CSE1002</td><td>Unposted Course</td><td>Theory Only</td><td>FFCS</td><td>FAC2</td><td>B1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>FAT</td><td>100</td><td>0</td><td>Absent</td><td>0</td><td>0</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </div>
    `;
    renderMarksSummary(document);

    const card = document.getElementById('vh-marks-card') as HTMLElement;
    expect(card.getAttribute('data-vtop-helper-host')).toBe('true');
    expect(
      document.getElementById('vh-insights-style')?.getAttribute('data-vtop-helper-style'),
    ).toBe('insights');
    expect(card.querySelector('.vh-card-sub')).toBeNull();
    expect(card.querySelector('.vh-card-head')?.textContent ?? '').not.toMatch(
      /average|marks posted so far/i,
    );
  });

  it('includes posted FAT marks (including explicit 0/40) in progress bars, tones, and percentages with breakdown-only line', () => {
    document.body.innerHTML = `
      <div id="main-section">
        <form id="studentMarkView">
          <table class="customTable">
            <tbody>
              <tr class="tableContent">
                <td>1</td><td>C1</td><td>CSE2001</td><td>Internals Plus Exam A</td><td>Theory Only</td><td>FFCS</td><td>FAC1</td><td>A1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>Internals</td><td>60</td><td>60</td><td>Present</td><td>60</td><td>60</td><td>-</td></tr>
                    <tr class="tableContent-level1"><td>2</td><td>FAT</td><td>100</td><td>40</td><td>Present</td><td>60</td><td>24</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
              <tr class="tableContent">
                <td>2</td><td>C2</td><td>CSE2002</td><td>Internals Plus Exam B</td><td>Theory Only</td><td>FFCS</td><td>FAC2</td><td>B1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>Internals</td><td>60</td><td>60</td><td>Present</td><td>39.5</td><td>39.5</td><td>-</td></tr>
                    <tr class="tableContent-level1"><td>2</td><td>FAT</td><td>100</td><td>40</td><td>Present</td><td>65</td><td>26</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
              <tr class="tableContent">
                <td>3</td><td>C3</td><td>CSE2003</td><td>Explicit Zero Exam</td><td>Theory Only</td><td>FFCS</td><td>FAC3</td><td>C1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>Internals</td><td>60</td><td>60</td><td>Present</td><td>60</td><td>60</td><td>-</td></tr>
                    <tr class="tableContent-level1"><td>2</td><td>FAT</td><td>100</td><td>40</td><td>Absent</td><td>0</td><td>0</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
              <tr class="tableContent">
                <td>4</td><td>C4</td><td>CSE2004</td><td>Internals Only Course</td><td>Theory Only</td><td>FFCS</td><td>FAC4</td><td>D1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>Internals</td><td>60</td><td>60</td><td>Present</td><td>48</td><td>48</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
              <tr class="tableContent">
                <td>5</td><td>C5</td><td>CSE2005</td><td>Unposted Blank FAT</td><td>Theory Only</td><td>FFCS</td><td>FAC5</td><td>E1</td><td>CBL</td>
              </tr>
              <tr class="tableContent">
                <td colspan="9">
                  <table class="customTable-level1"><tbody>
                    <tr class="tableHeader-level1"><td>1</td><td>Mark Title</td><td>Max</td><td>Wt</td><td>Status</td><td>Scored</td><td>WMark</td><td>Rem</td></tr>
                    <tr class="tableContent-level1"><td>1</td><td>Internals</td><td>60</td><td>60</td><td>Present</td><td>60</td><td>60</td><td>-</td></tr>
                    <tr class="tableContent-level1"><td>2</td><td>FAT</td><td>100</td><td>40</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>
                  </tbody></table>
                </td>
              </tr>
            </tbody>
          </table>
        </form>
      </div>
    `;

    renderMarksSummary(document);

    const card = document.getElementById('vh-marks-card') as HTMLElement;
    const rows = [...card.querySelectorAll('details.vh-course')] as HTMLDetailsElement[];
    expect(rows).toHaveLength(5);

    // 1) 60/60 + 24/40 => 84.0%, breakdown line only, good tone
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('84.0%');
    expect(rows[0]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[0]!.querySelector('.vh-exam')?.textContent).toBe('Internals 60 / 60 · Exam 24 / 40');
    expect(rows[0]!.querySelector('.vh-sum-mid .vh-bar > i')?.getAttribute('data-vh-w')).toBe('84');
    expect(rows[0]!.style.getPropertyValue('--tone')).toBe('var(--vh-good)');

    // 2) 39.5/60 + 26/40 => 65.5%, breakdown line only, warn tone
    expect(rows[1]!.querySelector('.vh-sum-pct')?.textContent).toBe('65.5%');
    expect(rows[1]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[1]!.querySelector('.vh-exam')?.textContent).toBe('Internals 39.5 / 60 · Exam 26 / 40');
    expect(rows[1]!.querySelector('.vh-sum-mid .vh-bar > i')?.getAttribute('data-vh-w')).toBe('65.5');
    expect(rows[1]!.style.getPropertyValue('--tone')).toBe('var(--vh-warn)');

    // 3) Explicit 0/40 exam posted => 60.0% (NOT 100.0%), breakdown line only, warn tone
    expect(rows[2]!.querySelector('.vh-sum-pct')?.textContent).toBe('60.0%');
    expect(rows[2]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[2]!.querySelector('.vh-exam')?.textContent).toBe('Internals 60 / 60 · Exam 0 / 40');
    expect(rows[2]!.querySelector('.vh-sum-mid .vh-bar > i')?.getAttribute('data-vh-w')).toBe('60');
    expect(rows[2]!.style.getPropertyValue('--tone')).toBe('var(--vh-warn)');

    // 4) Internals only => 48 / 60 = 80.0%, keeps existing display
    expect(rows[3]!.querySelector('.vh-sum-pct')?.textContent).toBe('80.0%');
    expect(rows[3]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[3]!.querySelector('.vh-internals')?.textContent).toBe('Internals 48 / 60 posted');
    expect(rows[3]!.querySelector('.vh-exam')?.textContent).toBe('Exam: not posted yet');

    // 5) Blank "-" FAT row with weight 40 is treated as NOT posted => 100.0%
    expect(rows[4]!.querySelector('.vh-sum-pct')?.textContent).toBe('100.0%');
    expect(rows[4]!.querySelector('.vh-overall')).toBeNull();
    expect(rows[4]!.querySelector('.vh-internals')?.textContent).toBe('Internals 60 / 60 posted');
    expect(rows[4]!.querySelector('.vh-exam')?.textContent).toBe('Exam: not posted yet');

    // Header has no average/posted subtitle
    expect(card.querySelector('.vh-card-sub')).toBeNull();
    expect(card.querySelector('.vh-card-head')?.textContent ?? '').not.toMatch(
      /average|marks posted so far/i,
    );
  });
});
