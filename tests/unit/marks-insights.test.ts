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

    // Consistent single-decimal formatting (83.0%, 84.0%, 74.5%)
    const pcts = rows.map((r) => r.querySelector('.vh-sum-pct')?.textContent?.trim());
    expect(pcts).toEqual(['83.0%', '84.0%', '74.5%']);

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

  it('masks header average, row scores/percentages/bars in Privacy Mode, places Show All in card header, and syncs per-row eyes', () => {
    renderMarksSummary(document);
    applyPrivacyMode(
      document,
      { enabled: true, peek: false, includeIdentity: false },
      vitapAdapter,
    );

    const card = document.getElementById('vh-marks-card') as HTMLElement;
    const sub = card.querySelector('.vh-card-sub') as HTMLElement;
    expect(sub.textContent).toContain('average •••• of the marks posted so far');
    expect(sub.textContent).not.toContain('80.5');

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
    expect(cseLab.textContent).toContain('Internals •••• / •• posted');
    expect(cseLab.textContent).toContain('Exam ••••');
    expect(cseLab.textContent).not.toContain('84.0%');
    expect(cseLab.textContent).not.toContain('32 / 40');

    // Progress bar fill is neutralized (--w: 0) when masked
    const labBarFill = cseLab.querySelector('.vh-sum-mid .vh-bar > i') as HTMLElement;
    expect(labBarFill.style.getPropertyValue('--w')).toBe('0');

    // Clicking per-row eye peeks ONLY that course without toggling <details>.open
    const labEye = cseLab.querySelector('.vh-marks-eye') as HTMLButtonElement;
    expect(labEye).not.toBeNull();
    labEye.click();
    expect(cseLab.open).toBe(false);
    expect(cseLab.querySelector('.vh-sum-pct')?.textContent).toBe('84.0%');
    expect(cseLab.textContent).toContain('Internals 21 / 25 posted');
    expect(cseLab.textContent).toContain('Exam 32 / 40');
    expect(labBarFill.style.getPropertyValue('--w')).toBe('84');
    // Sibling row remains masked
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('••••');

    // Clicking Show All reveals BOTH summary rows + header average AND native table rows
    showAllBtn.click();
    expect(showAllBtn.textContent).toBe('Hide All');
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('83.0%');
    expect(sub.textContent).toContain('80.5%');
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
    expect(sub.textContent).toContain('average •••• of the marks posted so far');

    // Disabling Privacy Mode restores unmasked marks cleanly
    applyPrivacyMode(
      document,
      { enabled: false, peek: false, includeIdentity: false },
      vitapAdapter,
    );
    expect(rows[0]!.querySelector('.vh-sum-pct')?.textContent).toBe('83.0%');
    expect(rows[1]!.querySelector('.vh-sum-pct')?.textContent).toBe('84.0%');
    expect(sub.textContent).toContain('80.5%');
    expect(card.querySelector('[data-vtop-privacy-toolbar="true"]')).toBeNull();
  });

  it('excludes unposted courses from header average, handles zero-posted fallback (#22), and tags host/style elements (#12)', () => {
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
    expect(card.querySelector('.vh-card-sub')?.textContent).toBe(
      '2 courses · average 80% of the marks posted so far',
    );

    // When ALL courses have w === 0 (unposted internals), display clean fallback subtitle
    card.remove();
    document.querySelector('#studentMarkView .tableContent-level1 td:nth-child(4)')!.textContent = '0';
    renderMarksSummary(document);
    expect(document.querySelector('#vh-marks-card .vh-card-sub')?.textContent).toBe(
      '2 courses · no marks posted yet',
    );
  });
});
