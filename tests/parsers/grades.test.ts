import { describe, expect, it } from 'vitest';
import { parseGradeHistory } from '../../src/parsers/grades';
import gradeHistoryHtml from '../fixtures/grade-history.html?raw';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('grade history DOM parser', () => {
  it('parses CGPA summary, earned vs graded credits (excluding P), and completed courses', () => {
    const doc = makeDoc(gradeHistoryHtml);
    const result = parseGradeHistory(doc);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.creditsRegistered).toBe(42);
    expect(result.data.creditsEarned).toBe(42);
    expect(result.data.gradedCredits).toBe(40);
    expect(result.data.cgpa).toBe(7.53);
    expect(result.data.gradeCounts).toEqual({
      S: 0,
      A: 2,
      B: 4,
      C: 4,
      D: 1,
      E: 0,
      F: 0,
      N: 0,
    });

    expect(result.data.courses).toHaveLength(12);
    expect(result.data.courses[0]).toMatchObject({
      courseCode: 'CSE1012',
      courseTitle: 'Problem Solving using Python',
      courseType: 'ETL',
      credits: 4,
      grade: 'B',
      gradePoint: 8,
    });

    // Non-graded Pass course MGT1001 has gradePoint: null
    const passCourse = result.data.courses.find((c) => c.courseCode === 'MGT1001');
    expect(passCourse).toMatchObject({
      credits: 2,
      grade: 'P',
      gradePoint: null,
    });
  });

  it('returns { ok: false } gracefully when grade history form or CGPA summary is missing', () => {
    expect(parseGradeHistory(makeDoc('<div>Not grades</div>'))).toEqual({
      ok: false,
      reason: 'grade-history-not-found',
    });

    const noCgpa = makeDoc('<form id="studentGradeView"></form>');
    expect(parseGradeHistory(noCgpa)).toEqual({
      ok: false,
      reason: 'no-grade-summary',
    });
  });

  it('extracts CGPA summary even with preceding .box tables, header rows in tbody, or outside #studentGradeView form', () => {
    const doc = makeDoc(`
      <div id="main-section">
        <form id="studentGradeView"></form>
        <div class="box">
          <div class="box-header"><h3 class="box-title">Notice</h3></div>
          <table class="table"><tbody><tr><td>Note</td><td>1</td><td>2</td></tr></tbody></table>
        </div>
        <div class="box">
          <div class="box-header"><h3 class="box-title">CGPA Details</h3></div>
          <table class="table table-bordered">
            <tbody>
              <tr>
                <th>Credits Registered</th>
                <th>Credits Earned</th>
                <th>CGPA</th>
                <th>S Grades</th>
                <th>A Grades</th>
                <th>B Grades</th>
                <th>C Grades</th>
                <th>D Grades</th>
                <th>E Grades</th>
                <th>F Grades</th>
                <th>N Grades</th>
              </tr>
              <tr>
                <td> 64.0 </td>
                <td> 62.0 </td>
                <td> 8.74 </td>
                <td>4</td><td>6</td><td>5</td><td>2</td><td>0</td><td>0</td><td>0</td><td>0</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `);

    const result = parseGradeHistory(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.creditsRegistered).toBe(64);
    expect(result.data.creditsEarned).toBe(62);
    expect(result.data.gradedCredits).toBe(62);
    expect(result.data.cgpa).toBe(8.74);
    expect(result.data.gradeCounts.S).toBe(4);
  });

  it('supports bare single-letter grade headers, scopes fallback course table to avoid double-counting (#24), and parses #studentGradeHistory (#23)', () => {
    const doc = makeDoc(`
      <div id="studentGradeHistory">
        <div class="box">
          <div class="box-header"><h3 class="box-title">CGPA Details</h3></div>
          <table class="table">
            <thead>
              <tr>
                <th>Credits Registered</th><th>Credits Earned</th><th>CGPA</th>
                <th>S</th><th>A</th><th>B</th><th>C</th><th>D</th><th>E</th><th>F</th><th>N</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>20</td><td>20</td><td>9.5</td><td>1</td><td>1</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td></tr>
            </tbody>
          </table>
        </div>
        <div class="box">
          <div class="box-header"><h3 class="box-title">Unrelated Table</h3></div>
          <table class="table">
            <tbody>
              <tr class="tableContent">
                <td>1</td><td>FAKE999</td><td>Wrong Table Row</td><td>TH</td><td>4.0</td><td>C</td><td>Dec 2026</td><td>Declared</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="box">
          <div class="box-header"><h3 class="box-title">Effective Grades</h3></div>
          <table class="table">
            <thead>
              <tr><th>Sl.No</th><th>Course Code</th><th>Course Title</th><th>Type</th><th>Credits</th><th>Grade</th><th>Exam Month</th><th>Declared</th></tr>
            </thead>
            <tbody>
              <tr class="tableContent">
                <td>1</td><td>CSE1001</td><td>Python</td><td>TH</td><td>4.0</td><td>S</td><td>Dec 2026</td><td>Declared</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `);

    const result = parseGradeHistory(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.cgpa).toBe(9.5);
    expect(result.data.gradeCounts.S).toBe(1);
    expect(result.data.gradeCounts.A).toBe(1);
    expect(result.data.courses).toHaveLength(1);
    expect(result.data.courses[0]?.courseCode).toBe('CSE1001');
  });
});
