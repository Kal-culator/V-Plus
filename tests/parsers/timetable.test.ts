import { describe, expect, it } from 'vitest';
import { parseTimetable } from '../../src/parsers/timetable';
import timetableHtml from '../fixtures/timetable.html?raw';

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('timetable DOM parser', () => {
  it('parses semester, registered courses, and scheduled Theory + Lab slots from real VTOP timetable HTML', () => {
    const doc = makeDoc(timetableHtml);
    const result = parseTimetable(doc);

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.semesterLabel).toBe('Winter Semester 2026-27');
    expect(result.data.totalCredits).toBe(10);
    expect(result.data.courses).toHaveLength(5);

    const matLabCourse = result.data.courses.find(
      (c) => c.courseCode === 'MAT1010' && c.courseType === 'LAB',
    );
    expect(matLabCourse).toMatchObject({
      courseCode: 'MAT1010',
      courseTitle: 'Probability and Statistics',
      courseType: 'LAB',
      credits: 1,
      slot: 'L3+L4',
      venue: '121-CB',
      faculty: 'FACULTY_MAT_LAB',
    });

    // Theory slot on TUE at 09:00-09:50 (A1-STS2011-TH-324-CB-ALL)
    const stsTue = result.data.slots.find(
      (s) => s.day === 'TUE' && s.slot === 'A1',
    );
    expect(stsTue).toEqual({
      courseCode: 'STS2011',
      courseTitle: 'Qualitative and Quantitative Skills Practice - II',
      courseType: 'THEORY',
      slot: 'A1',
      day: 'TUE',
      startTime: '09:00',
      endTime: '09:50',
      venue: '324-CB',
      faculty: 'FACULTY_STS',
    });

    // Theory slot on TUE afternoon 15:00-15:50 (A2-CSE1005-TH-511-CB-ALL)
    const seTue = result.data.slots.find(
      (s) => s.day === 'TUE' && s.slot === 'A2',
    );
    expect(seTue).toEqual({
      courseCode: 'CSE1005',
      courseTitle: 'Software Engineering',
      courseType: 'THEORY',
      slot: 'A2',
      day: 'TUE',
      startTime: '15:00',
      endTime: '15:50',
      venue: '511-CB',
      faculty: 'FACULTY_SE',
    });

    // Consecutive Lab slots L3 (09:50-10:40) + L4 (10:40-11:30) across VTOP '--' spacer merge into ONE L3+L4 block (09:50-11:30)
    expect(result.data.slots.find((s) => s.day === 'TUE' && s.slot === 'L3')).toBeUndefined();
    expect(result.data.slots.find((s) => s.day === 'TUE' && s.slot === 'L4')).toBeUndefined();
    const mergedLab = result.data.slots.find(
      (s) => s.day === 'TUE' && s.slot === 'L3+L4',
    );
    expect(mergedLab).toEqual({
      courseCode: 'MAT1010',
      courseTitle: 'Probability and Statistics',
      courseType: 'LAB',
      slot: 'L3+L4',
      day: 'TUE',
      startTime: '09:50',
      endTime: '11:30',
      venue: '121-CB',
      faculty: 'FACULTY_MAT_LAB',
    });
  });

  it('merges consecutive 2-slot labs (L9+L10, L25+L26) across VTOP -- spacer columns with :01/:41/:51 timestamps and strips spacers', () => {
    const html = `
      <div id="studentTimeTable">
        <select id="semesterSubId"><option value="AP2026275" selected>Winter Semester 2026-27</option></select>
      </div>
      <div id="loadMyFragment">
        <table class="tt-table">
          <tbody>
            <tr>
              <td><input type="checkbox" checked></td><td>1</td><td>General</td>
              <td><div>CSE2008 - Operating Systems</div><div>( Embedded Lab )</div></td>
              <td>0 0 2 0 1.0</td><td>-</td><td>Regular</td><td>AP1</td>
              <td><div>L9+L10 - </div><div>214-CB</div></td>
              <td><div>DR_OS - </div><div>SCOPE</div></td>
              <td>-</td><td>-</td><td>-</td>
            </tr>
            <tr>
              <td><input type="checkbox" checked></td><td>2</td><td>General</td>
              <td><div>CSE2007 - Database Management Systems</div><div>( Embedded Lab )</div></td>
              <td>0 0 2 0 1.0</td><td>-</td><td>Regular</td><td>AP2</td>
              <td><div>L25+L26 - </div><div>310-CB</div></td>
              <td><div>DR_DB - </div><div>SCOPE</div></td>
              <td>-</td><td>-</td><td>-</td>
            </tr>
          </tbody>
        </table>
      </div>
      <table id="timeTableStyle">
        <tbody>
          <tr>
            <td rowspan="2">THEORY</td><td>Start</td>
            <td>08:00</td><td>09:00</td><td>09:01</td><td>10:00</td><td>10:01</td><td>11:00</td>
          </tr>
          <tr>
            <td>End</td>
            <td>08:50</td><td>09:50</td><td>09:51</td><td>10:50</td><td>10:51</td><td>11:50</td>
          </tr>
          <tr>
            <td rowspan="2">LAB</td><td>Start</td>
            <td>08:00</td><td>08:50</td><td>08:51</td><td>09:50</td><td>09:51</td><td>10:40</td>
          </tr>
          <tr>
            <td>End</td>
            <td>08:50</td><td>09:40</td><td>09:41</td><td>10:40</td><td>10:41</td><td>11:30</td>
          </tr>
          <tr>
            <td rowspan="2">WED</td><td>THEORY</td>
            <td>TGG1</td><td>D1</td><td>-</td><td>F1</td><td>-</td><td>E1</td>
          </tr>
          <tr>
            <td>LAB</td>
            <td>L7</td><td>L8</td><td>--</td><td>L9-CSE2008-ELA-214-CB-ALL</td><td>--</td><td>L10-CSE2008-ELA-214-CB-ALL</td>
          </tr>
          <tr>
            <td rowspan="2">SAT</td><td>THEORY</td>
            <td>TDD1</td><td>E1</td><td>-</td><td>C1</td><td>-</td><td>TF1</td>
          </tr>
          <tr>
            <td>LAB</td>
            <td>L25-CSE2007-ELA-310-CB-ALL</td><td>L26-CSE2007-ELA-310-CB-ALL</td><td>--</td><td>L27</td><td>--</td><td>L28</td>
          </tr>
        </tbody>
      </table>
    `;
    const result = parseTimetable(makeDoc(html));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.slots).toHaveLength(2);
    expect(result.data.slots).toContainEqual({
      courseCode: 'CSE2008',
      courseTitle: 'Operating Systems',
      courseType: 'LAB',
      slot: 'L9+L10',
      day: 'WED',
      startTime: '09:50',
      endTime: '11:30',
      venue: '214-CB',
      faculty: 'DR_OS',
    });
    expect(result.data.slots).toContainEqual({
      courseCode: 'CSE2007',
      courseTitle: 'Database Management Systems',
      courseType: 'LAB',
      slot: 'L25+L26',
      day: 'SAT',
      startTime: '08:00',
      endTime: '09:40',
      venue: '310-CB',
      faculty: 'DR_DB',
    });
  });

  it('does not merge lab slots across a 10-minute break or differing courseCode/venue', () => {
    const html = `
      <table id="timeTableStyle">
        <tbody>
          <tr>
            <td rowspan="2">THEORY</td><td>Start</td>
            <td>08:00</td><td>09:00</td><td>09:01</td><td>10:00</td><td>10:01</td><td>11:00</td>
          </tr>
          <tr>
            <td>End</td>
            <td>08:50</td><td>09:50</td><td>09:51</td><td>10:50</td><td>10:51</td><td>11:50</td>
          </tr>
          <tr>
            <td rowspan="2">LAB</td><td>Start</td>
            <td>08:00</td><td>08:50</td><td>08:51</td><td>09:50</td><td>09:51</td><td>10:40</td>
          </tr>
          <tr>
            <td>End</td>
            <td>08:50</td><td>09:40</td><td>09:41</td><td>10:40</td><td>10:41</td><td>11:30</td>
          </tr>
          <tr>
            <td rowspan="2">TUE</td><td>THEORY</td>
            <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>
          </tr>
          <tr>
            <td>LAB</td>
            <td>L1-CSE1001-ELA-101-CB-ALL</td><td>L2-CSE1001-ELA-102-CB-ALL</td><td>--</td><td>L3-CSE1001-ELA-102-CB-ALL</td><td>--</td><td>L4-CSE1002-ELA-102-CB-ALL</td>
          </tr>
        </tbody>
      </table>
    `;
    const result = parseTimetable(makeDoc(html));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.slots.map((s) => `${s.slot}:${s.courseCode}:${s.venue}`)).toEqual([
      'L1:CSE1001:101-CB',
      'L2:CSE1001:102-CB',
      'L3:CSE1001:102-CB',
      'L4:CSE1002:102-CB',
    ]);
  });

  it('distinguishes Theory vs Lab faculty/title when same courseCode has both components', () => {
    const doc = makeDoc(timetableHtml);
    const result = parseTimetable(doc);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const matTheory = result.data.slots.find(
      (s) => s.day === 'WED' && s.courseCode === 'MAT1010' && s.courseType === 'THEORY',
    );
    const matLab = result.data.slots.find(
      (s) => s.day === 'TUE' && s.courseCode === 'MAT1010' && s.courseType === 'LAB',
    );

    expect(matTheory?.faculty).toBe('FACULTY_MAT_TH');
    expect(matTheory?.venue).toBe('324-CB');
    expect(matLab?.faculty).toBe('FACULTY_MAT_LAB');
    expect(matLab?.venue).toBe('121-CB');
  });

  it('falls back gracefully with ok: false when #timeTableStyle is missing or unparseable', () => {
    const emptyDoc = makeDoc('<div id="studentTimeTable"><div id="loadMyFragment"></div></div>');
    expect(parseTimetable(emptyDoc)).toEqual({
      ok: false,
      reason: 'timetable-grid-not-found',
    });

    const brokenTableDoc = makeDoc('<table id="timeTableStyle"><tbody><tr><td>Bad</td></tr></tbody></table>');
    expect(parseTimetable(brokenTableDoc)).toEqual({
      ok: false,
      reason: 'invalid-timetable-structure',
    });
  });

  it('zero-pads single-digit hours (#28) and infers semesterId from ClassNbr prefixes (#16)', () => {
    const html = `
      <div id="studentTimeTable">
        <select id="semesterSubId">
          <option value="">-- Choose Semester --</option>
          <option value="AP2026275">Winter Semester 2026-27</option>
        </select>
        <table class="tt-table">
          <tbody>
            <tr>
              <td><input type="checkbox" checked></td><td>1</td><td>General</td>
              <td><div>CSE1005 - Software Engineering</div><div>( Theory Only )</div></td>
              <td>3 0 0 0 3.0</td><td>-</td><td>Regular</td><td>AP2026275000144</td>
              <td><div>A1 -</div><div>122-CB</div></td>
              <td><div>FAC1</div></td>
              <td>-</td><td>-</td><td>-</td>
            </tr>
          </tbody>
        </table>
      </div>
      <table id="timeTableStyle">
        <tbody>
          <tr><td rowspan="2">THEORY</td><td>Start</td><td>8:00</td><td>9:00</td></tr>
          <tr><td>End</td><td>8:50</td><td>9:50</td></tr>
          <tr><td rowspan="2">LAB</td><td>Start</td><td>8:00</td><td>9:50</td></tr>
          <tr><td>End</td><td>8:50</td><td>10:40</td></tr>
          <tr><td rowspan="2">TUE</td><td>THEORY</td><td>A1-CSE1005-TH-122-CB-ALL</td><td>-</td></tr>
          <tr><td>LAB</td><td>-</td><td>-</td></tr>
        </tbody>
      </table>
    `;

    const result = parseTimetable(makeDoc(html));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.semesterId).toBe('AP2026275');
    expect(result.data.semesterLabel).toBe('Winter Semester 2026-27');
    expect(result.data.slots[0]).toMatchObject({
      courseCode: 'CSE1005',
      startTime: '08:00',
      endTime: '08:50',
    });
  });
});
