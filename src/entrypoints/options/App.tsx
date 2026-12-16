import { useEffect, useState } from 'preact/hooks';
import {
  getCachedGradeSummary,
  getCachedTimetable,
  setCachedGradeSummary,
  setCachedTimetable,
} from '../../core/storage/client';
import {
  AttendanceDefaultsFields,
  ExtensionFooter,
  FeatureToggleList,
  getExtensionVersion,
  openVtopPortal,
  useExtensionSettings,
} from '../../features/shared/useExtensionSettings';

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

  return (
    <main className="vh-shell vh-options-wrap">
      <header className="vh-header">
        <div className="vh-header-copy">
          <h1 className="vh-title">V+ Settings</h1>
          <p className="vh-subtitle">
            v{version} • All preferences and timetable cache stay strictly in local browser storage.
          </p>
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

      <section className="vh-card">
        <FeatureToggleList settings={settings} onToggle={toggleFeature} />
      </section>

      <section className="vh-card">
        <AttendanceDefaultsFields
          idPrefix="opt"
          settings={settings}
          onPatch={patchSettings}
          ninePointerLabel="9-Pointer Mode (marks attendance requirement as exempt)"
        />

        <div className="vh-field-row">
          <label htmlFor="opt-privacy-peek">
            Allow click/hover to peek while Privacy Mode is active
          </label>
          <input
            id="opt-privacy-peek"
            className="vh-switch"
            type="checkbox"
            checked={settings.privacyPeek}
            onChange={(e) => {
              void patchSettings({
                privacyPeek: (e.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </div>

        <div className="vh-field-row">
          <label htmlFor="opt-privacy-identity">
            Also mask Student Name &amp; Register Number in Privacy Mode
          </label>
          <input
            id="opt-privacy-identity"
            className="vh-switch"
            type="checkbox"
            checked={settings.privacyMaskIdentity}
            onChange={(e) => {
              void patchSettings({
                privacyMaskIdentity: (e.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </div>

        <div className="vh-field-row">
          <label htmlFor="opt-native-tt">
            Show original native VTOP timetable alongside redesigned grid
          </label>
          <input
            id="opt-native-tt"
            className="vh-switch"
            type="checkbox"
            checked={settings.showNativeTimetable}
            onChange={(e) => {
              void patchSettings({
                showNativeTimetable: (e.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </div>
        <div className="vh-field-row">
          <label htmlFor="opt-rename-materials">
            Rename downloaded Course Page materials after topic
          </label>
          <input
            id="opt-rename-materials"
            className="vh-switch"
            type="checkbox"
            checked={settings.renameCourseMaterialsByTopic}
            onChange={(e) => {
              void patchSettings({
                renameCourseMaterialsByTopic: (e.currentTarget as HTMLInputElement).checked,
              });
            }}
          />
        </div>
      </section>

      <section className="vh-card">
        <div className="vh-field-row">
          <span>
            Timetable Cache:{' '}
            {hasCachedTimetable ? 'Cached locally' : 'Empty'}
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

        <div className="vh-field-row">
          <span>
            CGPA Summary Cache:{' '}
            {hasCachedGradeSummary ? 'Cached locally' : 'Empty'}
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
      </section>
      <ExtensionFooter />
    </main>
  );
}

export default OptionsApp;
