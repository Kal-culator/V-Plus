const DARK_STYLE_ATTR = 'data-vtop-helper-style';
const DARK_STYLE_VALUE = 'dark';

const CRITICAL_EARLY_DARK_CSS = `:root {
  --vh-bg: #f8fafc;
  --vh-surface: #ffffff;
  --vh-text: #0f172a;
}

html[data-vtop-dark="true"] {
  color-scheme: dark;
  --vh-bg: #090d16;
  --vh-surface: #111827;
  --vh-surface-alt: #1e293b;
  --vh-border: rgba(148, 163, 184, 0.14);
  --vh-text: #f1f5f9;
  --vh-text-muted: #94a3b8;
  background-color: var(--vh-bg) !important;
  color: var(--vh-text) !important;
}

html[data-vtop-dark="true"] body,
html[data-vtop-dark="true"] .WhiteBackground,
html[data-vtop-dark="true"] [class*="WhiteBackground"],
html[data-vtop-dark="true"] .wrapper,
html[data-vtop-dark="true"] .content-wrapper,
html[data-vtop-dark="true"] .content,
html[data-vtop-dark="true"] #page_outline,
html[data-vtop-dark="true"] #page-holder,
html[data-vtop-dark="true"] .container-fluid:not(#vtopHeader .container-fluid),
html[data-vtop-dark="true"] #core-container,
html[data-vtop-dark="true"] #b3wrapper,
html[data-vtop-dark="true"] #b5wrapper,
html[data-vtop-dark="true"] #page-wrapper,
html[data-vtop-dark="true"] #b5-pagewrapper,
html[data-vtop-dark="true"] #main-section,
html[data-vtop-dark="true"] main,
html[data-vtop-dark="true"] footer,
html[data-vtop-dark="true"] .footer,
html[data-vtop-dark="true"] .main-footer,
html[data-vtop-dark="true"] #footer,
html[data-vtop-dark="true"] .fixed-bottom {
  background-color: var(--vh-bg) !important;
  background-image: none !important;
  color: var(--vh-text) !important;
}

html[data-vtop-dark="true"] #vtopHeader,
html[data-vtop-dark="true"] #vtopHeader.bg-light,
html[data-vtop-dark="true"] #vtopHeader.navbar-light,
html[data-vtop-dark="true"] #vtopHeader.headerBackgroundColor {
  background-color: rgba(9, 13, 22, 0.78) !important;
  background-image: none !important;
  color: var(--vh-text) !important;
}

html[data-vtop-dark="true"] :is(.card, .box, .panel, .modal-content, .dropdown-menu) {
  background-color: var(--vh-surface) !important;
  color: var(--vh-text) !important;
}

html[data-vtop-dark="true"] :is(input, select, textarea, .form-control, .form-select):not([type="checkbox"]):not([type="radio"]):not(img) {
  background-color: #0f172a !important;
  color: var(--vh-text) !important;
}

body:has(nav#vtopHeader#vtopHeader.fixed-top),
body:has(#sidePanel#sidePanel),
html[data-vtop-dark="true"] body {
  padding-top: 66px !important;
  margin-top: 0 !important;
}

nav#vtopHeader#vtopHeader {
  height: 66px !important;
  min-height: 66px !important;
  box-sizing: border-box !important;
}

@media (min-width: 576px) {
  #sidePanel#sidePanel {
    position: fixed !important;
    left: 0 !important;
    top: 66px !important;
    bottom: 0 !important;
    width: 52px !important;
    min-width: 52px !important;
    margin-top: 0 !important;
  }

  body:has(#sidePanel#sidePanel) #core-container {
    padding-left: 68px !important;
    box-sizing: border-box !important;
  }
}

html[data-vtop-dark="true"] #sidePanel#sidePanel {
  background-color: rgba(12, 19, 38, 0.84) !important;
}
`;

function ensureEarlyStyle(doc: Document): void {
  const targetParent = doc.head ?? doc.documentElement;
  if (!targetParent) {
    return;
  }
  const existing = doc.querySelector(`style[${DARK_STYLE_ATTR}="${DARK_STYLE_VALUE}"]`);
  if (existing) {
    return;
  }
  const style = doc.createElement('style');
  style.setAttribute(DARK_STYLE_ATTR, DARK_STYLE_VALUE);
  style.textContent = CRITICAL_EARLY_DARK_CSS;
  targetParent.appendChild(style);
}

/**
 * Minimal zero-FOUC dark paint helper for the document_start script.
 * Does NOT import full runtime stylesheets, DOM sanitizers, or observers.
 */
export function applyEarlyDarkMode(doc: Document, enabled: boolean): void {
  ensureEarlyStyle(doc);
  if (enabled) {
    doc.documentElement.dataset.vtopDark = 'true';
  } else {
    delete doc.documentElement.dataset.vtopDark;
  }
}
