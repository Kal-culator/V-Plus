import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root';
import type {
  VitapAdapter,
  VtopNavTarget,
  VtopPageKind,
} from '../../adapters/vitap';
import { setFeatureEnabled } from '../../core/storage/client';
import type { ExtensionSettings } from '../../core/storage/schema';
import { toggleCommandPalette } from '../command-palette';
import { LogoutButton } from '../logout';

const QUICKBAR_LIGHT_DOM_STYLE_ATTR = 'data-vtop-helper-style';
const QUICKBAR_LIGHT_DOM_STYLE_VAL = 'quickbar-nav';
const QUICKLINKS_REPLACED_ATTR = 'data-vtop-helper-replaced';

const QUICKBAR_LIGHT_CSS = `
nav#vtopHeader#vtopHeader,
#vtopHeader {
  display: flex !important;
  align-items: center !important;
  justify-content: flex-start !important;
  flex-wrap: nowrap !important;
  width: 100% !important;
  max-width: none !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
}

nav#vtopHeader#vtopHeader.fixed-top {
  left: 0 !important;
  right: 0 !important;
}

nav#vtopHeader#vtopHeader > div,
nav#vtopHeader#vtopHeader > .container-fluid,
nav#vtopHeader#vtopHeader .container-fluid,
#vtopHeader > div,
#vtopHeader > .container-fluid,
#vtopHeader .container-fluid {
  display: flex !important;
  justify-content: flex-start !important;
  align-items: center !important;
  flex-wrap: nowrap !important;
  flex: 1 1 auto !important;
  gap: 6px !important;
  width: 100% !important;
  max-width: none !important;
  min-width: 0 !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
  box-sizing: border-box !important;
}

nav#vtopHeader#vtopHeader > .container-fluid > :is(.navbar-brand, .navbar-text, button, a) {
  flex: 0 0 auto !important;
}

nav#vtopHeader#vtopHeader > div > :has(#vtopHeaderBarControl),
nav#vtopHeader#vtopHeader > .container-fluid > :has(#vtopHeaderBarControl),
nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl,
nav#vtopHeader#vtopHeader .navbar-collapse#vtopHeaderBarControl#vtopHeaderBarControl,
#vtopHeader #vtopHeaderBarControl,
#vtopHeaderBarControl {
  display: flex !important;
  justify-content: flex-start !important;
  align-items: center !important;
  flex-wrap: nowrap !important;
  flex: 1 1 auto !important;
  min-width: 0 !important;
  max-width: none !important;
  width: 100% !important;
  gap: 6px !important;
  box-sizing: border-box !important;
}

#vtopHeader .navbar-brand img {
  width: auto !important;
  max-width: 128px !important;
  max-height: 38px !important;
  height: auto !important;
}

#vtopHeader .justify-content-between {
  justify-content: flex-start !important;
}

nav#vtopHeader#vtopHeader > .container-fluid > .navbar-brand,
#vtopHeader > .container-fluid > .navbar-brand {
  display: inline-flex !important;
  align-items: center !important;
  flex: 0 0 auto !important;
  margin-left: 2px !important;
  margin-right: 6px !important;
}

nav#vtopHeader#vtopHeader > .container-fluid > .navbar-text,
#vtopHeader > .container-fluid > .navbar-text {
  display: inline-flex !important;
  align-items: center !important;
  flex: 0 0 auto !important;
  margin-left: 2px !important;
  margin-right: 2px !important;
}

#vtopHeader .navbar-text i,
#vtopHeader .h4 {
  margin-bottom: 0 !important;
  line-height: 1 !important;
}

nav#vtopHeader#vtopHeader #quickLinks,
#vtopHeader #quickLinks,
#vtopHeaderBarControl #quickLinks,
#vtopHeader .d-inline-block#quickLinks,
#vtopHeader #quickLinks[${QUICKLINKS_REPLACED_ATTR}="true"],
nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > strong.mx-auto:empty,
#vtopHeader #vtopHeaderBarControl > strong.mx-auto:empty,
#vtopHeader #vtopHeaderBarControl > .mx-auto:empty {
  display: none !important;
  visibility: hidden !important;
}

nav#vtopHeader#vtopHeader > div > :is(.me-auto, .mx-auto),
nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > :not(vtop-helper-nav-actions):not(vtop-helper-nav-logout):not(.navbar-nav):not(vtop-helper-quick-bar):not(#vh-next-class),
#vtopHeader > div > :is(.me-auto, .mx-auto),
#vtopHeader #vtopHeaderBarControl > :not(vtop-helper-nav-actions):not(vtop-helper-nav-logout):not(.navbar-nav):not(vtop-helper-quick-bar):not(#vh-next-class) {
  margin-left: 0 !important;
  margin-right: 0 !important;
}

nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > vtop-helper-quick-bar,
#vtopHeader #vtopHeaderBarControl > vtop-helper-quick-bar,
#vtopHeader vtop-helper-quick-bar,
vtop-helper-quick-bar {
  display: inline-flex !important;
  visibility: visible !important;
  opacity: 1 !important;
  align-items: center !important;
  flex: 0 0 auto !important;
  margin: 0 0 0 4px !important;
}

nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class:not(.show),
#vtopHeader #vtopHeaderBarControl > #vh-next-class:not(.show),
#vh-next-class:not(.show) {
  display: none !important;
  margin-left: 0 !important;
}

nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > vtop-helper-nav-actions,
#vtopHeader #vtopHeaderBarControl > vtop-helper-nav-actions,
#vtopHeader vtop-helper-nav-actions,
vtop-helper-nav-actions {
  display: inline-flex !important;
  visibility: visible !important;
  opacity: 1 !important;
  align-items: center !important;
  margin-left: auto !important;
  margin-right: 4px !important;
  flex: 0 0 auto !important;
}

@media (min-width: 992px) {
  nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class.show,
  #vtopHeader #vtopHeaderBarControl > #vh-next-class.show {
    margin-left: auto !important;
    margin-right: 10px !important;
  }

  nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class.show ~ vtop-helper-nav-actions,
  #vtopHeader #vtopHeaderBarControl > #vh-next-class.show ~ vtop-helper-nav-actions {
    margin-left: 0 !important;
  }

  nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class.show ~ .navbar-nav.ms-auto,
  nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > #vh-next-class.show ~ ul.navbar-nav,
  #vtopHeader #vtopHeaderBarControl > #vh-next-class.show ~ .navbar-nav.ms-auto,
  #vtopHeader #vtopHeaderBarControl > #vh-next-class.show ~ ul.navbar-nav {
    margin-left: 2px !important;
  }
}

nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > .navbar-nav.ms-auto,
nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > ul.navbar-nav,
#vtopHeader #vtopHeaderBarControl > .navbar-nav.ms-auto,
#vtopHeader #vtopHeaderBarControl > ul.navbar-nav,
#vtopHeader .navbar-nav.ms-auto {
  margin-left: 2px !important;
  margin-right: 2px !important;
  flex: 0 0 auto !important;
  display: flex !important;
  flex-direction: row !important;
  align-items: center !important;
  gap: 4px !important;
}

#vtopHeader .navbar-nav .navbar-text,
#vtopHeader .navbar-nav .nav-link {
  white-space: nowrap !important;
  font-size: 12.5px !important;
}

nav#vtopHeader#vtopHeader #vtopHeaderBarControl#vtopHeaderBarControl > vtop-helper-nav-logout,
#vtopHeader #vtopHeaderBarControl > vtop-helper-nav-logout,
#vtopHeader vtop-helper-nav-logout,
vtop-helper-nav-logout {
  display: inline-flex !important;
  visibility: visible !important;
  align-items: center !important;
  margin-left: 2px !important;
  margin-right: 0 !important;
  flex: 0 0 auto !important;
}
`;

const ICON_BUTTON_BASE_CSS = `
  *, *::before, *::after {
    box-sizing: border-box;
  }

  .vh-nav-icon-btn {
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: rgba(241, 245, 249, 0.86);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease, transform 100ms ease;
  }

  .vh-nav-icon-btn:hover {
    background: rgba(255, 255, 255, 0.11);
    color: #ffffff;
  }

  .vh-nav-icon-btn:active {
    transform: translateY(1px);
  }

  .vh-nav-icon-btn[aria-pressed="true"] {
    background: rgba(56, 189, 248, 0.14);
    color: #7dd3fc;
  }

  .vh-nav-icon-logout {
    color: rgba(252, 165, 165, 0.9);
  }

  .vh-nav-icon-logout:hover {
    background: rgba(248, 113, 113, 0.18);
    color: #fecaca;
  }
`;

const NAV_ACTIONS_SHADOW_CSS = `
  :host {
    all: initial;
    display: inline-flex !important;
    visibility: visible !important;
    align-items: center !important;
    flex: 0 0 auto !important;
    margin-left: auto;
    vertical-align: middle !important;
  }

  ${ICON_BUTTON_BASE_CSS}

  .vh-nav-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    line-height: 1;
  }
`;

const LOGOUT_ICON_SHADOW_CSS = `
  :host {
    all: initial;
    display: inline-flex !important;
    visibility: visible !important;
    align-items: center !important;
    flex: 0 0 auto !important;
    vertical-align: middle !important;
  }

  ${ICON_BUTTON_BASE_CSS}
`;

const QUICKBAR_SHADOW_CSS = `
  :host {
    all: initial;
    display: inline-flex !important;
    visibility: visible !important;
    opacity: 1 !important;
    align-items: center !important;
    flex: 0 0 auto !important;
    margin: 0;
    box-sizing: border-box !important;
    vertical-align: middle !important;
  }

  ${ICON_BUTTON_BASE_CSS}

  .vh-qbar {
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    white-space: nowrap;
    gap: 10px;
    padding: 0;
    color: rgba(241, 245, 249, 0.88);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    font-size: 13.5px;
  }

  .vh-qbar-group {
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 2px;
  }

  .vh-search-btn {
    width: auto;
    height: 32px;
    padding: 0 10px;
    margin: 0 2px 0 0;
    border: 1px solid rgba(148, 163, 184, 0.16);
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.05);
    color: rgba(241, 245, 249, 0.9);
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex: 0 0 auto;
    flex-shrink: 0;
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 100ms ease;
  }

  .vh-search-btn:hover {
    background: rgba(255, 255, 255, 0.11);
    border-color: rgba(148, 163, 184, 0.3);
    color: #ffffff;
  }

  .vh-search-btn:active {
    transform: translateY(1px);
  }

  .vh-search-btn:focus-visible {
    outline: 2px solid #38bdf8;
    outline-offset: 1px;
  }

  .vh-qbar[data-theme="light"] .vh-search-btn {
    border-color: rgba(255, 255, 255, 0.24);
    background: rgba(255, 255, 255, 0.12);
    color: rgba(255, 255, 255, 0.94);
  }

  .vh-qbar[data-theme="light"] .vh-search-btn:hover {
    background: rgba(255, 255, 255, 0.2);
    border-color: rgba(255, 255, 255, 0.38);
    color: #ffffff;
  }

  .vh-search-label {
    line-height: 1;
  }

  @media (max-width: 1120px) {
    .vh-search-btn {
      width: 32px;
      padding: 0;
      gap: 0;
    }

    .vh-search-label {
      display: none;
    }
  }

  .vh-qbar-btn {
    position: relative;
    height: 34px;
    padding: 0 11px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: rgba(241, 245, 249, 0.88);
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 500;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background-color 150ms ease, color 150ms ease;
  }

  .vh-qbar-btn:hover {
    background: rgba(255, 255, 255, 0.09);
    color: #ffffff;
  }

  .vh-qbar-btn:active {
    transform: translateY(1px);
  }

  .vh-qbar-btn.is-active,
  .vh-qbar-btn[aria-current="page"] {
    background: rgba(255, 255, 255, 0.08);
    color: #ffffff;
    font-weight: 600;
  }

  .vh-qbar-btn.is-active::after,
  .vh-qbar-btn[aria-current="page"]::after {
    content: '';
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 2px;
    height: 2px;
    border-radius: 2px;
    background: #38bdf8;
  }

  .vh-qbar-right {
    display: inline-flex;
    align-items: center;
    flex-wrap: nowrap;
    gap: 4px;
    margin-left: auto;
  }

  .vh-dropdown {
    position: relative;
  }

  .vh-dropdown-menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    min-width: 156px;
    padding: 6px;
    border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(17, 24, 39, 0.96);
    backdrop-filter: blur(16px);
    color: #f1f5f9;
    box-shadow: 0 14px 32px rgba(2, 6, 23, 0.5);
    display: flex;
    flex-direction: column;
    gap: 3px;
    z-index: 1080;
  }

  .vh-dropdown-item {
    border: 0;
    background: transparent;
    color: rgba(241, 245, 249, 0.9);
    text-align: left;
    padding: 8px 11px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .vh-dropdown-item:hover,
  .vh-dropdown-item.is-active {
    background: rgba(255, 255, 255, 0.09);
    color: #ffffff;
  }

  .vh-qbar[data-theme="light"] .vh-dropdown-menu {
    border: 1px solid rgba(15, 23, 42, 0.14);
    background: rgba(255, 255, 255, 0.98);
    color: #0f172a;
    box-shadow: 0 14px 32px rgba(15, 23, 42, 0.16);
  }

  .vh-qbar[data-theme="light"] .vh-dropdown-item {
    color: #334155;
  }

  .vh-qbar[data-theme="light"] .vh-dropdown-item:hover,
  .vh-qbar[data-theme="light"] .vh-dropdown-item.is-active {
    background: rgba(15, 23, 42, 0.07);
    color: #0f172a;
  }
`;

const PRIMARY_NAV_ITEMS: ReadonlyArray<{ label: string; target: VtopNavTarget }> = [
  { label: 'Timetable', target: 'timetable' },
  { label: 'Course Page', target: 'course-page' },
  { label: 'Marks', target: 'marks' },
  { label: 'Grades', target: 'grades' },
  { label: 'Attendance', target: 'attendance' },
];

const OUTING_NAV_ITEMS: ReadonlyArray<{ label: string; target: VtopNavTarget }> = [
  { label: 'Weekend', target: 'outing-weekend' },
  { label: 'General', target: 'outing-general' },
];

function pageMatchesNavTarget(
  activePage: VtopPageKind | undefined,
  target: VtopNavTarget,
): boolean {
  if (!activePage) {
    return false;
  }
  if (target === 'grades') {
    return activePage === 'grade-history';
  }
  return activePage === target;
}

function ThemeModeIcon({ darkMode }: { darkMode: boolean }) {
  if (darkMode) {
    return (
      <svg
        viewBox="0 0 24 24"
        width="17"
        height="17"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2" />
        <path d="M12 20v2" />
        <path d="m4.93 4.93 1.41 1.41" />
        <path d="m17.66 17.66 1.41 1.41" />
        <path d="M2 12h2" />
        <path d="M20 12h2" />
        <path d="m6.34 17.66-1.41 1.41" />
        <path d="m19.07 4.93-1.41 1.41" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

function PrivacyModeIcon({ privacyMode }: { privacyMode: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
      <circle cx="12" cy="12" r="2.5" />
      {privacyMode && <line x1="4" y1="4" x2="20" y2="20" />}
    </svg>
  );
}

export function NavActionIcons({ settings }: { settings: ExtensionSettings }) {
  const darkLabel = `Dark Mode: ${settings.features.darkMode ? 'On' : 'Off'}`;
  const privacyLabel = `Privacy Mode: ${settings.features.privacyMode ? 'On' : 'Off'}`;

  return (
    <div className="vh-nav-actions" role="group" aria-label="Theme and Privacy Toggles">
      <button
        type="button"
        className="vh-nav-icon-btn"
        aria-pressed={settings.features.darkMode}
        aria-label={darkLabel}
        title={darkLabel}
        onClick={() => {
          void setFeatureEnabled('darkMode', !settings.features.darkMode);
        }}
      >
        <ThemeModeIcon darkMode={settings.features.darkMode} />
      </button>

      <button
        type="button"
        className="vh-nav-icon-btn"
        aria-pressed={settings.features.privacyMode}
        aria-label={privacyLabel}
        title={privacyLabel}
        onClick={() => {
          void setFeatureEnabled('privacyMode', !settings.features.privacyMode);
        }}
      >
        <PrivacyModeIcon privacyMode={settings.features.privacyMode} />
      </button>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="20" y1="20" x2="16.2" y2="16.2" />
    </svg>
  );
}

function getQuickSearchLabel(): string {
  const isMac =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent || '');
  return `Quick Search (${isMac ? '⌘K' : 'Ctrl+K'})`;
}

export interface QuickBarProps {
  doc: Document;
  adapter: VitapAdapter;
  settings: ExtensionSettings;
  showRightActions?: boolean;
  showLogout?: boolean;
  activePage?: VtopPageKind;
}

/** Unified Quick-Access links and optional right icon toggles rendered inside VTOP's #vtopHeader navbar via Shadow DOM. */
export function QuickBar({
  doc,
  adapter,
  settings,
  showRightActions = true,
  showLogout = true,
  activePage,
}: QuickBarProps) {
  const [outingOpen, setOutingOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!outingOpen) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      if (!dropdownRef.current) {
        return;
      }
      const path =
        typeof event.composedPath === 'function' ? event.composedPath() : [];
      const clickedInside =
        path.includes(dropdownRef.current) ||
        (event.target instanceof Node &&
          dropdownRef.current.contains(event.target));
      if (!clickedInside) {
        setOutingOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOutingOpen(false);
      }
    };
    doc.addEventListener('mousedown', handlePointerDown);
    doc.addEventListener('keydown', handleKeyDown);
    return () => {
      doc.removeEventListener('mousedown', handlePointerDown);
      doc.removeEventListener('keydown', handleKeyDown);
    };
  }, [doc, outingOpen]);

  const navigate = (target: VtopNavTarget) => {
    setOutingOpen(false);
    adapter.triggerNav(doc, target);
  };

  const isOutingActive =
    activePage === 'outing-weekend' || activePage === 'outing-general';
  const searchLabel = getQuickSearchLabel();

  return (
    <nav
      className="vh-qbar"
      data-theme={settings.features.darkMode ? 'dark' : 'light'}
      aria-label="VTOP Quick Access"
    >
      <div className="vh-qbar-group">
        <button
          type="button"
          className="vh-search-btn"
          aria-label={searchLabel}
          title={searchLabel}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOutingOpen(false);
            toggleCommandPalette(doc);
          }}
        >
          <SearchIcon />
          <span className="vh-search-label">Search</span>
        </button>

        {PRIMARY_NAV_ITEMS.map((item) => {
          const active = pageMatchesNavTarget(activePage, item.target);
          return (
            <button
              key={item.target}
              type="button"
              className={`vh-qbar-btn ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => navigate(item.target)}
            >
              {item.label}
            </button>
          );
        })}

        <div className="vh-dropdown" ref={dropdownRef}>
          <button
            type="button"
            className={`vh-qbar-btn ${isOutingActive ? 'is-active' : ''}`}
            aria-haspopup="menu"
            aria-expanded={outingOpen}
            aria-current={isOutingActive ? 'page' : undefined}
            onClick={() => setOutingOpen((prev) => !prev)}
          >
            Outing ▾
          </button>
          {outingOpen && (
            <div className="vh-dropdown-menu" role="menu">
              {OUTING_NAV_ITEMS.map((item) => {
                const active = pageMatchesNavTarget(activePage, item.target);
                return (
                  <button
                    key={item.target}
                    type="button"
                    role="menuitem"
                    className={`vh-dropdown-item ${active ? 'is-active' : ''}`}
                    onClick={() => navigate(item.target)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {(showRightActions || (showLogout && settings.features.logout)) && (
        <div className="vh-qbar-right">
          {showRightActions && <NavActionIcons settings={settings} />}
          {showLogout && settings.features.logout && (
            <LogoutButton
              doc={doc}
              adapter={adapter}
              className="vh-nav-icon-btn vh-nav-icon-logout"
              iconOnly
            />
          )}
        </div>
      )}
    </nav>
  );
}

export interface QuickBarMountTarget {
  anchor: Element;
  append: 'first' | 'last' | 'before' | 'after';
  hiddenQuickLinksEl: HTMLElement | null;
  profileNav: Element | null;
  rightLogoutAnchor: Element | null;
}

function isSpacerOrNonIconChild(child: Element): boolean {
  const tag = child.tagName.toUpperCase();
  if (tag === 'SCRIPT' || tag === 'STYLE') {
    return true;
  }
  if (
    child.classList.contains('mx-auto') ||
    child.classList.contains('me-auto') ||
    child.classList.contains('ms-auto')
  ) {
    return true;
  }
  if (tag === 'A' || tag === 'BUTTON') {
    return false;
  }
  return (
    (child.textContent ?? '').trim() === '' &&
    !child.querySelector('a, button, i, svg, img')
  );
}

/** Resolve the native #vtopHeader control target so flat nav links mount flush-left and icon actions flank the student profile on the right. */
export function resolveQuickBarMountTarget(doc: Document): QuickBarMountTarget | null {
  const barControl = doc.querySelector('#vtopHeaderBarControl');
  if (barControl) {
    const profileNav = barControl.querySelector('.navbar-nav.ms-auto');
    const rightLogoutAnchor = profileNav ? barControl : null;
    const rawQuickLinks = doc.querySelector('#vtopHeader #quickLinks');
    const hiddenQuickLinksEl =
      rawQuickLinks instanceof HTMLElement ? rawQuickLinks : null;

    let lastLeftIcon: Element | null = null;
    for (const child of barControl.children) {
      if (child === profileNav) {
        break;
      }
      if (/^VTOP-HELPER-/i.test(child.tagName)) {
        continue;
      }
      if (
        child === hiddenQuickLinksEl ||
        child.id === 'quickLinks' ||
        (hiddenQuickLinksEl && child.contains(hiddenQuickLinksEl))
      ) {
        continue;
      }
      if (isSpacerOrNonIconChild(child)) {
        continue;
      }
      lastLeftIcon = child;
    }

    if (lastLeftIcon) {
      return {
        anchor: lastLeftIcon,
        append: 'after',
        hiddenQuickLinksEl,
        profileNav,
        rightLogoutAnchor,
      };
    }

    return {
      anchor: barControl,
      append: 'first',
      hiddenQuickLinksEl,
      profileNav,
      rightLogoutAnchor,
    };
  }

  const headerContainer = doc.querySelector('#vtopHeader .container-fluid, #vtopHeader');
  if (headerContainer) {
    return {
      anchor: headerContainer,
      append: 'last',
      hiddenQuickLinksEl: null,
      profileNav: null,
      rightLogoutAnchor: null,
    };
  }

  return null;
}

function ensureQuickBarLightStyle(doc: Document): void {
  const existing = doc.querySelector(
    `style[${QUICKBAR_LIGHT_DOM_STYLE_ATTR}="${QUICKBAR_LIGHT_DOM_STYLE_VAL}"]`,
  );
  if (existing) {
    if (existing.textContent !== QUICKBAR_LIGHT_CSS) {
      existing.textContent = QUICKBAR_LIGHT_CSS;
    }
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(QUICKBAR_LIGHT_DOM_STYLE_ATTR, QUICKBAR_LIGHT_DOM_STYLE_VAL);
  style.textContent = QUICKBAR_LIGHT_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

export interface QuickBarMountHandle {
  update: (nextSettings: ExtensionSettings, nextActivePage?: VtopPageKind) => void;
  unmount: () => void;
  isConnected: () => boolean;
}

const mountTokenByDoc = new WeakMap<Document, number>();
const mountQueueByDoc = new WeakMap<Document, Promise<void>>();
const activeCleanupByDoc = new WeakMap<Document, () => void>();

function removeStaleNavbarHosts(doc: Document): void {
  for (const stale of doc.querySelectorAll(
    'vtop-helper-quick-bar, vtop-helper-nav-actions, vtop-helper-nav-logout',
  )) {
    stale.remove();
  }
}

/** Mount Quick-Access navbar links and right-side icon controls inside VTOP's #vtopHeader via Shadow DOM, deduplicated per Document. */
export function mountQuickBar(
  ctx: ContentScriptContext,
  doc: Document,
  adapter: VitapAdapter,
  initialSettings: ExtensionSettings,
  initialActivePage?: VtopPageKind,
): Promise<QuickBarMountHandle | null> {
  const token = (mountTokenByDoc.get(doc) ?? 0) + 1;
  mountTokenByDoc.set(doc, token);

  const priorQueue = mountQueueByDoc.get(doc) ?? Promise.resolve();
  let resultingHandle: QuickBarMountHandle | null = null;

  const task = priorQueue
    .catch(() => {})
    .then(async () => {
      if (ctx.isInvalid || mountTokenByDoc.get(doc) !== token) {
        return;
      }

      activeCleanupByDoc.get(doc)?.();
      activeCleanupByDoc.delete(doc);
      removeStaleNavbarHosts(doc);

      const target = resolveQuickBarMountTarget(doc);
      if (!target) {
        return;
      }

      let latestSettings = initialSettings;
      let latestPage = initialActivePage;
      let rootContainer: HTMLElement | null = null;
      let actionsContainer: HTMLElement | null = null;
      let logoutContainer: HTMLElement | null = null;
      let hostEl: HTMLElement | null = null;
      let actionsHostEl: HTMLElement | null = null;
      let logoutHostEl: HTMLElement | null = null;
      let unmounted = false;

      const hasRightSlots =
        target.profileNav !== null && target.rightLogoutAnchor !== null;

      const renderBar = () => {
        if (unmounted) {
          return;
        }
        if (rootContainer) {
          render(
            <QuickBar
              doc={doc}
              adapter={adapter}
              settings={latestSettings}
              showRightActions={!hasRightSlots}
              showLogout={!hasRightSlots}
              activePage={latestPage}
            />,
            rootContainer,
          );
        }
        if (actionsContainer) {
          render(<NavActionIcons settings={latestSettings} />, actionsContainer);
        }
        if (logoutContainer) {
          render(
            latestSettings.features.logout ? (
              <LogoutButton
                doc={doc}
                adapter={adapter}
                className="vh-nav-icon-btn vh-nav-icon-logout"
                iconOnly
              />
            ) : null,
            logoutContainer,
          );
        }
      };

      const ui: ShadowRootContentScriptUi<HTMLElement> = await createShadowRootUi(ctx, {
        name: 'vtop-helper-quick-bar',
        position: 'inline',
        inheritStyles: true,
        anchor: target.anchor,
        append: target.append,
        css: QUICKBAR_SHADOW_CSS,
        isolateEvents: true,
        onMount(container, _shadow, shadowHost) {
          shadowHost.dataset.vtopHelperHost = 'true';
          hostEl = shadowHost;
          rootContainer = container;
          ensureQuickBarLightStyle(doc);
          if (target.hiddenQuickLinksEl) {
            target.hiddenQuickLinksEl.setAttribute(QUICKLINKS_REPLACED_ATTR, 'true');
          }
          renderBar();
          return container;
        },
        onRemove(container) {
          if (target.hiddenQuickLinksEl) {
            target.hiddenQuickLinksEl.removeAttribute(QUICKLINKS_REPLACED_ATTR);
          }
          if (container) {
            render(null, container);
          }
          rootContainer = null;
          hostEl = null;
        },
      });

      if (ctx.isInvalid || mountTokenByDoc.get(doc) !== token) {
        return;
      }

      ui.mount();

      let actionsUi: ShadowRootContentScriptUi<HTMLElement> | null = null;
      let logoutUi: ShadowRootContentScriptUi<HTMLElement> | null = null;

      if (hasRightSlots && target.profileNav && target.rightLogoutAnchor) {
        actionsUi = await createShadowRootUi(ctx, {
          name: 'vtop-helper-nav-actions',
          position: 'inline',
          inheritStyles: true,
          anchor: target.profileNav,
          append: 'before',
          css: NAV_ACTIONS_SHADOW_CSS,
          isolateEvents: true,
          onMount(container, _shadow, shadowHost) {
            shadowHost.dataset.vtopHelperHost = 'true';
            actionsHostEl = shadowHost;
            actionsContainer = container;
            renderBar();
            return container;
          },
          onRemove(container) {
            if (container) {
              render(null, container);
            }
            actionsContainer = null;
            actionsHostEl = null;
          },
        });

        if (ctx.isInvalid || mountTokenByDoc.get(doc) !== token) {
          ui.remove();
          return;
        }
        actionsUi.mount();

        logoutUi = await createShadowRootUi(ctx, {
          name: 'vtop-helper-nav-logout',
          position: 'inline',
          inheritStyles: true,
          anchor: target.rightLogoutAnchor,
          append: 'last',
          css: LOGOUT_ICON_SHADOW_CSS,
          isolateEvents: true,
          onMount(container, _shadow, shadowHost) {
            shadowHost.dataset.vtopHelperHost = 'true';
            logoutHostEl = shadowHost;
            logoutContainer = container;
            renderBar();
            return container;
          },
          onRemove(container) {
            if (container) {
              render(null, container);
            }
            logoutContainer = null;
            logoutHostEl = null;
          },
        });

        if (ctx.isInvalid || mountTokenByDoc.get(doc) !== token) {
          actionsUi.remove();
          ui.remove();
          return;
        }
        logoutUi.mount();
      }

      const unmount = () => {
        if (unmounted) {
          return;
        }
        unmounted = true;
        logoutUi?.remove();
        actionsUi?.remove();
        ui.remove();
        if (activeCleanupByDoc.get(doc) === unmount) {
          activeCleanupByDoc.delete(doc);
        }
      };

      activeCleanupByDoc.set(doc, unmount);
      doc.dispatchEvent(new CustomEvent('vtop-helper:quickbar-mounted'));

      resultingHandle = {
        update: (nextSettings, nextActivePage) => {
          latestSettings = nextSettings;
          if (nextActivePage !== undefined) {
            latestPage = nextActivePage;
          }
          renderBar();
        },
        unmount,
        isConnected: () =>
          !unmounted &&
          (hostEl?.isConnected ?? false) &&
          (!hasRightSlots ||
            ((actionsHostEl?.isConnected ?? false) &&
              (logoutHostEl?.isConnected ?? false))),
      };
    });

  mountQueueByDoc.set(doc, task);
  return task.then(() => resultingHandle);
}
