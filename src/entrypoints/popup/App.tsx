import { useEffect } from 'preact/hooks';
import { browser } from 'wxt/browser';
import type { FeatureKey } from '../../core/storage/schema';
import {
  ExtensionFooter,
  FEATURE_CATALOG,
  getExtensionVersion,
  openVtopPortal,
  useExtensionSettings,
} from '../../features/shared/useExtensionSettings';

type PopupItem =
  | { kind: 'feature'; key: FeatureKey }
  | { kind: 'ninePointer'; label: string };

interface PopupGroup {
  id: string;
  title: string;
  items: readonly PopupItem[];
}

const FEATURE_LABEL_BY_KEY: Record<FeatureKey, string> = Object.fromEntries(
  FEATURE_CATALOG.map((entry) => [entry.key, entry.label]),
) as Record<FeatureKey, string>;

const POPUP_GROUPS: readonly PopupGroup[] = [
  {
    id: 'appearance-privacy',
    title: 'APPEARANCE & PRIVACY',
    items: [
      { kind: 'feature', key: 'darkMode' },
      { kind: 'feature', key: 'quickBar' },
      { kind: 'feature', key: 'logout' },
      { kind: 'feature', key: 'privacyMode' },
    ],
  },
  {
    id: 'academics',
    title: 'ACADEMICS',
    items: [
      { kind: 'feature', key: 'timetable' },
      { kind: 'feature', key: 'attendanceCalc' },
      { kind: 'ninePointer', label: '9-Pointer Mode' },
      { kind: 'feature', key: 'cgpaCalc' },
      { kind: 'feature', key: 'rememberSemester' },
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

export function PopupApp() {
  const { settings, toggleFeature, patchSettings } = useExtensionSettings();
  const version = getExtensionVersion();

  useEffect(() => {
    document.documentElement.dataset.theme = settings.features.darkMode ? 'dark' : 'light';
  }, [settings.features.darkMode]);

  const openOptions = () => {
    if (typeof browser?.runtime?.openOptionsPage === 'function') {
      void browser.runtime.openOptionsPage();
    }
  };

  return (
    <main className="vh-shell vh-popup-shell">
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
          <button type="button" className="vh-btn" onClick={openOptions}>
            Options
          </button>
        </div>
      </header>

      {POPUP_GROUPS.map((group) => {
        const headingId = `vh-popup-group-${group.id}`;
        return (
          <section
            key={group.id}
            className="vh-group vh-popup-group"
            aria-labelledby={headingId}
          >
            <h2 id={headingId} className="vh-group-label vh-popup-group-label">
              {group.title}
            </h2>
            <div className="vh-card vh-grouped-card">
              <ul className="vh-toggle-list">
                {group.items.map((item) => {
                  const isNinePointer = item.kind === 'ninePointer';
                  const id = isNinePointer
                    ? 'popup-nine-pointer'
                    : `vh-feature-${item.key}`;
                  const label = isNinePointer
                    ? item.label
                    : FEATURE_LABEL_BY_KEY[item.key];
                  const checked = isNinePointer
                    ? settings.isNinePointer
                    : settings.features[item.key];
                  return (
                    <li key={id} className="vh-toggle-row vh-grouped-row">
                      <label htmlFor={id} className="vh-toggle-label">
                        <span className="vh-toggle-title">{label}</span>
                      </label>
                      <input
                        id={id}
                        className="vh-switch"
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = (e.currentTarget as HTMLInputElement).checked;
                          if (isNinePointer) {
                            void patchSettings({ isNinePointer: next });
                          } else {
                            void toggleFeature(item.key, next);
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
      })}

      <ExtensionFooter />
    </main>
  );
}

export default PopupApp;
