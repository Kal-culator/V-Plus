import { useEffect, useState } from 'preact/hooks';
import {
  getCachedGradeSummary,
  getCachedTimetable,
  setCachedGradeSummary,
  setCachedTimetable,
} from '../../core/storage/client';
import type { FeatureKey, SettingsPatch } from '../../core/storage/schema';
import {
  ExtensionFooter,
  FEATURE_CATALOG,
  type FeatureCatalogEntry,
  getExtensionVersion,
  openVtopPortal,
  useExtensionSettings,
} from '../../features/shared/useExtensionSettings';

type BooleanSettingKey =
  | 'privacyPeek'
  | 'privacyMaskIdentity'
  | 'showNativeTimetable'
  | 'isNinePointer'
  | 'renameCourseMaterialsByTopic';

type OptionsItem =
  | { kind: 'feature'; key: FeatureKey }
  | {
      kind: 'setting';
      key: BooleanSettingKey;
      id: string;
      label: string;
      description: string;
    };

interface OptionsGroup {
  id: string;
  title: string;
  items: readonly OptionsItem[];
}

const FEATURE_ENTRY_BY_KEY: Record<FeatureKey, FeatureCatalogEntry> = Object.fromEntries(
  FEATURE_CATALOG.map((entry) => [entry.key, entry]),
) as Record<FeatureKey, FeatureCatalogEntry>;

const OPTIONS_GROUPS: readonly OptionsGroup[] = [
  {
    id: 'appearance-privacy',
    title: 'APPEARANCE & PRIVACY',
    items: [
      { kind: 'feature', key: 'darkMode' },
      { kind: 'feature', key: 'quickBar' },
      { kind: 'feature', key: 'logout' },
      { kind: 'feature', key: 'privacyMode' },
      {
        kind: 'setting',
        key: 'privacyPeek',
        id: 'opt-privacy-peek',
        label: 'Privacy Mode Peek',
        description: 'Allow click or hover to temporarily reveal blurred values.',
      },
      {
        kind: 'setting',
        key: 'privacyMaskIdentity',
        id: 'opt-privacy-identity',
        label: 'Mask Student Identity',
        description: 'Also blur Student Name & Register Number in Privacy Mode.',
      },
    ],
  },
  {
    id: 'academics-downloads',
    title: 'ACADEMICS & DOWNLOADS',
    items: [
      { kind: 'feature', key: 'timetable' },
      {
        kind: 'setting',
        key: 'showNativeTimetable',
        id: 'opt-native-tt',
        label: 'Show Original Native Timetable',
        description: "Keep VTOP's native timetable visible alongside the redesigned grid.",
      },
      { kind: 'feature', key: 'attendanceCalc' },
      {
        kind: 'setting',
        key: 'isNinePointer',
        id: 'opt-nine-pointer',
        label: '9-Pointer Mode',
        description: 'Marks the 75% attendance requirement as exempt.',
      },
      { kind: 'feature', key: 'cgpaCalc' },
      { kind: 'feature', key: 'rememberSemester' },
      {
        kind: 'setting',
        key: 'renameCourseMaterialsByTopic',
        id: 'opt-rename-materials',
        label: 'Rename Course Page Materials by Topic',
        description:
          'Name downloaded lecture files and bulk ZIP entries after the lecture topic.',
      },
    ],
  },
  {
    id: 'login',
    title: 'LOGIN',
    items: [
      { kind: 'feature', key: 'autoStudentLogin' },
      { kind: 'feature', key: 'autoSolveCaptcha' },
      { kind: 'feature', key: 'autoSubmitLogin' },
    ],
  },
];

export function OptionsApp() {
  const { settings, toggleFeature, patchSettings } = useExtensionSettings();
  const [hasCachedTimetable, setHasCachedTimetable] = useState(false);
  const [hasCachedGradeSummary, setHasCachedGradeSummary] = useState(false);
  const version = getExtensionVersion();

  useEffect(() => {
    document.documentElement.dataset.theme = settings.features.darkMode ? 'dark' : 'light';
  }, [settings.features.darkMode]);

  useEffect(() => {
    void getCachedTimetable().then((cached) => {
      setHasCachedTimetable(cached !== null);
    });
    void getCachedGradeSummary().then((cached) => {
      setHasCachedGradeSummary(cached !== null);
    });
  }, []);

  const clearTimetableCache = async () => {
    await setCachedTimetable(null);
    setHasCachedTimetable(false);
  };

  const clearGradeCache = async () => {
    await setCachedGradeSummary(null);
    setHasCachedGradeSummary(false);
  };

  const [appearanceGroup, academicsGroup, loginGroup] = OPTIONS_GROUPS;

  const renderToggleGroup = (group: OptionsGroup) => {
    const headingId = `vh-opt-group-${group.id}`;
    return (
      <section
        key={group.id}
        className="vh-group vh-options-group"
        aria-labelledby={headingId}
      >
        <h2 id={headingId} className="vh-group-label">
          {group.title}
        </h2>
        <div className="vh-card vh-grouped-card">
          <ul className="vh-toggle-list">
            {group.items.map((item) => {
              const isFeature = item.kind === 'feature';
              const entry = isFeature ? FEATURE_ENTRY_BY_KEY[item.key] : item;
              const id = isFeature ? `vh-feature-${item.key}` : item.id;
              const checked = isFeature
                ? settings.features[item.key]
                : settings[item.key];
              return (
                <li key={id} className="vh-toggle-row vh-grouped-row">
                  <label htmlFor={id} className="vh-toggle-label">
                    <span className="vh-toggle-title">{entry.label}</span>
                    <span className="vh-toggle-desc">{entry.description}</span>
                  </label>
                  <input
                    id={id}
                    className="vh-switch"
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = (e.currentTarget as HTMLInputElement).checked;
                      if (isFeature) {
                        void toggleFeature(item.key, next);
                      } else {
                        void patchSettings({ [item.key]: next } as SettingsPatch);
                      }
                    }}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    );
  };

  return (
    <main className="vh-shell vh-options-wrap">
      <header className="vh-header">
        <div className="vh-brand">
          <h1 className="vh-title">V+</h1>
          <span className="vh-version">v{version}</span>
        </div>
        <div className="vh-header-actions">
          <button
            type="button"
            className="vh-btn vh-btn-primary"
            onClick={openVtopPortal}
          >
            Open VTOP
          </button>
        </div>
      </header>

      <div className="vh-options-grid">
        <div className="vh-options-col">
          {renderToggleGroup(appearanceGroup!)}
          {renderToggleGroup(loginGroup!)}
        </div>

        <div className="vh-options-col">
          {renderToggleGroup(academicsGroup!)}

          <section className="vh-group vh-cache-group" aria-labelledby="vh-opt-group-cache">
            <h2 id="vh-opt-group-cache" className="vh-group-label">
              LOCAL DATA
            </h2>
            <div className="vh-card vh-grouped-card">
              <div className="vh-field-row vh-grouped-row">
                <span className="vh-toggle-label">
                  <span className="vh-toggle-title">Timetable Cache</span>
                  <span className="vh-toggle-desc">
                    {hasCachedTimetable ? 'Cached locally' : 'Empty'}
                  </span>
                </span>
                <button
                  type="button"
                  className="vh-btn vh-btn-danger"
                  disabled={!hasCachedTimetable}
                  onClick={() => {
                    void clearTimetableCache();
                  }}
                >
                  Clear Cached Timetable
                </button>
              </div>

              <div className="vh-field-row vh-grouped-row">
                <span className="vh-toggle-label">
                  <span className="vh-toggle-title">CGPA Summary Cache</span>
                  <span className="vh-toggle-desc">
                    {hasCachedGradeSummary ? 'Cached locally' : 'Empty'}
                  </span>
                </span>
                <button
                  type="button"
                  className="vh-btn vh-btn-danger"
                  disabled={!hasCachedGradeSummary}
                  onClick={() => {
                    void clearGradeCache();
                  }}
                >
                  Clear Cached CGPA
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <ExtensionFooter />
    </main>
  );
}

export default OptionsApp;
