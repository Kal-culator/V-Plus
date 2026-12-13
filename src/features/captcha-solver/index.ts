import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { AUTO_LOGIN_STORAGE_KEY } from '../auto-student-login';
import { solveImageElement } from './solver';

export type { RgbImage } from './preprocess';
export {
  CAPTCHA_HEIGHT,
  CAPTCHA_INPUTS,
  CAPTCHA_LABELS,
  CAPTCHA_WIDTH,
  decodeBase64Bytes,
  EXPECTED_MODEL_BYTES,
  getEmbeddedCaptchaModel,
  parseCaptchaModelBytes,
} from './model';
export {
  decodeBaselineJpeg,
  decodeDataUrlToRgb,
  extractRgbFromImageElement,
  saturationBlocks,
  thresholdBlock,
} from './preprocess';
export { solveDataUrl, solveImageElement, solveRgbPixels } from './solver';

const LOGIN_PATH_RE = /^\/vtop\/(?:login|prelogin\/setup|open\/page)\/?$/i;
const STRICT_LOGIN_PATH_RE = /^\/vtop\/(?:login|prelogin\/setup)\/?$/i;
const OTP_PATH_RE = /^\/vtop\/.*(?:otp|verify)/i;
const LOGGED_IN_SELECTOR =
  '#authorizedIDX, #logoutForm1, form[action*="/vtop/logout" i], #authorizedID, #navbarDropdown, #expandedSideBar, #sidePanel';
const LOGIN_FORM_SELECTOR = 'form[action*="/vtop/login" i], #vtopLoginForm';
const PRIMARY_CAPTCHA_IMG_SELECTOR =
  'img.form-control.img-fluid.bg-light.border-0[src^="data:image"]';
const FALLBACK_CAPTCHA_IMG_SELECTOR = '#captchaBlock img[src^="data:image"]';
const USERNAME_INPUT_SELECTOR = 'input[name="username" i], #username';
const PASSWORD_INPUT_SELECTOR = 'input[type="password"]';
const SUBMIT_CONTROL_SELECTOR =
  '#submitBtn, button[type="submit"], input[type="submit"], button:not([type="button"]):not([type="reset"])';
const RECAPTCHA_WIDGET_SELECTOR =
  '.g-recaptcha, .grecaptcha-badge, iframe[src*="recaptcha" i], iframe[title*="recaptcha" i]';
const OPEN_PAGE_URL = '/vtop/open/page';
const OTP_INPUT_SELECTOR =
  '#otp, input[name*="otp" i], input[id*="otp" i], input[placeholder*="otp" i], input[autocomplete="one-time-code"]';
const LOGIN_ERROR_SELECTOR =
  '.alert, .text-danger, [role="alert"], .invalid-feedback, .error';
const LOGIN_ERROR_TEXT_RE =
  /(?:invalid\s+user(?:name)?|invalid\s+password|invalid\s+credentials|incorrect\s+password|wrong\s+(?:username|password)|account\s+(?:is\s+)?locked|\blocked\b|\bblocked\b)/i;
const OTP_PROMPT_TEXT_RE =
  /(?:\botp\b|one[- ]time\s+password|verification\s+code|additional\s+verification)/i;

export const AUTO_LOGIN_ATTEMPTS_KEY = 'vh_auto_login_attempts';
export const MISSING_CAPTCHA_RELOADS_KEY = 'vh_missing_captcha_reloads';
export const MAX_AUTO_SUBMIT_ATTEMPTS = 2;
export const MAX_MISSING_CAPTCHA_RELOADS = 4;
export const AUTO_SUBMIT_SETTLE_MS = 300;
export const AUTOFILL_WAIT_MS = 2500;
export const MISSING_CAPTCHA_WAIT_MS = 700;
export const MISSING_CAPTCHA_RELOAD_DELAY_MS = 800;
const AUTOFILL_POLL_INTERVAL_MS = 200;

const RECOVERY_STYLE_ID = 'vh-captcha-recovery-style';
const RECOVERY_ATTR = 'data-vh-captcha-recovery';
const RECOVERY_CARD_ATTR = 'data-vh-captcha-recovery-card';
const HIDDEN_RECAPTCHA_ATTR = 'data-vh-hidden-recaptcha';

const RECOVERY_CARD_CSS = `
[${HIDDEN_RECAPTCHA_ATTR}="true"],
.g-recaptcha[${HIDDEN_RECAPTCHA_ATTR}="true"],
.grecaptcha-badge[${HIDDEN_RECAPTCHA_ATTR}="true"],
iframe[src*="recaptcha" i][${HIDDEN_RECAPTCHA_ATTR}="true"],
iframe[title*="recaptcha" i][${HIDDEN_RECAPTCHA_ATTR}="true"] {
  display: none !important;
  visibility: hidden !important;
}

.vh-captcha-recovery-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 100%;
  margin: 12px 0 16px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  background: #f8fafc;
  color: #0f172a;
  box-sizing: border-box;
  font-family: inherit;
  text-align: left;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
}

.vh-captcha-recovery-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.35;
  color: inherit;
}

.vh-captcha-recovery-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: #475569;
}

.vh-captcha-recovery-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-top: 2px;
}

.vh-captcha-recovery-btn {
  appearance: none;
  border: 1px solid #0284c7;
  background: #0284c7;
  color: #ffffff;
  border-radius: 8px;
  padding: 7px 14px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition: background-color 150ms ease, transform 120ms ease;
}

.vh-captcha-recovery-btn:hover {
  background: #0369a1;
}

.vh-captcha-recovery-link {
  display: inline-flex;
  align-items: center;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: #0369a1;
  text-decoration: none;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: #ffffff;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.vh-captcha-recovery-link:hover {
  background: #f1f5f9;
  border-color: rgba(148, 163, 184, 0.55);
}

html[data-vtop-dark="true"] .vh-captcha-recovery-card {
  background: #0f172a;
  border-color: rgba(148, 163, 184, 0.22);
  color: #f1f5f9;
  box-shadow: 0 8px 24px rgba(2, 6, 23, 0.45);
}

html[data-vtop-dark="true"] .vh-captcha-recovery-desc {
  color: #94a3b8;
}

html[data-vtop-dark="true"] .vh-captcha-recovery-btn {
  background: #0ea5e9;
  border-color: rgba(56, 189, 248, 0.45);
  color: #082f49;
}

html[data-vtop-dark="true"] .vh-captcha-recovery-btn:hover {
  background: #38bdf8;
}

html[data-vtop-dark="true"] .vh-captcha-recovery-link {
  background: #1e293b;
  border-color: rgba(148, 163, 184, 0.24);
  color: #7dd3fc;
}

html[data-vtop-dark="true"] .vh-captcha-recovery-link:hover {
  background: #273449;
}
`;

export interface CaptchaSolverMountOptions {
  enabled: boolean;
  autoSubmitLogin?: boolean;
  autoStudentLogin?: boolean;
  recoverMissingCaptcha?: boolean;
  settleDelayMs?: number;
  autofillWaitMs?: number;
  missingCaptchaWaitMs?: number;
  missingCaptchaReloadDelayMs?: number;
  storage?: Storage | null;
  onReload?: () => void;
  onNavigate?: (url: string) => void;
}

export interface CaptchaSolverMountHandle {
  unmount: () => void;
  isConnected: () => boolean;
  updateOptions?: (opts: {
    enabled?: boolean;
    autoSubmitLogin?: boolean;
    autoStudentLogin?: boolean;
    recoverMissingCaptcha?: boolean;
  }) => void;
}

const focusedOtpInputs = new WeakSet<HTMLInputElement>();

function isElementVisible(el: HTMLElement, doc: Document): boolean {
  if (el.hasAttribute('hidden') || el.closest('[hidden]') !== null) {
    return false;
  }
  if (el instanceof HTMLInputElement && el.type.toLowerCase() === 'hidden') {
    return false;
  }
  const style = doc.defaultView?.getComputedStyle?.(el);
  if (style && (style.display === 'none' || style.visibility === 'hidden')) {
    return false;
  }
  return true;
}

function findVisibleOtpInput(doc: Document): HTMLInputElement | null {
  for (const candidate of doc.querySelectorAll(OTP_INPUT_SELECTOR)) {
    if (
      candidate instanceof HTMLInputElement &&
      !candidate.disabled &&
      isElementVisible(candidate, doc)
    ) {
      return candidate;
    }
  }
  return null;
}

function isEffectivelyLoggedIn(doc: Document): boolean {
  if (doc.querySelector(LOGGED_IN_SELECTOR) !== null) {
    return true;
  }
  if (doc.querySelector('#vtopHeader') !== null) {
    const pathname =
      doc.location?.pathname ?? doc.defaultView?.location?.pathname ?? '';
    const hasLoginMarkers =
      LOGIN_PATH_RE.test(pathname) ||
      doc.querySelector(LOGIN_FORM_SELECTOR) !== null ||
      doc.querySelector(PASSWORD_INPUT_SELECTOR) !== null ||
      doc.querySelector(RECAPTCHA_WIDGET_SELECTOR) !== null;
    if (!hasLoginMarkers) {
      return true;
    }
  }
  return false;
}

function isOtpVerificationScreen(doc: Document): boolean {
  if (isEffectivelyLoggedIn(doc)) {
    return false;
  }
  if (findVisibleOtpInput(doc) !== null) {
    return true;
  }
  const pathname =
    doc.location?.pathname ?? doc.defaultView?.location?.pathname ?? '';
  if (OTP_PATH_RE.test(pathname)) {
    return true;
  }
  if (
    doc.querySelector('#captchaBlock') === null &&
    doc.querySelector(RECAPTCHA_WIDGET_SELECTOR) === null &&
    doc.querySelector(PASSWORD_INPUT_SELECTOR) === null
  ) {
    const bodyText = doc.body?.textContent ?? '';
    if (OTP_PROMPT_TEXT_RE.test(bodyText)) {
      return true;
    }
  }
  return false;
}

/**
 * Pause cleanly on OTP / additional verification screens: focus the visible empty OTP
 * field once per element without modifying its value or submitting any form.
 */
export function handleOtpVerificationScreen(doc: Document = document): boolean {
  if (!isOtpVerificationScreen(doc)) {
    return false;
  }
  const otpInput = findVisibleOtpInput(doc);
  if (
    otpInput &&
    otpInput.value.trim() === '' &&
    !otpInput.readOnly &&
    !focusedOtpInputs.has(otpInput)
  ) {
    focusedOtpInputs.add(otpInput);
    if (doc.activeElement !== otpInput) {
      otpInput.focus();
    }
  }
  return true;
}

function resolveSessionStorage(
  doc: Document,
  explicit?: Storage | null,
): Storage | null {
  if (explicit !== undefined) {
    return explicit;
  }
  try {
    return (
      doc.defaultView?.sessionStorage ??
      (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
    );
  } catch {
    return null;
  }
}

function readAttemptCount(store: Storage | null, key: string): number {
  if (!store) {
    return 0;
  }
  try {
    const parsed = Number.parseInt(store.getItem(key) ?? '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeAttemptCount(
  store: Storage | null,
  key: string,
  count: number,
): void {
  if (!store) {
    return;
  }
  try {
    store.setItem(key, String(Math.max(0, count)));
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

function clearAutoStudentLoginCooldown(store: Storage | null): void {
  if (!store) {
    return;
  }
  try {
    store.removeItem(AUTO_LOGIN_STORAGE_KEY);
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}

/** Reset the session auto-submit attempt counter once authenticated. */
export function resetAutoLoginAttempts(
  doc: Document = document,
  storage?: Storage | null,
): void {
  writeAttemptCount(resolveSessionStorage(doc, storage), AUTO_LOGIN_ATTEMPTS_KEY, 0);
}

/** Reset the bounded missing-CAPTCHA auto-reload counter once healthy or signed in. */
export function resetMissingCaptchaReloads(
  doc: Document = document,
  storage?: Storage | null,
): void {
  writeAttemptCount(
    resolveSessionStorage(doc, storage),
    MISSING_CAPTCHA_RELOADS_KEY,
    0,
  );
}

function hasCredentialErrorBanner(doc: Document): boolean {
  for (const el of doc.querySelectorAll(LOGIN_ERROR_SELECTOR)) {
    if (
      el instanceof HTMLElement &&
      !el.className.includes('vh-') &&
      isElementVisible(el, doc) &&
      LOGIN_ERROR_TEXT_RE.test(el.textContent ?? '')
    ) {
      return true;
    }
  }
  return false;
}

function findSubmitControl(form: HTMLFormElement): HTMLElement | null {
  for (const candidate of form.querySelectorAll(SUBMIT_CONTROL_SELECTOR)) {
    if (
      candidate instanceof HTMLElement &&
      candidate.closest('#captchaBlock') === null &&
      !candidate.hasAttribute(RECOVERY_ATTR) &&
      !(
        (candidate instanceof HTMLButtonElement ||
          candidate instanceof HTMLInputElement) &&
        candidate.disabled
      )
    ) {
      return candidate;
    }
  }
  return null;
}

function isLoginScreenContext(doc: Document): boolean {
  if (isEffectivelyLoggedIn(doc)) {
    return false;
  }
  if (isOtpVerificationScreen(doc)) {
    return false;
  }
  const pathname =
    doc.location?.pathname ?? doc.defaultView?.location?.pathname ?? '';
  const loginForm = doc.querySelector(LOGIN_FORM_SELECTOR);
  if (loginForm !== null) {
    return true;
  }
  const input = doc.querySelector('#captchaStr');
  if (input instanceof HTMLInputElement && LOGIN_PATH_RE.test(pathname)) {
    return true;
  }
  return (
    STRICT_LOGIN_PATH_RE.test(pathname) &&
    doc.querySelector(
      `form, input[type="password"], #captchaBlock, ${RECAPTCHA_WIDGET_SELECTOR}`,
    ) !== null
  );
}

function findLoginCaptchaImage(doc: Document): HTMLImageElement | null {
  for (const selector of [
    PRIMARY_CAPTCHA_IMG_SELECTOR,
    FALLBACK_CAPTCHA_IMG_SELECTOR,
  ]) {
    for (const candidate of doc.querySelectorAll(selector)) {
      if (
        candidate instanceof HTMLImageElement &&
        candidate.closest('.g-recaptcha') === null
      ) {
        return candidate;
      }
    }
  }
  return null;
}

function ensureRecoveryStylesheet(doc: Document): void {
  if (doc.getElementById(RECOVERY_STYLE_ID)) {
    return;
  }
  const style = doc.createElement('style');
  style.id = RECOVERY_STYLE_ID;
  style.setAttribute(RECOVERY_ATTR, 'true');
  style.textContent = RECOVERY_CARD_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

function hideElementForRecaptcha(el: Element): void {
  if (el.getAttribute(HIDDEN_RECAPTCHA_ATTR) !== 'true') {
    el.setAttribute(HIDDEN_RECAPTCHA_ATTR, 'true');
  }
  if (el instanceof HTMLElement) {
    if (el.style.getPropertyValue('display') !== 'none') {
      el.style.setProperty('display', 'none', 'important');
    }
    if (el.style.getPropertyValue('visibility') !== 'hidden') {
      el.style.setProperty('visibility', 'hidden', 'important');
    }
  }
}

function isRecaptchaOnlyWrapper(el: Element): boolean {
  if (
    el.matches(
      `form, .card, .card-body, .card-header, .card-footer, main, body, html, section, nav, [${RECOVERY_CARD_ATTR}="true"]`,
    )
  ) {
    return false;
  }
  if (
    el.querySelector(
      `input:not([type="hidden"]), button, select, textarea:not(#g-recaptcha-response):not([name="g-recaptcha-response"]), a[href], img[src^="data:image"], [${RECOVERY_CARD_ATTR}="true"]`,
    ) !== null
  ) {
    return false;
  }
  for (const child of el.childNodes) {
    if (child.nodeType === 3) {
      if ((child.textContent ?? '').trim() !== '') {
        return false;
      }
      continue;
    }
    if (!(child instanceof Element)) {
      continue;
    }
    const isAllowedChild =
      child.matches(
        `${RECAPTCHA_WIDGET_SELECTOR}, #captchaBlock, input[type="hidden"], script, style, br, [${HIDDEN_RECAPTCHA_ATTR}="true"]`,
      ) ||
      child.querySelector(RECAPTCHA_WIDGET_SELECTOR) !== null;
    if (!isAllowedChild) {
      return false;
    }
  }
  return true;
}

function hideBrokenRecaptcha(doc: Document): void {
  for (const widget of doc.querySelectorAll(RECAPTCHA_WIDGET_SELECTOR)) {
    hideElementForRecaptcha(widget);
    let parent = widget.parentElement;
    while (parent && isRecaptchaOnlyWrapper(parent)) {
      hideElementForRecaptcha(parent);
      parent = parent.parentElement;
    }
  }

  // Collapse floating body-level reCAPTCHA overlay containers outside forms/cards/navbars.
  if (doc.body) {
    for (const child of doc.body.children) {
      if (
        child.tagName === 'DIV' &&
        !child.matches(
          `.card, main, nav, [${RECOVERY_ATTR}], [${RECOVERY_CARD_ATTR}]`,
        ) &&
        child.querySelector(
          `form, input:not([type="hidden"]), button, [${RECOVERY_CARD_ATTR}]`,
        ) === null &&
        (child.matches(RECAPTCHA_WIDGET_SELECTOR) ||
          child.querySelector(
            'iframe[src*="recaptcha" i], iframe[title*="recaptcha" i], .g-recaptcha, .grecaptcha-badge',
          ) !== null)
      ) {
        hideElementForRecaptcha(child);
      }
    }
  }

  // Collapse empty #captchaBlock + empty spacer wrapper inside <form> when native image failed.
  const block = doc.querySelector('#captchaBlock');
  if (block && findLoginCaptchaImage(doc) === null && isRecaptchaOnlyWrapper(block)) {
    hideElementForRecaptcha(block);
    let parent = block.parentElement;
    while (parent && isRecaptchaOnlyWrapper(parent)) {
      hideElementForRecaptcha(parent);
      parent = parent.parentElement;
    }
  }
}

function restoreHiddenRecaptcha(doc: Document): void {
  for (const el of doc.querySelectorAll(`[${HIDDEN_RECAPTCHA_ATTR}="true"]`)) {
    el.removeAttribute(HIDDEN_RECAPTCHA_ATTR);
    if (el instanceof HTMLElement) {
      el.style.removeProperty('display');
      el.style.removeProperty('visibility');
    }
  }
}

function findGoToHomePageLink(doc: Document): HTMLAnchorElement | null {
  for (const link of doc.querySelectorAll('a[href]')) {
    if (
      link instanceof HTMLAnchorElement &&
      !link.hasAttribute(RECOVERY_ATTR) &&
      /go\s+to\s+home\s+page/i.test(link.textContent ?? '')
    ) {
      return link;
    }
  }
  return null;
}

function findRecoveryInsertionPoint(doc: Document): {
  parent: ParentNode;
  before: Node | null;
} | null {
  const form = doc.querySelector(LOGIN_FORM_SELECTOR) ?? doc.querySelector('form');
  if (form instanceof HTMLFormElement) {
    const submitControl = findSubmitControl(form);
    if (submitControl) {
      let row: HTMLElement = submitControl;
      while (
        row.parentElement &&
        row.parentElement !== form &&
        !row.parentElement.matches('.card, .card-body')
      ) {
        row = row.parentElement;
      }
      if (row.parentNode && !row.closest(`[${HIDDEN_RECAPTCHA_ATTR}="true"]`)) {
        return { parent: row.parentNode, before: row };
      }
    }
    const visibleCaptchaBlock = doc.querySelector('#captchaBlock');
    if (
      visibleCaptchaBlock?.parentNode &&
      !visibleCaptchaBlock.closest(`[${HIDDEN_RECAPTCHA_ATTR}="true"]`) &&
      form.contains(visibleCaptchaBlock)
    ) {
      return {
        parent: visibleCaptchaBlock.parentNode,
        before: visibleCaptchaBlock.nextSibling,
      };
    }
    return { parent: form, before: null };
  }
  const cardBody = doc.querySelector('.card-body, main');
  return cardBody ? { parent: cardBody, before: null } : null;
}

function removeRecoveryCards(doc: Document): void {
  for (const card of doc.querySelectorAll(`[${RECOVERY_CARD_ATTR}="true"]`)) {
    card.remove();
  }
}

function renderRecoveryCard(
  doc: Document,
  descText: string,
  onManualRefresh: () => void,
  onRestartLogin: () => void,
): void {
  ensureRecoveryStylesheet(doc);
  const existing = doc.querySelector(`[${RECOVERY_CARD_ATTR}="true"]`);
  if (existing instanceof HTMLElement) {
    const descEl = existing.querySelector('.vh-captcha-recovery-desc');
    if (descEl && descEl.textContent !== descText) {
      descEl.textContent = descText;
    }
    return;
  }

  const slot = findRecoveryInsertionPoint(doc);
  if (!slot) {
    return;
  }

  const card = doc.createElement('div');
  card.className = 'vh-captcha-recovery-card';
  card.setAttribute(RECOVERY_ATTR, 'true');
  card.setAttribute(RECOVERY_CARD_ATTR, 'true');
  card.setAttribute('role', 'status');

  const title = doc.createElement('p');
  title.className = 'vh-captcha-recovery-title';
  title.textContent = "VTOP didn't load the image CAPTCHA";

  const desc = doc.createElement('p');
  desc.className = 'vh-captcha-recovery-desc';
  desc.textContent = descText;

  const actions = doc.createElement('div');
  actions.className = 'vh-captcha-recovery-actions';

  const refreshBtn = doc.createElement('button');
  refreshBtn.type = 'button';
  refreshBtn.className = 'vh-captcha-recovery-btn';
  refreshBtn.setAttribute(RECOVERY_ATTR, 'true');
  refreshBtn.textContent = 'Refresh CAPTCHA';
  refreshBtn.addEventListener('click', onManualRefresh);

  const restartLink = doc.createElement('a');
  restartLink.className = 'vh-captcha-recovery-link';
  restartLink.href = OPEN_PAGE_URL;
  restartLink.setAttribute(RECOVERY_ATTR, 'true');
  restartLink.textContent = 'Restart Login';
  restartLink.addEventListener('click', onRestartLogin);

  actions.append(refreshBtn, restartLink);
  card.append(title, desc, actions);
  slot.parent.insertBefore(card, slot.before);
}

/**
 * Observe and solve VTOP's inline image CAPTCHA on `/vtop/login`, writing `#captchaStr`
 * cleanly with `input` + `change` events. Handles optional safe auto-submit when saved
 * browser credentials are present, and recovers cleanly if VTOP fails to render the
 * image CAPTCHA (or renders broken `.g-recaptcha`) via bounded auto-reload + refresh UI.
 */
export function mountCaptchaSolver(
  ctx: ContentScriptContext,
  doc: Document,
  enabledOrOptions: boolean | CaptchaSolverMountOptions,
): CaptchaSolverMountHandle | null {
  const options: CaptchaSolverMountOptions =
    typeof enabledOrOptions === 'boolean'
      ? {
          enabled: enabledOrOptions,
          recoverMissingCaptcha: enabledOrOptions,
          autoSubmitLogin: false,
        }
      : enabledOrOptions;

  let autoSolveEnabled = Boolean(options.enabled);
  let recoverMissingEnabled = Boolean(
    options.recoverMissingCaptcha ?? options.enabled,
  );
  if (
    (!autoSolveEnabled && !recoverMissingEnabled) ||
    ctx.isInvalid ||
    !isLoginScreenContext(doc)
  ) {
    return null;
  }

  let autoSubmitEnabled = Boolean(options.autoSubmitLogin);
  let autoStudentLoginEnabled = options.autoStudentLogin ?? true;
  const settleDelayMs = options.settleDelayMs ?? AUTO_SUBMIT_SETTLE_MS;
  const autofillWaitMs = options.autofillWaitMs ?? AUTOFILL_WAIT_MS;
  const missingWaitMs = options.missingCaptchaWaitMs ?? MISSING_CAPTCHA_WAIT_MS;
  const missingReloadDelayMs =
    options.missingCaptchaReloadDelayMs ?? MISSING_CAPTCHA_RELOAD_DELAY_MS;
  const store = resolveSessionStorage(doc, options.storage);

  const initialAnchor =
    doc.querySelector(LOGIN_FORM_SELECTOR) ??
    doc.querySelector('#captchaStr, #captchaBlock, .g-recaptcha, form') ??
    doc.body;

  let disposed = false;
  let lastSolvedSrc: string | null = null;
  let userEditedBeforeSolve = false;
  let userInteractedAfterReady = false;
  let isProgrammaticInput = false;
  let submittedThisMount = false;
  let autoReloadTriggeredThisMount = false;
  let missingImgErrorConfirmed = false;

  let boundCaptchaInput: HTMLInputElement | null = null;
  let boundUsernameInput: HTMLInputElement | null = null;
  let boundPasswordInput: HTMLInputElement | null = null;
  let boundLoginForm: HTMLFormElement | null = null;
  const boundListenerCleanups: Array<() => void> = [];

  let pendingImg: HTMLImageElement | null = null;
  let pendingLoadHandler: (() => void) | null = null;
  let pendingErrorHandler: (() => void) | null = null;

  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let autofillPollTimer: ReturnType<typeof setInterval> | null = null;
  let autofillTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  let autofillStarted = false;
  let missingWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let missingReloadTimer: ReturnType<typeof setTimeout> | null = null;

  const triggerReload = () => {
    if (options.onReload) {
      options.onReload();
      return;
    }
    try {
      (doc.defaultView?.location ?? window.location).reload();
    } catch {
      // Ignore reload restrictions in test/locked contexts.
    }
  };

  const triggerNavigate = (url: string) => {
    if (options.onNavigate) {
      options.onNavigate(url);
      return;
    }
    const homeLink = findGoToHomePageLink(doc);
    if (
      homeLink &&
      /^\/vtop\/(?:open\/page\/?|open\/?)?$/i.test(
        homeLink.getAttribute('href') ?? '',
      )
    ) {
      homeLink.click();
      return;
    }
    try {
      (doc.defaultView?.location ?? window.location).assign(url);
    } catch {
      try {
        if (doc.defaultView?.location) {
          doc.defaultView.location.href = url;
        }
      } catch {
        // Ignore navigation restrictions in locked contexts.
      }
    }
  };

  const performRecoveryRefresh = () => {
    if (autoStudentLoginEnabled) {
      clearAutoStudentLoginCooldown(store);
      triggerNavigate(OPEN_PAGE_URL);
    } else {
      triggerReload();
    }
  };

  const clearPendingImageListeners = () => {
    if (pendingImg && pendingLoadHandler) {
      pendingImg.removeEventListener('load', pendingLoadHandler);
    }
    if (pendingImg && pendingErrorHandler) {
      pendingImg.removeEventListener('error', pendingErrorHandler);
    }
    pendingImg = null;
    pendingLoadHandler = null;
    pendingErrorHandler = null;
  };

  const clearSubmitTimers = () => {
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (autofillPollTimer !== null) {
      clearInterval(autofillPollTimer);
      autofillPollTimer = null;
    }
    if (autofillTimeoutTimer !== null) {
      clearTimeout(autofillTimeoutTimer);
      autofillTimeoutTimer = null;
    }
  };

  const clearMissingTimers = () => {
    if (missingWaitTimer !== null) {
      clearTimeout(missingWaitTimer);
      missingWaitTimer = null;
    }
    if (missingReloadTimer !== null) {
      clearTimeout(missingReloadTimer);
      missingReloadTimer = null;
    }
  };

  const addManagedListener = (
    target: EventTarget,
    event: string,
    handler: EventListener,
  ) => {
    target.addEventListener(event, handler);
    boundListenerCleanups.push(() => {
      target.removeEventListener(event, handler);
    });
  };

  const clearBoundInputListeners = () => {
    while (boundListenerCleanups.length > 0) {
      boundListenerCleanups.pop()?.();
    }
    boundCaptchaInput = null;
    boundUsernameInput = null;
    boundPasswordInput = null;
    boundLoginForm = null;
  };

  const isAutofillPreview = (input: HTMLInputElement | null): boolean => {
    if (!input || input.value.trim() !== '') {
      return false;
    }
    try {
      return input.matches(':autofill') || input.matches(':-webkit-autofill');
    } catch {
      return false;
    }
  };

  const areCredentialsPopulated = (): boolean => {
    const userOk =
      boundUsernameInput !== null && boundUsernameInput.value.trim() !== '';
    const passOk =
      boundPasswordInput !== null && boundPasswordInput.value.trim() !== '';
    return userOk && passOk;
  };

  let gestureUnlockTimers: number[] = [];
  const onAutofillUnlockGesture = () => {
    if (disposed || submittedThisMount) return;
    if (
      !doc.querySelector('[data-vh-autofill-hint="true"]') &&
      !isAutofillPreview(boundUsernameInput) &&
      !isAutofillPreview(boundPasswordInput)
    ) {
      return;
    }
    for (const id of gestureUnlockTimers) window.clearTimeout(id);
    gestureUnlockTimers = [0, 60, 180].map((delay) =>
      window.setTimeout(() => {
        if (!disposed) evaluateAutoSubmit();
      }, delay),
    );
  };
  doc.addEventListener('click', onAutofillUnlockGesture, true);
  doc.addEventListener('pointerup', onAutofillUnlockGesture, true);
  doc.addEventListener('keydown', onAutofillUnlockGesture, true);

  const syncAutofillGestureHint = () => {
    const existing = doc.querySelector('[data-vh-autofill-hint="true"]');
    const needsGesture =
      !disposed &&
      autoSolveEnabled &&
      autoSubmitEnabled &&
      !submittedThisMount &&
      !userInteractedAfterReady &&
      lastSolvedSrc !== null &&
      !areCredentialsPopulated() &&
      (isAutofillPreview(boundUsernameInput) || isAutofillPreview(boundPasswordInput));

    if (!needsGesture) {
      existing?.remove();
      return;
    }
    if (existing) {
      return;
    }
    const form = boundLoginForm ?? doc.querySelector(LOGIN_FORM_SELECTOR);
    const submitEl = form instanceof HTMLFormElement ? findSubmitControl(form) : null;
    const anchor = submitEl?.parentElement ?? form;
    if (!anchor) {
      return;
    }
    const hint = doc.createElement('div');
    hint.setAttribute('data-vh-autofill-hint', 'true');
    hint.textContent = 'CAPTCHA solved — click anywhere on the page to unlock Chrome autofill & sign in';
    hint.setAttribute(
      'style',
      'margin: 8px 0; padding: 8px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;' +
        'text-align: center; color: #38bdf8; background: rgba(56, 189, 248, 0.12);' +
        'border: 1px solid rgba(56, 189, 248, 0.3);',
    );
    if (submitEl && submitEl.parentElement === anchor) {
      anchor.insertBefore(hint, submitEl);
    } else {
      anchor.appendChild(hint);
    }
  };

  const hasValidNativeCaptcha = (): boolean => {
    const captchaEl = doc.querySelector('#captchaStr');
    if (
      !(captchaEl instanceof HTMLInputElement) ||
      !isElementVisible(captchaEl, doc)
    ) {
      return false;
    }
    const img = findLoginCaptchaImage(doc);
    return img !== null && img.complete && img.naturalWidth > 0;
  };

  const canAutoSubmitNow = (): boolean => {
    if (
      disposed ||
      ctx.isInvalid ||
      !autoSolveEnabled ||
      !autoSubmitEnabled ||
      submittedThisMount ||
      userInteractedAfterReady ||
      lastSolvedSrc === null ||
      boundCaptchaInput === null ||
      !boundCaptchaInput.isConnected ||
      boundCaptchaInput.value.trim().length < 6
    ) {
      return false;
    }
    if (doc.querySelector(RECAPTCHA_WIDGET_SELECTOR) !== null) {
      return false;
    }
    if (hasCredentialErrorBanner(doc)) {
      return false;
    }
    if (
      readAttemptCount(store, AUTO_LOGIN_ATTEMPTS_KEY) >=
      MAX_AUTO_SUBMIT_ATTEMPTS
    ) {
      return false;
    }
    return true;
  };

  const performAutoSubmit = () => {
    settleTimer = null;
    if (!canAutoSubmitNow() || !areCredentialsPopulated()) {
      return;
    }
    submittedThisMount = true;
    clearSubmitTimers();
    writeAttemptCount(
      store,
      AUTO_LOGIN_ATTEMPTS_KEY,
      readAttemptCount(store, AUTO_LOGIN_ATTEMPTS_KEY) + 1,
    );

    if (boundLoginForm instanceof HTMLFormElement) {
      const submitControl = findSubmitControl(boundLoginForm);
      if (submitControl) {
        submitControl.click();
        return;
      }
      if (typeof boundLoginForm.requestSubmit === 'function') {
        boundLoginForm.requestSubmit();
      } else {
        boundLoginForm.submit();
      }
    }
  };

  const evaluateAutoSubmit = () => {
    if (!canAutoSubmitNow()) {
      clearSubmitTimers();
      return;
    }

    syncAutofillGestureHint();
    if (areCredentialsPopulated()) {
      if (autofillPollTimer !== null) {
        clearInterval(autofillPollTimer);
        autofillPollTimer = null;
      }
      if (autofillTimeoutTimer !== null) {
        clearTimeout(autofillTimeoutTimer);
        autofillTimeoutTimer = null;
      }
      if (settleTimer === null) {
        settleTimer = setTimeout(performAutoSubmit, settleDelayMs);
      }
      return;
    }

    if (autofillStarted) {
      return;
    }
    autofillStarted = true;
    autofillPollTimer = setInterval(() => {
      if (!canAutoSubmitNow()) {
        clearSubmitTimers();
        return;
      }
      if (areCredentialsPopulated()) {
        evaluateAutoSubmit();
      }
    }, AUTOFILL_POLL_INTERVAL_MS);

    autofillTimeoutTimer = setTimeout(() => {
      if (autofillPollTimer !== null) {
        clearInterval(autofillPollTimer);
        autofillPollTimer = null;
      }
      autofillTimeoutTimer = null;
    }, autofillWaitMs);
  };

  const onManualCredentialInteraction = () => {
    if (isAutofillPreview(boundUsernameInput) || isAutofillPreview(boundPasswordInput)) { return; }
      userInteractedAfterReady = true;
    clearSubmitTimers();
  };

  const onAutofillInputOrChange = () => {
    if (!userInteractedAfterReady) {
      evaluateAutoSubmit();
    }
  };

  const onUserCaptchaInput = () => {
    if (!isProgrammaticInput) {
      if (lastSolvedSrc === null) {
        userEditedBeforeSolve = true;
      } else {
        if (isAutofillPreview(boundUsernameInput) || isAutofillPreview(boundPasswordInput)) { return; }
      userInteractedAfterReady = true;
        clearSubmitTimers();
      }
    }
  };

  const onUserCaptchaPointerOrKey = () => {
    if (lastSolvedSrc !== null) {
      if (isAutofillPreview(boundUsernameInput) || isAutofillPreview(boundPasswordInput)) { return; }
      userInteractedAfterReady = true;
      clearSubmitTimers();
    }
  };

  const syncBoundInputs = () => {
    const nextCaptcha = doc.querySelector('#captchaStr');
    const captchaInput =
      nextCaptcha instanceof HTMLInputElement ? nextCaptcha : null;
    const form =
      captchaInput?.closest('form') ??
      doc.querySelector(LOGIN_FORM_SELECTOR) ??
      doc.querySelector('form');
    const loginForm = form instanceof HTMLFormElement ? form : null;
    const credRoot: ParentNode = loginForm ?? doc;
    const nextUser = credRoot.querySelector(USERNAME_INPUT_SELECTOR);
    const nextPass = credRoot.querySelector(PASSWORD_INPUT_SELECTOR);
    const usernameInput = nextUser instanceof HTMLInputElement ? nextUser : null;
    const passwordInput = nextPass instanceof HTMLInputElement ? nextPass : null;

    if (
      captchaInput === boundCaptchaInput &&
      usernameInput === boundUsernameInput &&
      passwordInput === boundPasswordInput &&
      loginForm === boundLoginForm
    ) {
      return;
    }

    clearBoundInputListeners();
    boundCaptchaInput = captchaInput;
    boundUsernameInput = usernameInput;
    boundPasswordInput = passwordInput;
    boundLoginForm = loginForm;

    if (captchaInput) {
      addManagedListener(captchaInput, 'input', onUserCaptchaInput);
      addManagedListener(captchaInput, 'keydown', onUserCaptchaPointerOrKey);
      addManagedListener(captchaInput, 'mousedown', onUserCaptchaPointerOrKey);
    }
    for (const credInput of [usernameInput, passwordInput]) {
      if (!credInput) {
        continue;
      }
      addManagedListener(credInput, 'mousedown', onManualCredentialInteraction);
      addManagedListener(credInput, 'pointerdown', onManualCredentialInteraction);
      addManagedListener(credInput, 'keydown', onManualCredentialInteraction);
      addManagedListener(credInput, 'input', onAutofillInputOrChange);
      addManagedListener(credInput, 'change', onAutofillInputOrChange);
    }
  };

  const showMissingCaptchaRecovery = () => {
    if (disposed || ctx.isInvalid || !recoverMissingEnabled) {
      return;
    }
    if (
      isEffectivelyLoggedIn(doc) ||
      isOtpVerificationScreen(doc) ||
      hasValidNativeCaptcha()
    ) {
      return;
    }

    hideBrokenRecaptcha(doc);
    const reloads = readAttemptCount(store, MISSING_CAPTCHA_RELOADS_KEY);
    const canAutoReload =
      reloads < MAX_MISSING_CAPTCHA_RELOADS && !autoReloadTriggeredThisMount;

    const descText = canAutoReload
      ? `CAPTCHA didn't load — refreshing VTOP session (${reloads + 1}/${MAX_MISSING_CAPTCHA_RELOADS})...`
      : 'VTOP returned a broken widget instead of the image CAPTCHA. Refresh the page or restart login to open a fresh session.';

    renderRecoveryCard(
      doc,
      descText,
      () => {
        clearMissingTimers();
        performRecoveryRefresh();
      },
      () => {
        clearMissingTimers();
        clearAutoStudentLoginCooldown(store);
        resetMissingCaptchaReloads(doc, store);
      },
    );

    if (canAutoReload && missingReloadTimer === null) {
      missingReloadTimer = setTimeout(() => {
        missingReloadTimer = null;
        if (disposed || ctx.isInvalid || hasValidNativeCaptcha()) {
          return;
        }
        autoReloadTriggeredThisMount = true;
        writeAttemptCount(
          store,
          MISSING_CAPTCHA_RELOADS_KEY,
          readAttemptCount(store, MISSING_CAPTCHA_RELOADS_KEY) + 1,
        );
        performRecoveryRefresh();
      }, missingReloadDelayMs);
    }
  };

  const scheduleMissingCaptchaCheck = () => {
    if (!recoverMissingEnabled || missingWaitTimer !== null) {
      return;
    }
    missingWaitTimer = setTimeout(() => {
      missingWaitTimer = null;
      if (!disposed && !ctx.isInvalid && !hasValidNativeCaptcha()) {
        showMissingCaptchaRecovery();
      }
    }, missingWaitMs);
  };

  const reconcile = () => {
    if (disposed || ctx.isInvalid) {
      return;
    }
    if (
      isEffectivelyLoggedIn(doc) ||
      isOtpVerificationScreen(doc)
    ) {
      clearMissingTimers();
      for (const id of gestureUnlockTimers) window.clearTimeout(id);
    gestureUnlockTimers = [];
    doc.removeEventListener('click', onAutofillUnlockGesture, true);
    doc.removeEventListener('pointerup', onAutofillUnlockGesture, true);
    doc.removeEventListener('keydown', onAutofillUnlockGesture, true);
    doc.querySelector('[data-vh-autofill-hint="true"]')?.remove();
    removeRecoveryCards(doc);
      restoreHiddenRecaptcha(doc);
      return;
    }

    syncBoundInputs();

    const recaptchaPresent = doc.querySelector(RECAPTCHA_WIDGET_SELECTOR) !== null;
    const captchaInput = boundCaptchaInput;
    const rawBlockImg = doc.querySelector('#captchaBlock img');
    const img =
      findLoginCaptchaImage(doc) ??
      (rawBlockImg instanceof HTMLImageElement &&
      rawBlockImg.closest('.g-recaptcha') === null
        ? rawBlockImg
        : null);

    // Watch loading/error transitions on #captchaBlock img when still pending and no reCAPTCHA blocked it
    if (!recaptchaPresent && img && (!img.complete || img.naturalWidth <= 0)) {
      if (!img.complete) {
        missingImgErrorConfirmed = false;
        if (pendingImg !== img) {
          clearPendingImageListeners();
          pendingImg = img;
          pendingLoadHandler = () => {
            clearPendingImageListeners();
            reconcile();
          };
          pendingErrorHandler = () => {
            clearPendingImageListeners();
            missingImgErrorConfirmed = true;
            showMissingCaptchaRecovery();
          };
          img.addEventListener('load', pendingLoadHandler, { once: true });
          img.addEventListener('error', pendingErrorHandler, { once: true });
        }
        scheduleMissingCaptchaCheck();
        return;
      }
    }

    if (!hasValidNativeCaptcha()) {
      if (recaptchaPresent || missingImgErrorConfirmed) {
        if (missingWaitTimer !== null) {
          clearTimeout(missingWaitTimer);
          missingWaitTimer = null;
        }
        showMissingCaptchaRecovery();
      } else {
        scheduleMissingCaptchaCheck();
      }
      return;
    }

    if (!captchaInput) {
      return;
    }

    // Valid native CAPTCHA loaded: clear any recovery state & reset bounded reload counter
    clearPendingImageListeners();
    clearMissingTimers();
    missingImgErrorConfirmed = false;
    removeRecoveryCards(doc);
    restoreHiddenRecaptcha(doc);
    resetMissingCaptchaReloads(doc, store);

    if (!autoSolveEnabled || !img) {
      return;
    }

    const src = img.currentSrc || img.src || '';
    if (!src.startsWith('data:image') || src === lastSolvedSrc) {
      return;
    }

    if (
      lastSolvedSrc === null &&
      (userEditedBeforeSolve || captchaInput.value.trim() !== '')
    ) {
      return;
    }

    let solution = '';
    try {
      solution = solveImageElement(img);
    } catch {
      return;
    }

    if (!solution) {
      return;
    }

    lastSolvedSrc = src;
    userEditedBeforeSolve = false;
    isProgrammaticInput = true;
    try {
      captchaInput.value = solution;
      captchaInput.dispatchEvent(new Event('input', { bubbles: true }));
      captchaInput.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      isProgrammaticInput = false;
    }

    evaluateAutoSubmit();
  };

  const observeTargets = Array.from(
    new Set(
      [
        doc.querySelector('#captchaBlock'),
        doc.querySelector(LOGIN_FORM_SELECTOR),
        doc.querySelector('form'),
        doc.body,
      ].filter((el): el is Element => el !== null),
    ),
  );
  // Observe the top-most login container / doc.body so dynamic AJAX swaps into the form are caught cleanly.
  const rootObserveTargets =
    doc.body !== null ? [doc.body] : observeTargets;

  const MutationObs =
    doc.defaultView?.MutationObserver ??
    (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
  const observer =
    MutationObs && rootObserveTargets.length > 0
      ? new MutationObs((mutations) => {
          const hasNonRecoveryChange = mutations.some((m) => {
            if (
              m.type === 'attributes' &&
              m.attributeName?.startsWith('data-vh-')
            ) {
              return false;
            }
            const targetEl =
              m.target instanceof Element ? m.target : m.target.parentElement;
            if (targetEl?.closest(`[${RECOVERY_ATTR}]`) !== null) {
              return false;
            }
            return true;
          });
          if (hasNonRecoveryChange) {
            reconcile();
          }
        })
      : null;

  if (observer) {
    for (const target of rootObserveTargets) {
      observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'class'],
      });
    }
  }

  reconcile();

  const cleanup = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    clearPendingImageListeners();
    clearSubmitTimers();
    clearMissingTimers();
    clearBoundInputListeners();
    removeRecoveryCards(doc);
    restoreHiddenRecaptcha(doc);
    observer?.disconnect();
  };

  ctx.onInvalidated(cleanup);

  return {
    unmount: cleanup,
    isConnected: () =>
      !disposed &&
      !isEffectivelyLoggedIn(doc) &&
      ((boundCaptchaInput?.isConnected ?? false) ||
        (boundLoginForm?.isConnected ?? false) ||
        (initialAnchor?.isConnected ?? false)),
    updateOptions: (next) => {
      if (typeof next.enabled === 'boolean') {
        autoSolveEnabled = next.enabled;
      }
      if (typeof next.recoverMissingCaptcha === 'boolean') {
        recoverMissingEnabled = next.recoverMissingCaptcha;
      }
      if (typeof next.autoSubmitLogin === 'boolean') {
        autoSubmitEnabled = next.autoSubmitLogin;
        evaluateAutoSubmit();
      }
      if (typeof next.autoStudentLogin === 'boolean') {
        autoStudentLoginEnabled = next.autoStudentLogin;
      }
      reconcile();
    },
  };
}
