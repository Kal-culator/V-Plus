import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import packageMeta from '../../../package.json';
import {
  getSettings,
  setFeatureEnabled,
  updateSettings,
  watchSettings,
} from '../../core/storage/client';

export const VTOP_PORTAL_URL = 'https://vtop.vitap.ac.in/vtop/';
export const UNOFFICIAL_DISCLAIMER =
  'Unofficial student-built extension • Not affiliated with VIT-AP University';

interface PackageRepoMeta {
  homepage?: string;
  repository?: string | { url?: string };
}

function resolveRepositoryUrl(meta: PackageRepoMeta): string {
  const homepage = meta.homepage?.trim();
  if (homepage) {
    return homepage;
  }
  const rawRepo =
    typeof meta.repository === 'string'
      ? meta.repository
      : meta.repository?.url;
  return (rawRepo ?? '')
    .trim()
    .replace(/^git\+/i, '')
    .replace(/\.git$/i, '');
}

export const REPOSITORY_URL = resolveRepositoryUrl(packageMeta as PackageRepoMeta);

export function getExtensionVersion(): string {
  const fallback = (packageMeta as { version?: string }).version || '1.4.2';
  try {
    return browser?.runtime?.getManifest?.()?.version || fallback;
  } catch {
    return fallback;
  }
}

export function openVtopPortal(): void {
  if (typeof browser?.tabs?.create === 'function') {
    void browser.tabs.create({ url: VTOP_PORTAL_URL });
    return;
  }
  window.open(VTOP_PORTAL_URL, '_blank', 'noopener,noreferrer');
}
import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
  type FeatureKey,
  type SettingsPatch,
} from '../../core/storage/schema';
import { maskSensitiveValue } from '../privacy-mode';

export interface FeatureCatalogEntry {
  key: FeatureKey;
  label: string;
  description: string;
}

export const FEATURE_CATALOG: readonly FeatureCatalogEntry[] = [
  {
    key: 'darkMode',
    label: 'Dark Mode',
    description: 'Zero-flash dark theme across VTOP tables, cards, and modals.',
  },
  {
    key: 'quickBar',
    label: 'Top Quick-Access Bar',
    description: 'Unified navbar shortcuts for Marks, Grades, Attendance, Outing & toggles.',
  },
  {
    key: 'logout',
    label: 'Fixed Logout Button',
    description: 'Always-accessible logout in quick bar or standalone floating pill.',
  },
  {
    key: 'privacyMode',
    label: 'Privacy Mode',
    description: 'Blur and mask Marks, Grades, and CGPA across VTOP and calculators.',
  },
  {
    key: 'timetable',
    label: 'Redesigned Timetable',
    description: 'Color-coded weekly Theory/Lab schedule grid with native toggle.',
  },
  {
    key: 'attendanceCalc',
    label: 'Attendance Calculator',
    description: 'Can Bunk / Need metrics locked to 75% with live + / - simulation.',
  },
  {
    key: 'cgpaCalc',
    label: 'CGPA & Target Planner',
    description: 'Target SGPA calculator and per-course semester grade sliders.',
  },
  {
    key: 'autoStudentLogin',
    label: 'Auto-Open Student Login',
    description: 'Skip the role-selection landing page and open Student Login automatically.',
  },
  {
    key: 'autoSolveCaptcha',
    label: 'Auto-Solve Image CAPTCHA',
    description: 'Solve inline login CAPTCHAs offline in the browser.',
  },
  {
    key: 'autoSubmitLogin',
    label: 'Auto-Submit Login',
    description: 'Submit /vtop/login automatically once saved credentials and CAPTCHA are ready (pauses on OTP).',
  },
  {
    key: 'rememberSemester',
    label: 'Remember Semester',
    description: 'Automatically select your active or last-used semester on Attendance & Course Page.',
  },
];

export interface UseExtensionSettingsResult {
  settings: ExtensionSettings;
  loaded: boolean;
  toggleFeature: (key: FeatureKey, enabled: boolean) => Promise<void>;
  patchSettings: (patch: SettingsPatch) => Promise<void>;
}

/** Subscribe a Preact view to chrome.storage.local extension settings. */
export function useExtensionSettings(): UseExtensionSettingsResult {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const mutatedRef = useRef(false);

  useEffect(() => {
    let active = true;
    void getSettings().then((initial) => {
      if (active && !mutatedRef.current) {
        setSettings(initial);
        setLoaded(true);
      }
    });
    const unwatch = watchSettings((next) => {
      if (active) {
        setSettings(next);
      }
    });
    return () => {
      active = false;
      unwatch();
    };
  }, []);

  const toggleFeature = async (key: FeatureKey, enabled: boolean): Promise<void> => {
    mutatedRef.current = true;
    const next = await setFeatureEnabled(key, enabled);
    setSettings(next);
  };

  const patchSettings = async (patch: SettingsPatch): Promise<void> => {
    mutatedRef.current = true;
    const next = await updateSettings(patch);
    setSettings(next);
  };

  return { settings, loaded, toggleFeature, patchSettings };
}

interface AttendanceDefaultsFieldsProps {
  idPrefix: string;
  settings: ExtensionSettings;
  onPatch: (patch: SettingsPatch) => Promise<void>;
  ninePointerLabel: string;
}

/** Shared 9-Pointer control reused across Popup and Options. */
export function AttendanceDefaultsFields({
  idPrefix,
  settings,
  onPatch,
  ninePointerLabel,
}: AttendanceDefaultsFieldsProps) {
  return (
    <div className="vh-field-row">
      <label htmlFor={`${idPrefix}-nine-pointer`}>{ninePointerLabel}</label>
      <input
        id={`${idPrefix}-nine-pointer`}
        className="vh-switch"
        type="checkbox"
        checked={settings.isNinePointer}
        onChange={(e) => {
          void onPatch({
            isNinePointer: (e.currentTarget as HTMLInputElement).checked,
          });
        }}
      />
    </div>
  );
}

export const CHROME_REVIEWS_URL =
  'https://chromewebstore.google.com/detail/ibdahidleidcipnaemdjblmpbjpeeceo/reviews';
export const REVIEW_URL =
  import.meta.env.BROWSER === 'firefox' ? '' : CHROME_REVIEWS_URL;

interface FooterLinkItem {
  label: string;
  href: string;
}

/** Shared compact single-line Popup and Options footer. */
export function ExtensionFooter() {
  const links: FooterLinkItem[] = [];
  if (REPOSITORY_URL) {
    links.push({ label: 'GitHub', href: REPOSITORY_URL });
    links.push({
      label: 'Report a Bug',
      href: `${REPOSITORY_URL.replace(/\/+$/, '')}/issues`,
    });
  }
  if (REVIEW_URL) {
    links.push({ label: 'Rate V+', href: REVIEW_URL });
  }

  return (
    <footer className="vh-footer vh-popup-footer">
      {links.flatMap((link, idx) => {
        const anchor = (
          <a
            key={link.label}
            className="vh-footer-link"
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {link.label}
          </a>
        );
        if (idx === 0) {
          return [anchor];
        }
        return [
          <span
            key={`sep-${link.label}`}
            className="vh-footer-sep"
            aria-hidden="true"
          >
            •
          </span>,
          anchor,
        ];
      })}
    </footer>
  );
}

interface FeatureToggleListProps {
  settings: ExtensionSettings;
  onToggle: (key: FeatureKey, enabled: boolean) => Promise<void>;
  compact?: boolean;
}

/** Shared list of all 11 feature on/off toggles. */
export function FeatureToggleList({
  settings,
  onToggle,
  compact = false,
}: FeatureToggleListProps) {
  return (
    <ul className="vh-toggle-list">
      {FEATURE_CATALOG.map((item) => {
        const checked = settings.features[item.key];
        const id = `vh-feature-${item.key}`;
        return (
          <li key={item.key} className="vh-toggle-row">
            <label htmlFor={id} className="vh-toggle-label">
              <span className="vh-toggle-title">{item.label}</span>
              {!compact && (
                <span className="vh-toggle-desc">{item.description}</span>
              )}
            </label>
            <input
              id={id}
              className="vh-switch"
              type="checkbox"
              checked={checked}
              onChange={(e) => {
                void onToggle(item.key, (e.currentTarget as HTMLInputElement).checked);
              }}
            />
          </li>
        );
      })}
    </ul>
  );
}

interface SensitiveValueProps {
  value: string;
  privacyEnabled: boolean;
  allowPeek: boolean;
}

/** Shadow-DOM friendly masked text helper with independent per-item eye toggle. */
export function SensitiveValue({
  value,
  privacyEnabled,
  allowPeek,
}: SensitiveValueProps) {
  const [peeked, setPeeked] = useState(false);

  useEffect(() => {
    if (!privacyEnabled) {
      setPeeked(false);
    }
  }, [privacyEnabled]);

  if (!privacyEnabled) {
    return <span>{value}</span>;
  }

  const revealed = peeked;
  return (
    <span className="vh-sensitive-group">
      <span
        className={`vh-sensitive ${revealed ? 'is-revealed' : 'is-masked'}`}
        onClick={
          allowPeek
            ? () => setPeeked((prev) => !prev)
            : undefined
        }
        title={allowPeek ? 'Click to peek' : undefined}
      >
        {revealed ? value : maskSensitiveValue(value, true)}
      </span>
      <button
        type="button"
        className="vh-eye-btn"
        aria-label={revealed ? 'Hide value' : 'Reveal value'}
        aria-pressed={revealed}
        title={revealed ? 'Hide value' : 'Reveal value'}
        onClick={() => setPeeked((prev) => !prev)}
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
    </span>
  );
}
