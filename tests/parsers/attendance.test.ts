import { describe, expect, it } from 'vitest';
import { parseAttendance } from '../../src/parsers/attendance';
import attendanceHtml from '../fixtures/attendance.html?raw';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('attendance DOM parser', () => {
  it('parses semester, courses, theory vs lab types, session weight, and double-dash titles from real VTOP HTML', () => {
    const doc = makeDoc(attendanceHtml);
    const result = parseAttendance(doc);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.semesterLabel).toBe('Winter Semester 2026-27 - AMR');
    expect(result.data.courses).toHaveLength(5);

    expect(result.data.courses[0]).toMatchObject({
      courseCode: 'CSE1005',
      courseTitle: 'Software Engineering',
      courseType: 'THEORY',
      classId: 'AP2026275000144',
      slot: 'A2+TA2+TAA2',
      venue: '511',
      attended: 3,
      total: 3,
      reportedPercent: 100,
      defaultSessionWeight: 1,
    });

    // Zero classes case
    expect(result.data.courses[1]).toMatchObject({
      courseCode: 'CSE1021',
      attended: 0,
      total: 0,
      reportedPercent: 0,
    });

    // Lab block L3+L4 defaults to weight 2
    expect(result.data.courses[3]).toMatchObject({
      courseCode: 'MAT1010',
      courseTitle: 'Probability and Statistics',
      courseType: 'LAB',
      slot: 'L3+L4',
      venue: '121',
      attended: 2,
      total: 2,
      defaultSessionWeight: 2,
    });

    // Title containing " - " preserves full title cleanly
    expect(result.data.courses[4]).toMatchObject({
      courseCode: 'STS2011',
      courseTitle: 'Qualitative and Quantitative Skills Practice - II',
      courseType: 'THEORY',
      attended: 6,
      total: 8,
    });
  });

  it('returns { ok: false } gracefully when attendance table is missing or empty', () => {
    expect(parseAttendance(makeDoc('<div id="viewStudentAttendance"></div>'))).toEqual({
      ok: false,
      reason: 'attendance-table-not-found',
    });

    const emptyRows = makeDoc(
      '<table id="AttendanceDetailDataTable"><tbody><tr><td colspan="10">No data</td></tr></tbody></table>',
    );
    expect(parseAttendance(emptyRows)).toEqual({
      ok: false,
      reason: 'no-attendance-rows',
    });
  });

  it('accurately detects Lab (2x) from LAB/ELA/LO or L-slots and Theory (1x) even with MATLAB/Scalable in titles', () => {
    const doc = makeDoc(`
      <div id="viewStudentAttendance">
        <select id="semesterSubId">
          <option value="AP2026275" selected="selected">Winter 2026-27</option>
        </select>
        <table id="AttendanceDetailDataTable">
          <tbody>
            <tr>
              <td>1</td><td>Gen</td>
              <td>CSE3001 - Programming with MATLAB - Theory Only</td>
              <td>AP1 - A1+TA1 - 101</td>
              <td>FAC</td><td>5</td><td>6</td><td>83%</td><td>-</td>
            </tr>
            <tr>
              <td>2</td><td>Gen</td>
              <td>CSE3002 - Scalable Computing - ETH</td>
              <td>AP2 - B1+TB1 - 102</td>
              <td>FAC</td><td>4</td><td>5</td><td>80%</td><td>-</td>
            </tr>
            <tr>
              <td>3</td><td>Gen</td>
              <td>CSE3003 - Deep Learning Lab - ELA</td>
              <td>AP3 - L11+L12+L31+L32 - 201</td>
              <td>FAC</td><td>8</td><td>10</td><td>80%</td><td>-</td>
            </tr>
            <tr>
              <td>4</td><td>Gen</td>
              <td>PHY1001 - Engineering Mechanics - LO</td>
              <td>AP4 - C1 - 202</td>
              <td>FAC</td><td>4</td><td>4</td><td>100%</td><td>-</td>
            </tr>
            <tr>
              <td>5</td><td>Gen</td>
              <td>CSE3004 - Robotics Studio - Practical</td>
              <td>AP5 - L21+L22 - 203</td>
              <td>FAC</td><td>2</td><td>4</td><td>50%</td><td>-</td>
            </tr>
          </tbody>
        </table>
      </div>
    `);

    const result = parseAttendance(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.courses[0]).toMatchObject({
      courseCode: 'CSE3001',
      courseType: 'THEORY',
      defaultSessionWeight: 1,
    });
    expect(result.data.courses[1]).toMatchObject({
      courseCode: 'CSE3002',
      courseType: 'THEORY',
      defaultSessionWeight: 1,
    });
    expect(result.data.courses[2]).toMatchObject({
      courseCode: 'CSE3003',
      courseType: 'LAB',
      defaultSessionWeight: 2,
    });
    expect(result.data.courses[3]).toMatchObject({
      courseCode: 'PHY1001',
      courseType: 'LAB',
      defaultSessionWeight: 2,
    });
    expect(result.data.courses[4]).toMatchObject({
      courseCode: 'CSE3004',
      courseType: 'LAB',
      defaultSessionWeight: 2,
    });
  });

  it('handles 2-part course titles with "to" without false Theory classification (#21) and parses 8-column attendance tables (#29)', () => {
    const doc = makeDoc(`
      <div id="viewStudentAttendance">
        <table id="AttendanceDetailDataTable">
          <tbody>
            <tr>
              <td>1</td><td>Gen</td>
              <td>CSE1001 - Intro to Computing</td>
              <td>AP1 - A1 - 101</td>
              <td>FAC1</td><td>8</td><td>10</td><td>80%</td>
            </tr>
            <tr>
              <td>2</td><td>Gen</td>
              <td>CSE1002 - Intro to Robotics</td>
              <td>AP2 - L1+L2 - 102</td>
              <td>FAC2</td><td>4</td><td>4</td><td>100%</td>
            </tr>
          </tbody>
        </table>
      </div>
    `);

    const result = parseAttendance(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.courses).toHaveLength(2);
    expect(result.data.courses[0]).toMatchObject({
      courseCode: 'CSE1001',
      courseTitle: 'Intro to Computing',
      courseTypeLabel: '',
      courseType: 'OTHER',
      defaultSessionWeight: 1,
      debarStatus: '-',
    });
    // Lab slot still resolves to LAB (2x) cleanly even on 2-part title & 8-column table
    expect(result.data.courses[1]).toMatchObject({
      courseCode: 'CSE1002',
      courseTitle: 'Intro to Robotics',
      courseType: 'LAB',
      defaultSessionWeight: 2,
      debarStatus: '-',
    });
  });
});
