import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root';
import { isCreditsOrCurriculumPage } from '../../adapters/vitap';
import {
  calculateSemesterProjection,
  calculateTargetSgpa,
} from '../../core/calculators/cgpa';
import {
  getCachedGradeSummary,
  getCachedTimetable,
  setCachedGradeSummary,
} from '../../core/storage/client';
import type {
  CachedCourseSummary,
  CachedGradeSummary,
  ExtensionSettings,
} from '../../core/storage/schema';
import {
  parseGradeHistory,
  type ParsedGradeHistory,
} from '../../parsers/grades';
import {
  createDocumentMountState,
  mountDocumentSingleton,
} from '../shared/mountSingleton';
import { SensitiveValue } from '../shared/useExtensionSettings';

const CGPA_SHADOW_CSS = `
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

  .vh-cgpa-root {
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    overflow: visible;
    margin: 14px 0 20px;
    padding: 18px;
    border-radius: 14px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: var(--vh-surface, #111827);
    color: var(--vh-text, #f1f5f9);
    box-shadow: 0 12px 32px rgba(2, 6, 23, 0.36);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    font-size: 12px;
  }

  .vh-cgpa-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }

  .vh-cgpa-title {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .vh-cgpa-sub {
    margin: 3px 0 0;
    color: var(--vh-text-muted, #94a3b8);
    font-size: 12px;
  }

  .vh-cgpa-baseline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    margin-bottom: 14px;
    border-radius: 12px;
    border: 1px solid rgba(148, 163, 184, 0.14);
    background: var(--vh-bg, #090d16);
  }

  .vh-cgpa-kpis {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 14px;
  }

  .vh-kpi {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .vh-kpi-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--vh-text-muted, #94a3b8);
  }

  .vh-kpi-val {
    font-size: 16px;
    font-weight: 800;
    color: var(--vh-accent, #38bdf8);
    font-variant-numeric: tabular-nums;
  }

  .vh-source-pill {
    font-size: 11px;
    font-weight: 600;
    padding: 4px 10px;
    border-radius: 8px;
    border: 0;
    background: rgba(56, 189, 248, 0.12);
    color: var(--vh-accent, #38bdf8);
  }

  .vh-source-pill.is-manual {
    background: var(--vh-surface-alt, #273549);
    color: var(--vh-text-muted, #94a3b8);
  }

  .vh-cgpa-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: 14px;
    width: 100%;
    min-width: 0;
  }

  @media (max-width: 960px) {
    .vh-cgpa-grid {
      grid-template-columns: 1fr;
    }
  }

  .vh-cgpa-card {
    min-width: 0;
    max-width: 100%;
    border: 1px solid rgba(148, 163, 184, 0.14);
    border-radius: 12px;
    background: var(--vh-bg, #090d16);
    padding: 14px;
  }

  .vh-cgpa-card h3 {
    margin: 0 0 10px;
    font-size: 14px;
    font-weight: 700;
  }

  .vh-cgpa-fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 12px;
  }

  @media (max-width: 520px) {
    .vh-cgpa-fields {
      grid-template-columns: 1fr;
    }
  }

  .vh-cgpa-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .vh-cgpa-field label {
    font-size: 11px;
    font-weight: 600;
    color: var(--vh-text-muted, #94a3b8);
  }

  .vh-cgpa-field.is-primary label {
    color: var(--vh-accent, #38bdf8);
  }

  .vh-input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .vh-cgpa-input {
    width: 100%;
    min-width: 0;
    padding: 7px 10px;
    border-radius: 9px;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: var(--vh-surface, #111827);
    color: var(--vh-text, #f1f5f9);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .vh-cgpa-input.is-privacy-masked {
    letter-spacing: 0.14em;
    color: var(--vh-text-muted, #94a3b8);
    filter: blur(1.5px);
    user-select: none;
    cursor: default;
  }

  .vh-cgpa-field.is-primary .vh-cgpa-input {
    border-color: rgba(56, 189, 248, 0.55);
  }

  .vh-cgpa-input:focus {
    outline: 2px solid rgba(56, 189, 248, 0.4);
    border-color: var(--vh-accent, #38bdf8);
  }

  .vh-cgpa-result {
    border-radius: 10px;
    padding: 12px;
    border: 1px solid var(--vh-border, #334155);
    background: var(--vh-surface, #1e293b);
  }

  .vh-cgpa-result.is-unreachable {
    border-color: rgba(248, 113, 113, 0.55);
    background: rgba(248, 113, 113, 0.1);
  }

  .vh-cgpa-result.is-reachable,
  .vh-cgpa-result.is-already-met,
  .vh-cgpa-result.is-maintain {
    border-color: rgba(74, 222, 128, 0.5);
    background: rgba(74, 222, 128, 0.08);
  }

  .vh-cgpa-big {
    font-size: 20px;
    font-weight: 800;
    margin-top: 3px;
    font-variant-numeric: tabular-nums;
  }

  .vh-cgpa-note {
    margin-top: 5px;
    font-size: 11px;
    color: var(--vh-text-muted, #94a3b8);
  }

  .vh-cgpa-btn {
    border: 1px solid var(--vh-border, #334155);
    background: var(--vh-surface-alt, #273549);
    color: var(--vh-text, #f1f5f9);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    transition: border-color 150ms ease, background-color 150ms ease;
  }

  .vh-cgpa-btn:hover {
    border-color: var(--vh-accent, #38bdf8);
    background: rgba(56, 189, 248, 0.12);
  }

  .vh-slider-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: none;
    overflow: visible;
    margin-bottom: 12px;
    min-width: 0;
  }

  .vh-slider-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border-radius: 9px;
    border: 1px solid var(--vh-border, #334155);
    background: var(--vh-surface, #1e293b);
    min-width: 0;
  }

  .vh-slider-top {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .vh-slider-bottom {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .vh-slider-cr {
    width: 58px;
    flex-shrink: 0;
  }

  .vh-slider-bottom input[type="range"] {
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
    accent-color: var(--vh-accent, #38bdf8);
    cursor: pointer;
  }

  .vh-slider-label {
    flex: 1 1 auto;
    min-width: 0;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .vh-slider-grade {
    width: 54px;
    flex-shrink: 0;
    font-weight: 700;
    text-align: right;
    color: var(--vh-accent, #38bdf8);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .vh-cgpa-summary-bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--vh-border, #334155);
    background: var(--vh-surface, #1e293b);
  }

  .vh-sensitive-group {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .vh-sensitive.is-masked {
    letter-spacing: 0.08em;
    cursor: default;
  }

  .vh-eye-btn {
    border: 1px solid var(--vh-border, #334155);
    background: var(--vh-surface-alt, #273549);
    color: var(--vh-text-muted, #94a3b8);
    border-radius: 6px;
    width: 22px;
    height: 22px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: border-color 140ms ease, color 140ms ease;
  }

  .vh-eye-btn:hover {
    border-color: var(--vh-accent, #38bdf8);
    color: var(--vh-accent, #38bdf8);
  }

  .vh-cgpa-root[data-theme="light"] {
    background: #ffffff;
    color: #0f172a;
    border-color: #e2e8f0;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-sub,
  .vh-cgpa-root[data-theme="light"] .vh-kpi-label,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-field label,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-note {
    color: #475569;
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-baseline,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-card {
    background: #f8fafc;
    border-color: #e2e8f0;
  }

  .vh-cgpa-root[data-theme="light"] .vh-kpi-val,
  .vh-cgpa-root[data-theme="light"] .vh-slider-grade,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-field.is-primary label {
    color: #0284c7;
  }

  .vh-cgpa-root[data-theme="light"] .vh-source-pill {
    background: rgba(2, 132, 199, 0.1);
    color: #0369a1;
  }

  .vh-cgpa-root[data-theme="light"] .vh-source-pill.is-manual {
    background: #f1f5f9;
    color: #475569;
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-input,
  .vh-cgpa-root[data-theme="light"] .vh-slider-row,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-summary-bar,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-btn,
  .vh-cgpa-root[data-theme="light"] .vh-eye-btn {
    background: #ffffff;
    border-color: #cbd5e1;
    color: #0f172a;
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-result {
    background: #ffffff;
    border-color: #e2e8f0;
    color: #0f172a;
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-result.is-reachable,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-result.is-already-met,
  .vh-cgpa-root[data-theme="light"] .vh-cgpa-result.is-maintain {
    background: rgba(22, 163, 74, 0.08);
    border-color: rgba(22, 163, 74, 0.35);
    color: #15803d;
  }

  .vh-cgpa-root[data-theme="light"] .vh-cgpa-result.is-unreachable {
    background: rgba(220, 38, 38, 0.08);
    border-color: rgba(220, 38, 38, 0.35);
    color: #b91c1c;
  }
`;

const GRADE_SLIDER_STEPS = [
  { letter: 'F', points: 0 },
  { letter: 'E', points: 5 },
  { letter: 'D', points: 6 },
  { letter: 'C', points: 7 },
  { letter: 'B', points: 8 },
  { letter: 'A', points: 9 },
  { letter: 'S', points: 10 },
] as const;

interface SliderCourseState {
  id: string;
  label: string;
  credits: number;
  gradeIdx: number;
}

function buildInitialSliderCourses(
  cachedCourses?: readonly CachedCourseSummary[],
): SliderCourseState[] {
  if (!cachedCourses || cachedCourses.length === 0) {
    return [
      { id: 'course-1', label: 'Course 1', credits: 4, gradeIdx: 5 },
      { id: 'course-2', label: 'Course 2', credits: 3, gradeIdx: 4 },
      { id: 'course-3', label: 'Course 3', credits: 3, gradeIdx: 4 },
    ];
  }

  const byCode = new Map<string, { title: string; credits: number }>();
  for (const item of cachedCourses) {
    const existing = byCode.get(item.courseCode);
    if (existing) {
      existing.credits += item.credits;
    } else {
      byCode.set(item.courseCode, {
        title: item.courseTitle,
        credits: item.credits,
      });
    }
  }

  return [...byCode.entries()].map(([code, meta]) => ({
    id: code,
    label: `${code} • ${meta.title}`,
    credits: Number.isFinite(meta.credits) && meta.credits >= 0 ? meta.credits : 3,
    gradeIdx: 4, // default B (8)
  }));
}

interface PrivacyPlannerFieldProps {
  id: string;
  label: string;
  value: string;
  step: string;
  min: number;
  max?: number;
  privacyEnabled: boolean;
  isPrimary?: boolean;
  onInputValue: (val: string) => void;
}

function PrivacyPlannerField({
  id,
  label,
  value,
  step,
  min,
  max,
  privacyEnabled,
  isPrimary = false,
  onInputValue,
}: PrivacyPlannerFieldProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!privacyEnabled) {
      setRevealed(false);
    }
  }, [privacyEnabled]);

  const masked = privacyEnabled && !revealed;

  return (
    <div className={`vh-cgpa-field ${isPrimary ? 'is-primary' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="vh-input-wrap">
        {masked ? (
          <input
            id={id}
            className="vh-cgpa-input is-privacy-masked"
            type="text"
            readOnly
            value="••••"
          />
        ) : (
          <input
            id={id}
            className="vh-cgpa-input"
            type="number"
            step={step}
            min={min}
            max={max}
            value={value}
            onInput={(e) =>
              onInputValue((e.currentTarget as HTMLInputElement).value)
            }
          />
        )}
        {privacyEnabled && (
          <button
            type="button"
            className="vh-eye-btn"
            aria-label={`${revealed ? 'Hide' : 'Reveal'} ${label}`}
            aria-pressed={revealed}
            title={`${revealed ? 'Hide' : 'Reveal'} ${label}`}
            onClick={() => setRevealed((prev) => !prev)}
          >
            <svg
              viewBox="0 0 24 24"
              width="13"
              height="13"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
              <circle cx="12" cy="12" r="2.5" />
              {revealed && <line x1="4" y1="4" x2="20" y2="20" />}
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

export interface CgpaCalcPanelProps {
  doc?: Document;
  gradeData: ParsedGradeHistory | null;
  cachedGradeSummary?: CachedGradeSummary | null;
  cachedCourses?: readonly CachedCourseSummary[];
  settings: ExtensionSettings;
}

/**
 * Interactive Target CGPA Planner & Current Semester SGPA Slider calculator inside Shadow DOM.
 */
export function CgpaCalcPanel({
  doc,
  gradeData,
  cachedGradeSummary = null,
  cachedCourses,
  settings,
}: CgpaCalcPanelProps) {
  const baseline = gradeData
    ? {
        source: 'live' as const,
        cgpa: gradeData.cgpa,
        completedCredits:
          gradeData.gradedCredits > 0
            ? gradeData.gradedCredits
            : gradeData.creditsEarned,
        earnedCredits: gradeData.creditsEarned,
      }
    : cachedGradeSummary
      ? {
          source: 'cache' as const,
          cgpa: cachedGradeSummary.cgpa,
          completedCredits:
            cachedGradeSummary.gradedCredits > 0
              ? cachedGradeSummary.gradedCredits
              : cachedGradeSummary.creditsEarned,
          earnedCredits: cachedGradeSummary.creditsEarned,
        }
      : null;

  const defaultCgpa = baseline ? baseline.cgpa : 0;
  const defaultDoneCredits = baseline ? baseline.completedCredits : 0;

  const [initialCourses] = useState<SliderCourseState[]>(() =>
    buildInitialSliderCourses(cachedCourses),
  );
  const defaultNextCredits = initialCourses.reduce((sum, c) => sum + c.credits, 0);

  const editedBaselineRef = useRef(false);
  const [currentCgpaStr, setCurrentCgpaStr] = useState(defaultCgpa.toFixed(2));
  const [completedCreditsStr, setCompletedCreditsStr] = useState(
    String(defaultDoneCredits),
  );
  const [targetCgpaStr, setTargetCgpaStr] = useState(
    Math.min(10, defaultCgpa + 0.5).toFixed(2),
  );
  const [nextSemCreditsStr, setNextSemCreditsStr] = useState(
    String(defaultNextCredits > 0 ? defaultNextCredits : 20),
  );
  const [sliderCourses, setSliderCourses] =
    useState<SliderCourseState[]>(initialCourses);

  useEffect(() => {
    if (!editedBaselineRef.current && baseline) {
      setCurrentCgpaStr(baseline.cgpa.toFixed(2));
      setCompletedCreditsStr(String(baseline.completedCredits));
      setTargetCgpaStr(Math.min(10, baseline.cgpa + 0.5).toFixed(2));
    }
  }, [baseline?.cgpa, baseline?.completedCredits]);

  const privacyEnabled = settings.features.privacyMode;
  const allowPeek = settings.privacyPeek;

  const currCgpaNum = Number(currentCgpaStr);
  const doneCreditsNum = Number(completedCreditsStr);
  const targetCgpaNum = Number(targetCgpaStr);
  const nextCreditsNum = Number(nextSemCreditsStr);

  let targetResult:
    | { ok: true; value: ReturnType<typeof calculateTargetSgpa> }
    | { ok: false; error: string };
  try {
    targetResult = {
      ok: true,
      value: calculateTargetSgpa({
        currentCgpa: currCgpaNum,
        completedCredits: doneCreditsNum,
        targetCgpa: targetCgpaNum,
        nextSemCredits: nextCreditsNum,
      }),
    };
  } catch {
    targetResult = {
      ok: false,
      error: 'Enter valid CGPA (0–10), completed credits (>=0), and next credits (>0).',
    };
  }

  let semProjection: ReturnType<typeof calculateSemesterProjection> | null = null;
  try {
    semProjection = calculateSemesterProjection({
      currentCgpa:
        Number.isFinite(currCgpaNum) && currCgpaNum >= 0 && currCgpaNum <= 10
          ? currCgpaNum
          : 0,
      completedCredits:
        Number.isFinite(doneCreditsNum) && doneCreditsNum >= 0 ? doneCreditsNum : 0,
      courses: sliderCourses.map((c) => ({
        id: c.id,
        credits: Math.max(0, c.credits),
        gradePoint: GRADE_SLIDER_STEPS[c.gradeIdx]?.points ?? 8,
      })),
    });
  } catch {
    semProjection = null;
  }

  const resetToParsed = () => {
    editedBaselineRef.current = false;
    setCurrentCgpaStr(defaultCgpa.toFixed(2));
    setCompletedCreditsStr(String(defaultDoneCredits));
  };

  const addManualCourse = () => {
    setSliderCourses((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}-${prev.length + 1}`,
        label: `Course ${prev.length + 1}`,
        credits: 3,
        gradeIdx: 4,
      },
    ]);
  };

  return (
    <section
      className="vh-cgpa-root"
      data-theme={settings.features.darkMode ? 'dark' : 'light'}
      aria-label="CGPA & Target CGPA Calculator"
    >
      <div className="vh-cgpa-head">
        <div>
          <h2 className="vh-cgpa-title">CGPA &amp; Target CGPA Calculator</h2>
          <p className="vh-cgpa-sub">
            Plan your Expected / Target CGPA for next semester or simulate grades per course.
          </p>
        </div>

        <span
          className={`vh-source-pill ${baseline ? 'is-synced' : 'is-manual'}`}
        >
          {baseline?.source === 'live'
            ? 'Pulled from Grade History'
            : baseline?.source === 'cache'
              ? 'Pre-filled from Grade History Cache'
              : 'Manual Entry — visit Grade History once to auto-fill'}
        </span>
      </div>

      <div className="vh-cgpa-baseline">
        <div className="vh-cgpa-kpis">
          <div className="vh-kpi">
            <span className="vh-kpi-label">Pulled Current CGPA</span>
            <span className="vh-kpi-val" data-testid="pulled-cgpa">
              <SensitiveValue
                value={defaultCgpa.toFixed(2)}
                privacyEnabled={privacyEnabled}
                allowPeek={allowPeek}
              />
            </span>
          </div>
          <div className="vh-kpi">
            <span className="vh-kpi-label">Completed Credits</span>
            <span className="vh-kpi-val" data-testid="pulled-credits">
              <SensitiveValue
                value={
                  baseline && baseline.earnedCredits !== baseline.completedCredits
                    ? `${defaultDoneCredits} graded (${baseline.earnedCredits} earned)`
                    : `${defaultDoneCredits} cr`
                }
                privacyEnabled={privacyEnabled}
                allowPeek={allowPeek}
              />
            </span>
          </div>
        </div>

        {baseline ? (
          <button type="button" className="vh-cgpa-btn" onClick={resetToParsed}>
            Reset to Pulled
          </button>
        ) : (
          <button
            type="button"
            className="vh-cgpa-btn"
            onClick={() => {
              const targetDoc =
                doc ?? (typeof document !== 'undefined' ? document : null);
              const trigger = targetDoc?.querySelector<HTMLElement>(
                '#expandedSideBar a[data-url="examinations/examGradeView/StudentGradeHistory"], #sidePanel a[data-url="examinations/examGradeView/StudentGradeHistory"], a[data-url="examinations/examGradeView/StudentGradeHistory"]',
              );
              trigger?.click();
            }}
          >
            Open Grade History
          </button>
        )}
      </div>

      <div className="vh-cgpa-grid">
        <div className="vh-cgpa-card">
          <h3>Target CGPA Planner</h3>
          <div className="vh-cgpa-fields">
            <PrivacyPlannerField
              id="vh-target-cgpa"
              label="Expected / Target CGPA"
              value={targetCgpaStr}
              step="0.01"
              min={0}
              max={10}
              privacyEnabled={privacyEnabled}
              isPrimary
              onInputValue={setTargetCgpaStr}
            />

            <div className="vh-cgpa-field is-primary">
              <label htmlFor="vh-next-credits">Next Sem Credits</label>
              <input
                id="vh-next-credits"
                className="vh-cgpa-input"
                type="number"
                step="0.5"
                min={0.5}
                value={nextSemCreditsStr}
                onInput={(e) =>
                  setNextSemCreditsStr((e.currentTarget as HTMLInputElement).value)
                }
              />
            </div>

            <PrivacyPlannerField
              id="vh-curr-cgpa"
              label="Current CGPA"
              value={currentCgpaStr}
              step="0.01"
              min={0}
              max={10}
              privacyEnabled={privacyEnabled}
              onInputValue={(val) => {
                editedBaselineRef.current = true;
                setCurrentCgpaStr(val);
              }}
            />

            <PrivacyPlannerField
              id="vh-done-credits"
              label="Completed Credits"
              value={completedCreditsStr}
              step="0.5"
              min={0}
              privacyEnabled={privacyEnabled}
              onInputValue={(val) => {
                editedBaselineRef.current = true;
                setCompletedCreditsStr(val);
              }}
            />
          </div>

          {!targetResult.ok ? (
            <div className="vh-cgpa-result">{targetResult.error}</div>
          ) : (
            <div
              className={`vh-cgpa-result is-${targetResult.value.status}`}
            >
              <div>Required Next-Semester SGPA</div>
              <div className="vh-cgpa-big" data-testid="required-sgpa">
                <SensitiveValue
                  value={targetResult.value.requiredSgpa.toFixed(2)}
                  privacyEnabled={privacyEnabled}
                  allowPeek={allowPeek}
                />
              </div>
              {targetResult.value.status === 'unreachable' && (
                <div className="vh-cgpa-note">
                  Unreachable in one semester (requires &gt; 10.00 SGPA). Max
                  possible CGPA with 10.00 SGPA:{' '}
                  <strong data-testid="max-possible-cgpa">
                    <SensitiveValue
                      value={targetResult.value.maxPossibleCgpa.toFixed(2)}
                      privacyEnabled={privacyEnabled}
                      allowPeek={allowPeek}
                    />
                  </strong>
                </div>
              )}
              {targetResult.value.status === 'already-met' && (
                <div className="vh-cgpa-note">
                  Already achieved — target stays met even at 0.00 SGPA.
                </div>
              )}
              {targetResult.value.status === 'maintain' && (
                <div className="vh-cgpa-note">
                  Already at/above target; score this SGPA to maintain it.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="vh-cgpa-card">
          <div className="vh-cgpa-head">
            <h3>Semester Grade Sliders</h3>
            <button
              type="button"
              className="vh-cgpa-btn"
              onClick={addManualCourse}
            >
              + Add Course
            </button>
          </div>

          <div className="vh-slider-list">
            {sliderCourses.map((course) => {
              const step = GRADE_SLIDER_STEPS[course.gradeIdx] ?? {
                letter: 'B',
                points: 8,
              };
              return (
                <div
                  key={course.id}
                  className="vh-slider-row"
                  data-testid={`slider-course-${course.id}`}
                >
                  <div className="vh-slider-top">
                    <span className="vh-slider-label" title={course.label}>
                      {course.label}
                    </span>
                    <input
                      aria-label={`${course.label} credits`}
                      className="vh-cgpa-input vh-slider-cr"
                      type="number"
                      min={0}
                      max={20}
                      step={0.5}
                      value={course.credits}
                      onInput={(e) => {
                        const val = Number((e.currentTarget as HTMLInputElement).value);
                        if (Number.isFinite(val) && val >= 0) {
                          setSliderCourses((prev) =>
                            prev.map((item) =>
                              item.id === course.id
                                ? { ...item, credits: val }
                                : item,
                            ),
                          );
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="vh-cgpa-btn"
                      aria-label={`Remove ${course.label}`}
                      onClick={() =>
                        setSliderCourses((prev) =>
                          prev.filter((item) => item.id !== course.id),
                        )
                      }
                    >
                      ×
                    </button>
                  </div>
                  <div className="vh-slider-bottom">
                    <input
                      aria-label={`${course.label} grade`}
                      type="range"
                      min={0}
                      max={GRADE_SLIDER_STEPS.length - 1}
                      step={1}
                      value={course.gradeIdx}
                      onInput={(e) => {
                        const idx = Number((e.currentTarget as HTMLInputElement).value);
                        setSliderCourses((prev) =>
                          prev.map((item) =>
                            item.id === course.id ? { ...item, gradeIdx: idx } : item,
                          ),
                        );
                      }}
                    />
                    <span className="vh-slider-grade">
                      {step.letter} ({step.points})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="vh-cgpa-summary-bar">
            <div>
              <span>Sem SGPA ({semProjection?.semesterCredits ?? 0} cr): </span>
              <strong data-testid="live-sem-sgpa">
                <SensitiveValue
                  value={(semProjection?.semesterSgpa ?? 0).toFixed(2)}
                  privacyEnabled={privacyEnabled}
                  allowPeek={allowPeek}
                />
              </strong>
            </div>
            <div>
              <span>Projected CGPA: </span>
              <strong data-testid="live-projected-cgpa">
                <SensitiveValue
                  value={(semProjection?.projectedCgpa ?? 0).toFixed(2)}
                  privacyEnabled={privacyEnabled}
                  allowPeek={allowPeek}
                />
              </strong>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface CgpaCalcMountHandle {
  update: (nextSettings: ExtensionSettings) => void;
  unmount: () => void;
  isConnected: () => boolean;
}

const cgpaMountState = createDocumentMountState();

/**
 * Mount CGPA & Target CGPA Calculator inside Shadow DOM on Grade History / Grades pages.
 * Persists parsed CGPA & credits locally so Grades stays pre-filled before selecting a semester.
 * Serialized per Document so rapid route re-evaluations never stack duplicates.
 * Returns null cleanly if neither #studentGradeView nor CGPA Details exists.
 */
export function mountCgpaCalcUi(
  ctx: ContentScriptContext,
  doc: Document,
  initialSettings: ExtensionSettings,
): Promise<CgpaCalcMountHandle | null> {
  return mountDocumentSingleton(
    cgpaMountState,
    'vtop-helper-cgpa-calc',
    ctx,
    doc,
    async (isStale) => {
      if (isCreditsOrCurriculumPage(doc)) {
        return null;
      }
      const parsed = parseGradeHistory(doc);
      if (!parsed.ok && parsed.reason === 'grade-history-not-found') {
        return null;
      }

      const form = doc.querySelector('#studentGradeView, #studentGradeHistory');
      const mainSection =
        doc.querySelector('#main-section') ??
        doc.querySelector('#core-container') ??
        doc.body;
      const anchor =
        form?.querySelector('.box') ??
        form ??
        mainSection?.querySelector('.box') ??
        mainSection;
      if (!anchor) {
        return null;
      }

      const gradeData = parsed.ok ? parsed.data : null;
      if (gradeData) {
        const completedGradedCredits =
          gradeData.gradedCredits > 0 ? gradeData.gradedCredits : gradeData.creditsEarned;
        await setCachedGradeSummary({
          cgpa: gradeData.cgpa,
          creditsRegistered: gradeData.creditsRegistered,
          creditsEarned: gradeData.creditsEarned,
          gradedCredits: completedGradedCredits,
          updatedAt: Date.now(),
        });
      }

      if (isStale()) {
        return null;
      }

      const [cached, cachedGradeSummary] = await Promise.all([
        getCachedTimetable(),
        gradeData ? Promise.resolve(null) : getCachedGradeSummary(),
      ]);

      if (isStale()) {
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
          <CgpaCalcPanel
            doc={doc}
            gradeData={gradeData}
            cachedGradeSummary={cachedGradeSummary}
            cachedCourses={cached?.courses}
            settings={latestSettings}
          />,
          rootContainer,
        );
      };

      const ui: ShadowRootContentScriptUi<HTMLElement> = await createShadowRootUi(ctx, {
        name: 'vtop-helper-cgpa-calc',
        position: 'inline',
        anchor,
        append: anchor === form || anchor === mainSection ? 'last' : 'before',
        css: CGPA_SHADOW_CSS,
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
