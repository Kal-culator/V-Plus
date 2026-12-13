import { render } from 'preact';
import { useState } from 'preact/hooks';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root';
import {
  calculateAttendance,
  type AttendanceCalcResult,
} from '../../core/calculators/attendance';
import { updateSettings } from '../../core/storage/client';
import type { ExtensionSettings } from '../../core/storage/schema';
import {
  parseAttendance,
  type ParsedAttendanceCourse,
  type ParsedAttendanceData,
} from '../../parsers/attendance';
import {
  createDocumentMountState,
  mountDocumentSingleton,
} from '../shared/mountSingleton';

const LOCKED_TARGET_PERCENT = 75;

const ATTENDANCE_SHADOW_CSS = `
  :host {
    display: block !important;
    width: 100% !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    clear: both !important;
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  .vh-att-root {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow-x: hidden;
    margin: 12px 0 20px;
    padding: 18px;
    border-radius: 14px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: var(--vh-surface, #111827);
    color: var(--vh-text, #f1f5f9);
    box-shadow: 0 12px 32px rgba(2, 6, 23, 0.36);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    font-size: 12px;
  }

  .vh-att-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 12px;
  }

  .vh-att-title {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #f8fafc;
  }

  .vh-att-sub {
    margin: 3px 0 0;
    color: var(--vh-text-muted, #94a3b8);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .vh-att-toolbar {
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 14px;
    padding: 10px 14px;
    margin-bottom: 14px;
    border-radius: 12px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: rgba(17, 24, 39, 0.78);
  }

  .vh-att-target-badge {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 8px;
    border: 0;
    background: rgba(56, 189, 248, 0.12);
    color: #7dd3fc;
    font-size: 12px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .vh-att-field {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    font-weight: 600;
    color: #cbd5e1;
    cursor: pointer;
  }

  .vh-att-field input[type="checkbox"] {
    accent-color: #38bdf8;
    width: 15px;
    height: 15px;
    cursor: pointer;
  }

  .vh-att-btn {
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(17, 24, 39, 0.85);
    color: var(--vh-text, #f1f5f9);
    border-radius: 9px;
    padding: 7px 11px;
    min-width: 34px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    cursor: pointer;
    transition: border-color 150ms ease, background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
  }

  .vh-att-btn:hover:not(:disabled) {
    border-color: rgba(56, 189, 248, 0.55);
    background: rgba(56, 189, 248, 0.14);
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.16);
  }

  .vh-att-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr));
    gap: 16px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
  }

  .vh-nine-ptr-badge {
    font-size: 11px;
    font-weight: 700;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(34, 197, 94, 0.14);
    color: #22c55e;
    border: 0;
    white-space: nowrap;
  }

  .vh-att-filters {
    margin-left: auto;
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .vh-att-filter-btn {
    border: 1px solid transparent;
    background: rgba(148, 163, 184, 0.08);
    color: #94a3b8;
    border-radius: 8px;
    padding: 5px 11px;
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
  }

  .vh-att-filter-btn:hover {
    color: #f1f5f9;
    border-color: rgba(148, 163, 184, 0.35);
  }

  .vh-att-filter-btn[aria-pressed="true"] {
    background: rgba(56, 189, 248, 0.16);
    border-color: rgba(56, 189, 248, 0.45);
    color: #f8fafc;
  }

  .vh-att-empty {
    grid-column: 1 / -1;
    padding: 20px;
    border-radius: 12px;
    border: 1px dashed rgba(148, 163, 184, 0.22);
    color: #94a3b8;
    text-align: center;
    font-size: 12.5px;
  }

  .vh-att-row {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: space-between;
    gap: 14px;
    padding: 18px;
    border-radius: 12px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: #090d16;
    transition: border-color 150ms ease, background-color 150ms ease;
  }

  .vh-att-row:hover {
    border-color: rgba(56, 189, 248, 0.38);
    background: rgba(17, 24, 39, 0.88);
  }

  .vh-att-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .vh-att-right {
    flex: 0 0 auto;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 10px;
    border-top: 1px solid rgba(148, 163, 184, 0.1);
  }

  @media (max-width: 480px) {
    .vh-att-right {
      flex-wrap: wrap;
    }
  }

  .vh-att-ring {
    position: relative;
    width: 68px;
    height: 68px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .vh-att-ring svg {
    width: 68px;
    height: 68px;
    transform: rotate(-90deg);
  }

  .vh-ring-track {
    fill: none;
    stroke: rgba(148, 163, 184, 0.18);
    stroke-width: 7;
  }

  .vh-ring-progress {
    fill: none;
    stroke-width: 7;
    stroke-linecap: round;
    transition: stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1), stroke 200ms ease;
  }

  .vh-ring-progress.is-safe {
    stroke: #22c55e;
  }

  .vh-ring-progress.is-shortage {
    stroke: #ef4444;
  }

  .vh-ring-progress.is-neutral {
    stroke: #64748b;
  }

  .vh-ring-value {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--vh-text, #f1f5f9);
  }

  .vh-att-course-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .vh-att-course-name {
    font-weight: 700;
    font-size: 13.5px;
    line-height: 1.35;
    color: #f8fafc;
    overflow-wrap: anywhere;
  }

  .vh-kind-badge {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
    padding: 2px 8px;
    border-radius: 999px;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .vh-kind-badge.kind-LAB {
    background: rgba(16, 185, 129, 0.16);
    color: #34d399;
    border: 1px solid rgba(16, 185, 129, 0.32);
  }

  .vh-kind-badge.kind-THEORY,
  .vh-kind-badge.kind-PROJECT,
  .vh-kind-badge.kind-OTHER {
    background: rgba(56, 189, 248, 0.16);
    color: #7dd3fc;
    border: 1px solid rgba(56, 189, 248, 0.3);
  }

  .vh-att-subrow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }

  .vh-att-course-meta {
    color: var(--vh-text-muted, #94a3b8);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }

  .vh-att-nums {
    font-weight: 700;
    font-size: 12px;
    color: #e2e8f0;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .vh-att-badge {
    font-size: 11px;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 6px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .vh-att-badge.status-safe {
    background: rgba(34, 197, 94, 0.14);
    color: #22c55e;
    border: 0;
  }

  .vh-att-badge.status-shortage {
    background: rgba(239, 68, 68, 0.14);
    color: #ef4444;
    border: 0;
  }

  .vh-att-badge.status-neutral {
    background: rgba(148, 163, 184, 0.14);
    color: #94a3b8;
    border: 0;
  }

  .vh-att-actions {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 6px;
  }

  .vh-att-reset {
    opacity: 0.45;
  }

  .vh-att-reset:not(:disabled) {
    opacity: 1;
    border-color: rgba(56, 189, 248, 0.5);
    color: #7dd3fc;
  }

  .vh-att-reset:disabled {
    cursor: default;
  }

  .vh-att-delta {
    font-size: 11px;
    color: #7dd3fc;
    margin-left: 6px;
    font-weight: 600;
  }

  .vh-att-root[data-theme="light"] {
    background: #ffffff;
    color: #0f172a;
    border-color: #e2e8f0;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
  }

  .vh-att-root[data-theme="light"] .vh-att-title,
  .vh-att-root[data-theme="light"] .vh-att-course-name,
  .vh-att-root[data-theme="light"] .vh-ring-value {
    color: #0f172a;
  }

  .vh-att-root[data-theme="light"] .vh-att-sub,
  .vh-att-root[data-theme="light"] .vh-att-course-meta,
  .vh-att-root[data-theme="light"] .vh-att-field,
  .vh-att-root[data-theme="light"] .vh-att-empty {
    color: #475569;
  }

  .vh-att-root[data-theme="light"] .vh-att-toolbar,
  .vh-att-root[data-theme="light"] .vh-att-row {
    background: #f8fafc;
    border-color: #e2e8f0;
  }

  .vh-att-root[data-theme="light"] .vh-att-row:hover {
    background: #f1f5f9;
    border-color: #cbd5e1;
  }

  .vh-att-root[data-theme="light"] .vh-att-btn,
  .vh-att-root[data-theme="light"] .vh-att-filter-btn {
    background: #ffffff;
    border-color: #cbd5e1;
    color: #334155;
  }

  .vh-att-root[data-theme="light"] .vh-att-filter-btn[aria-pressed="true"] {
    background: rgba(14, 165, 233, 0.12);
    border-color: #0284c7;
    color: #0369a1;
  }

  .vh-att-root[data-theme="light"] .vh-att-nums {
    color: #1e293b;
  }

  .vh-att-root[data-theme="light"] .vh-att-target-badge {
    background: rgba(14, 165, 233, 0.12);
    border-color: rgba(2, 132, 199, 0.3);
    color: #0369a1;
  }

  .vh-att-root[data-theme="light"] .vh-att-right {
    border-top-color: #e2e8f0;
  }

  .vh-att-root[data-theme="light"] .vh-ring-progress.is-neutral {
    stroke: #94a3b8;
  }

  .vh-att-root[data-theme="light"] .vh-att-badge.status-neutral {
    background: rgba(100, 116, 139, 0.14);
    color: #475569;
  }
`;

const COURSE_TYPE_ORDER: Record<ParsedAttendanceCourse['courseType'], number> = {
  THEORY: 0,
  PROJECT: 1,
  OTHER: 2,
  LAB: 3,
};

function sortCoursesPaired(
  courses: readonly ParsedAttendanceCourse[],
): ParsedAttendanceCourse[] {
  return [...courses].sort((a, b) => {
    const codeCmp = a.courseCode.localeCompare(b.courseCode, undefined, {
      numeric: true,
    });
    if (codeCmp !== 0) {
      return codeCmp;
    }
    return (
      (COURSE_TYPE_ORDER[a.courseType] ?? 9) -
      (COURSE_TYPE_ORDER[b.courseType] ?? 9)
    );
  });
}

interface CourseSimulation {
  attend: number;
  skip: number;
}

const RING_RADIUS = 26;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function getBinaryTone(
  result: AttendanceCalcResult,
  isNinePointer: boolean,
): 'is-safe' | 'is-shortage' | 'is-neutral' {
  if (result.total === 0) {
    return 'is-neutral';
  }
  if (result.currentPercent + 1e-6 < LOCKED_TARGET_PERCENT) {
    return 'is-shortage';
  }
  if (isNinePointer || result.meetsTarget) {
    return 'is-safe';
  }
  return 'is-shortage';
}

function formatStatusLabel(
  result: AttendanceCalcResult,
  weight: number,
): string {
  switch (result.status) {
    case 'exempt-nine-pointer':
      return 'Exempt (9-pointer)';
    case 'no-classes':
      return 'No classes yet';
    case 'safe': {
      const unitNote = weight > 1 ? ` (${result.canBunkClasses} hrs)` : '';
      return `Can Bunk ${result.canBunkSessions}${unitNote}`;
    }
    case 'borderline':
      return 'On Threshold (0 bunk)';
    case 'shortage': {
      const unitNote = weight > 1 ? ` (${result.needClasses} hrs)` : '';
      return `Need ${result.needSessions}${unitNote}`;
    }
    case 'unreachable':
      return 'Unreachable at 100%';
  }
}

export interface AttendanceCalcPanelProps {
  data: ParsedAttendanceData;
  settings: ExtensionSettings;
}

/** Interactive attendance planner locked to 75% with binary green/red status and live simulation. */
export function AttendanceCalcPanel({
  data,
  settings,
}: AttendanceCalcPanelProps) {
  const [sims, setSims] = useState<Record<string, CourseSimulation>>({});
  const [filter, setFilter] = useState<'all' | 'shortage'>('all');

  const isDark = settings.features.darkMode;
  const pairedCourses = sortCoursesPaired(data.courses);
  const evaluatedCourses = pairedCourses.map((course) => {
    const sim = sims[course.id] ?? { attend: 0, skip: 0 };
    const weight = course.defaultSessionWeight === 2 ? 2 : 1;
    const result = calculateAttendance({
      attended: course.attended,
      total: course.total,
      targetPercent: LOCKED_TARGET_PERCENT,
      sessionWeight: weight,
      isNinePointer: settings.isNinePointer,
      simulatedAttendCount: sim.attend,
      simulatedSkipCount: sim.skip,
    });
    const ringTone = getBinaryTone(result, settings.isNinePointer);
    return { course, sim, weight, result, ringTone };
  });

  const shortageCount = evaluatedCourses.filter(
    (entry) => entry.ringTone === 'is-shortage',
  ).length;
  const visibleCourses =
    filter === 'shortage'
      ? evaluatedCourses.filter((entry) => entry.ringTone === 'is-shortage')
      : evaluatedCourses;

  const hasAnySimulation = Object.values(sims).some(
    (s) => s.attend > 0 || s.skip > 0,
  );

  const adjustSimulation = (
    course: ParsedAttendanceCourse,
    deltaAttend: number,
    deltaSkip: number,
  ) => {
    setSims((prev) => {
      const curr = prev[course.id] ?? { attend: 0, skip: 0 };
      return {
        ...prev,
        [course.id]: {
          ...curr,
          attend: Math.max(0, curr.attend + deltaAttend),
          skip: Math.max(0, curr.skip + deltaSkip),
        },
      };
    });
  };

  const resetCourse = (courseId: string) => {
    setSims((prev) => {
      const next = { ...prev };
      delete next[courseId];
      return next;
    });
  };

  return (
    <section
      className="vh-att-root"
      data-theme={isDark ? 'dark' : 'light'}
      aria-label="Attendance Calculator"
    >
      <div className="vh-att-header">
        <div>
          <h2 className="vh-att-title">Attendance Calculator</h2>
          <p className="vh-att-sub">
            {data.semesterLabel ?? 'Active Semester'} • Target {LOCKED_TARGET_PERCENT}%
          </p>
        </div>

        {hasAnySimulation && (
          <button
            type="button"
            className="vh-att-btn"
            onClick={() => setSims({})}
          >
            Reset All
          </button>
        )}
      </div>

      <div className="vh-att-toolbar" role="toolbar" aria-label="Attendance Target Controls">
        <span className="vh-att-target-badge">Target: {LOCKED_TARGET_PERCENT}%</span>

        <label className="vh-att-field">
          <input
            type="checkbox"
            checked={settings.isNinePointer}
            onChange={(e) => {
              void updateSettings({
                isNinePointer: (e.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
          <span>9-Pointer</span>
        </label>

        {settings.isNinePointer && (
          <span className="vh-nine-ptr-badge">
            9-Pointer — Exempt from 75%
          </span>
        )}

        <div className="vh-att-filters">
          <button
            type="button"
            className="vh-att-filter-btn"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            All ({evaluatedCourses.length})
          </button>
          <button
            type="button"
            className="vh-att-filter-btn"
            aria-pressed={filter === 'shortage'}
            onClick={() => setFilter('shortage')}
          >
            Below 75% ({shortageCount})
          </button>
        </div>
      </div>

      <div className="vh-att-list">
        {visibleCourses.length === 0 && (
          <div className="vh-att-empty">No courses below 75% right now.</div>
        )}
        {visibleCourses.map(({ course, sim, weight, result, ringTone }) => {
          const hasCourseSim = sim.attend > 0 || sim.skip > 0;
          const clampedPct = Math.min(100, Math.max(0, result.currentPercent));
          const dashOffset = RING_CIRCUMFERENCE * (1 - clampedPct / 100);
          const pillToneClass =
            ringTone === 'is-safe'
              ? 'status-safe'
              : ringTone === 'is-neutral'
                ? 'status-neutral'
                : 'status-shortage';

          return (
            <div
              key={course.id}
              className="vh-att-row"
              data-testid={`att-row-${course.id}`}
            >
              <div className="vh-att-main">
                <div className="vh-att-course-head">
                  <span className="vh-att-course-name">
                    {course.courseCode} • {course.courseTitle}
                  </span>
                  <span className={`vh-kind-badge kind-${course.courseType}`}>
                    {course.courseType}
                  </span>
                </div>

                <div className="vh-att-subrow">
                  <span className="vh-att-course-meta">
                    {course.slot || 'N/A'} •{' '}
                    {weight === 2 ? '±2 hrs/click' : '±1 hr/click'}
                    {hasCourseSim && (
                      <span className="vh-att-delta">
                        (Sim +{sim.attend * weight} / -{sim.skip * weight})
                      </span>
                    )}
                  </span>

                  <span className="vh-att-nums">
                    {result.attended}/{result.total} (
                    {result.currentPercent.toFixed(1)}%)
                  </span>

                  {!settings.isNinePointer && (
                    <span className={`vh-att-badge ${pillToneClass}`}>
                      {formatStatusLabel(result, weight)}
                    </span>
                  )}
                </div>
              </div>

              <div className="vh-att-right">
                <div className="vh-att-actions">
                  <button
                    type="button"
                    className="vh-att-btn"
                    aria-label={`Attend + (${course.courseCode})`}
                    title={`Attend +${weight} class${weight > 1 ? 'es' : ''}`}
                    onClick={() => adjustSimulation(course, 1, 0)}
                  >
                    +{weight}
                  </button>
                  <button
                    type="button"
                    className="vh-att-btn"
                    aria-label={`Skip - (${course.courseCode})`}
                    title={`Skip -${weight} class${weight > 1 ? 'es' : ''}`}
                    onClick={() => adjustSimulation(course, 0, 1)}
                  >
                    -{weight}
                  </button>
                  <button
                    type="button"
                    className="vh-att-btn vh-att-reset"
                    disabled={!hasCourseSim}
                    aria-label={`Reset (${course.courseCode})`}
                    onClick={() => resetCourse(course.id)}
                  >
                    Reset
                  </button>
                </div>

                <div
                  className="vh-att-ring"
                  aria-label={`${course.courseCode} ${result.currentPercent.toFixed(1)}% attendance`}
                >
                  <svg viewBox="0 0 68 68" aria-hidden="true">
                    <circle
                      className="vh-ring-track"
                      cx="34"
                      cy="34"
                      r={RING_RADIUS}
                    />
                    <circle
                      className={`vh-ring-progress ${ringTone}`}
                      cx="34"
                      cy="34"
                      r={RING_RADIUS}
                      style={{
                        strokeDasharray: `${RING_CIRCUMFERENCE}`,
                        strokeDashoffset: `${dashOffset}`,
                      }}
                    />
                  </svg>
                  <span className="vh-ring-value">
                    {Math.round(clampedPct)}%
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export interface AttendanceCalcMountHandle {
  update: (nextSettings: ExtensionSettings) => void;
  unmount: () => void;
  isConnected: () => boolean;
}

const attendanceMountState = createDocumentMountState();

/**
 * Mount interactive Attendance Calculator inside Shadow DOM above VTOP's attendance table.
 * Serialized per Document so duplicate instances never stack; leaves native DOM untouched if parsing fails.
 */
export function mountAttendanceCalcUi(
  ctx: ContentScriptContext,
  doc: Document,
  initialSettings: ExtensionSettings,
): Promise<AttendanceCalcMountHandle | null> {
  return mountDocumentSingleton(
    attendanceMountState,
    'vtop-helper-attendance-calc',
    ctx,
    doc,
    async (isStale) => {
      const parsed = parseAttendance(doc);
      if (!parsed.ok) {
        return null;
      }

      const table = doc.querySelector('#AttendanceDetailDataTable');
      const anchor = table?.closest('.table-responsive') ?? table;
      if (!anchor) {
        return null;
      }

      let latestSettings = initialSettings;
      let rootContainer: HTMLElement | null = null;
      let hostEl: HTMLElement | null = null;

      const renderPanel = () => {
        if (!rootContainer) {
          return;
        }
        render(
          <AttendanceCalcPanel data={parsed.data} settings={latestSettings} />,
          rootContainer,
        );
      };

      const ui: ShadowRootContentScriptUi<HTMLElement> = await createShadowRootUi(ctx, {
        name: 'vtop-helper-attendance-calc',
        position: 'inline',
        anchor,
        append: 'before',
        css: ATTENDANCE_SHADOW_CSS,
        isolateEvents: true,
        onMount(container, _shadow, shadowHost) {
          shadowHost.dataset.vtopHelperHost = 'true';
          hostEl = shadowHost;
          rootContainer = container;
          renderPanel();
          return container;
        },
        onRemove(container) {
          if (container) {
            render(null, container);
          }
          rootContainer = null;
          hostEl = null;
        },
      });

      if (isStale()) {
        return null;
      }

      return {
        mount: () => ui.mount(),
        remove: () => ui.remove(),
        isConnected: () => hostEl?.isConnected ?? false,
        update: (nextSettings) => {
          latestSettings = nextSettings;
          renderPanel();
        },
      };
    },
  );
}
