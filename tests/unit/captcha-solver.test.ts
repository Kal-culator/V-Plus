import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { vitapAdapter } from '../../src/adapters/vitap';
import { tryAutoStudentLogin } from '../../src/features/auto-student-login';
import {
  AUTO_LOGIN_ATTEMPTS_KEY,
  handleOtpVerificationScreen,
  MISSING_CAPTCHA_RELOADS_KEY,
  mountCaptchaSolver,
  resetAutoLoginAttempts,
  resetMissingCaptchaReloads,
} from '../../src/features/captcha-solver';
import {
  CAPTCHA_HEIGHT,
  CAPTCHA_INPUTS,
  CAPTCHA_LABELS,
  CAPTCHA_MODEL_BASE64,
  CAPTCHA_WIDTH,
  decodeBase64Bytes,
  EXPECTED_MODEL_BYTES,
  getEmbeddedCaptchaModel,
} from '../../src/features/captcha-solver/model';
import {
  decodeDataUrlToRgb,
  saturationBlocks,
  thresholdBlock,
} from '../../src/features/captcha-solver/preprocess';
import {
  solveDataUrl,
  solveImageElement,
  solveRgbPixels,
} from '../../src/features/captcha-solver/solver';
import jpg1DataUrl from '../fixtures/captchas/1.jpg?inline';
import jpg2DataUrl from '../fixtures/captchas/2.jpg?inline';
import jpg3DataUrl from '../fixtures/captchas/3.jpg?inline';
import repoAnswers from '../fixtures/captchas/answers.json';

interface NodeFsMinimal {
  existsSync: (path: string) => boolean;
  readFileSync: ((path: string) => Uint8Array) &
    ((path: string, encoding: 'utf8') => string);
}

interface NodePathMinimal {
  dirname: (p: string) => string;
  resolve: (...parts: string[]) => string;
  join: (...parts: string[]) => string;
}

function getNodeModules(): { fs: NodeFsMinimal; path: NodePathMinimal } | null {
  const proc = (
    globalThis as {
      process?: { getBuiltinModule?: (id: string) => unknown };
    }
  ).process;
  if (!proc?.getBuiltinModule) {
    return null;
  }
  const fs = proc.getBuiltinModule('node:fs') as NodeFsMinimal | undefined;
  const path = proc.getBuiltinModule('node:path') as NodePathMinimal | undefined;
  return fs && path ? { fs, path } : null;
}

function encodeBase64Bytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

describe('Offline VTOP Image CAPTCHA Solver (MIT vitap-mate port)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('decodes base64 and matches assets/captcha_model.bin bytes exactly', () => {
    const roundTripSample = Uint8Array.from([1, 2, 3, 254, 255]);
    const b64 = encodeBase64Bytes(roundTripSample);
    expect(decodeBase64Bytes(b64)).toEqual(roundTripSample);
    expect(decodeBase64Bytes(b64.replace(/=+$/, ''))).toEqual(roundTripSample);
    expect(decodeBase64Bytes('ab$d')).toBeNull();
    expect(decodeBase64Bytes('A')).toBeNull();

    const embeddedBytes = decodeBase64Bytes(CAPTCHA_MODEL_BASE64);
    expect(embeddedBytes).not.toBeNull();
    expect(embeddedBytes?.byteLength).toBe(EXPECTED_MODEL_BYTES);

    const node = getNodeModules();
    if (node) {
      const testDir = node.path.dirname(new URL(import.meta.url).pathname);
      const modelBinPath = node.path.resolve(
        testDir,
        '../../src/features/captcha-solver/assets/captcha_model.bin',
      );
      const diskBytes = new Uint8Array(node.fs.readFileSync(modelBinPath));
      expect(embeddedBytes).toEqual(diskBytes);
    }

    const model = getEmbeddedCaptchaModel();
    expect(model.weights.length).toBe(CAPTCHA_INPUTS * CAPTCHA_LABELS.length);
    expect(model.biases.length).toBe(CAPTCHA_LABELS.length);
  });

  it('solves repo MIT CAPTCHA fixtures via solveDataUrl and solveRgbPixels with exact parity', () => {
    const fixtureDataUrls: Record<string, string> = {
      '1.jpg': jpg1DataUrl,
      '2.jpg': jpg2DataUrl,
      '3.jpg': jpg3DataUrl,
    };

    for (const [name, expected] of Object.entries(repoAnswers)) {
      const dataUrl = fixtureDataUrls[name];
      expect(dataUrl).toBeDefined();
      if (!dataUrl) {
        continue;
      }

      expect(solveDataUrl(dataUrl)).toBe(expected);

      const decoded = decodeDataUrlToRgb(dataUrl);
      expect(decoded.width).toBe(CAPTCHA_WIDTH);
      expect(decoded.height).toBe(CAPTCHA_HEIGHT);
      expect(solveRgbPixels(decoded.rgb, decoded.width, decoded.height)).toBe(
        expected,
      );
    }

    expect(() => solveRgbPixels(new Uint8Array(12), 2, 2)).toThrow();
    expect(() => solveDataUrl('not-a-data-url')).toThrow();
  });

  it('solves loaded HTMLImageElement via JPEG fast-path and offscreen canvas RGBA fallback', () => {
    const img = document.createElement('img');
    img.src = jpg1DataUrl;
    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });
    expect(solveImageElement(img)).toBe(repoAnswers['1.jpg']);

    // Non-JPEG image falls back cleanly to <canvas> -> getImageData() -> alpha strip -> solveRgbPixels
    const decoded = decodeDataUrlToRgb(jpg1DataUrl);
    const rgba = new Uint8ClampedArray(CAPTCHA_WIDTH * CAPTCHA_HEIGHT * 4);
    for (let i = 0; i < CAPTCHA_WIDTH * CAPTCHA_HEIGHT; i += 1) {
      rgba[i * 4] = decoded.rgb[i * 3] ?? 0;
      rgba[i * 4 + 1] = decoded.rgb[i * 3 + 1] ?? 0;
      rgba[i * 4 + 2] = decoded.rgb[i * 3 + 2] ?? 0;
      rgba[i * 4 + 3] = 255;
    }

    const drawImage = vi.fn();
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({
        drawImage,
        getImageData: () => ({
          data: rgba,
          width: CAPTCHA_WIDTH,
          height: CAPTCHA_HEIGHT,
          colorSpace: 'srgb',
        }),
      } as unknown as CanvasRenderingContext2D);

    const pngImg = document.createElement('img');
    pngImg.src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
    Object.defineProperty(pngImg, 'complete', { value: true, configurable: true });
    Object.defineProperty(pngImg, 'naturalWidth', { value: 200, configurable: true });
    Object.defineProperty(pngImg, 'naturalHeight', { value: 40, configurable: true });

    expect(solveImageElement(pngImg)).toBe(repoAnswers['1.jpg']);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(getContextSpy).toHaveBeenCalledWith('2d', {
      willReadFrequently: true,
    });
  });

  it('fills #captchaStr and dispatches input/change on /vtop/login without submitting, handles refresh, and guards duplicates & manual edits', async () => {
    window.history.replaceState(null, '', '/vtop/login');
    document.body.innerHTML = `
      <form id="vtopLoginForm" action="/vtop/login" method="post">
        <div id="captchaBlock">
          <img
            id="captchaImg"
            class="form-control img-fluid bg-light border-0"
            src="${jpg1DataUrl}"
            alt="vtopCaptcha"
          />
          <button type="button" id="refreshBtn">Refresh</button>
        </div>
        <input id="captchaStr" name="captchaStr" type="text" value="" />
        <button type="submit" id="submitBtn">Sign In</button>
      </form>
    `;

    const form = document.querySelector('#vtopLoginForm') as HTMLFormElement;
    const input = document.querySelector('#captchaStr') as HTMLInputElement;
    const img = document.querySelector('#captchaImg') as HTMLImageElement;
    const block = document.querySelector('#captchaBlock') as HTMLElement;

    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });

    const submitSpy = vi.fn((e: Event) => e.preventDefault());
    const inputSpy = vi.fn();
    const changeSpy = vi.fn();
    form.addEventListener('submit', submitSpy);
    input.addEventListener('input', inputSpy);
    input.addEventListener('change', changeSpy);

    const ctx = new ContentScriptContext('test-captcha-dom');
    const handle = mountCaptchaSolver(ctx, document, true);

    expect(input.value).toBe(repoAnswers['1.jpg']);
    expect(inputSpy).toHaveBeenCalledTimes(1);
    expect(changeSpy).toHaveBeenCalledTimes(1);
    expect(submitSpy).not.toHaveBeenCalled();

    // Manual edit + unrelated DOM mutation inside #captchaBlock must NOT overwrite user edit
    input.value = 'CUSTOM';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const badge = document.createElement('span');
    badge.textContent = 'tick';
    block.appendChild(badge);
    await Promise.resolve();
    expect(input.value).toBe('CUSTOM');
    expect(changeSpy).toHaveBeenCalledTimes(1);

    // Refresh updates img.src to a new image -> waits for load if incomplete, then solves
    Object.defineProperty(img, 'complete', { value: false, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 0, configurable: true });
    img.src = jpg2DataUrl;
    await Promise.resolve();
    expect(input.value).toBe('CUSTOM');

    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
    img.dispatchEvent(new Event('load'));
    expect(input.value).toBe(repoAnswers['2.jpg']);
    expect(changeSpy).toHaveBeenCalledTimes(2);
    expect(submitSpy).not.toHaveBeenCalled();

    // Swapping in a new <img> element inside #captchaBlock using fallback selector also solves
    const nextImg = document.createElement('img');
    nextImg.src = jpg3DataUrl;
    Object.defineProperty(nextImg, 'complete', { value: true, configurable: true });
    Object.defineProperty(nextImg, 'naturalWidth', {
      value: 200,
      configurable: true,
    });
    Object.defineProperty(nextImg, 'naturalHeight', {
      value: 40,
      configurable: true,
    });
    img.replaceWith(nextImg);
    await vi.waitFor(() => {
      expect(input.value).toBe(repoAnswers['3.jpg']);
    });
    expect(changeSpy).toHaveBeenCalledTimes(3);

    handle?.unmount();
  });

  it('skips Google reCAPTCHA, non-login pages, and disabled autoSolveCaptcha state', () => {
    const ctx = new ContentScriptContext('test-captcha-guards');

    // 1. Google reCAPTCHA on /vtop/login
    window.history.replaceState(null, '', '/vtop/login');
    document.body.innerHTML = `
      <form action="/vtop/login" method="post">
        <div id="captchaBlock">
          <div class="g-recaptcha">
            <img src="${jpg1DataUrl}" />
            <iframe title="reCAPTCHA"></iframe>
          </div>
        </div>
        <input id="captchaStr" type="text" value="" />
      </form>
    `;
    const recaptchaImg = document.querySelector(
      '.g-recaptcha img',
    ) as HTMLImageElement;
    Object.defineProperty(recaptchaImg, 'complete', {
      value: true,
      configurable: true,
    });
    Object.defineProperty(recaptchaImg, 'naturalWidth', {
      value: 200,
      configurable: true,
    });

    const h1 = mountCaptchaSolver(ctx, document, true);
    expect((document.querySelector('#captchaStr') as HTMLInputElement).value).toBe(
      '',
    );
    h1?.unmount();

    // 2. Disabled toggle does nothing even with image CAPTCHA present
    document.body.innerHTML = `
      <form action="/vtop/login" method="post">
        <div id="captchaBlock">
          <img class="form-control img-fluid bg-light border-0" src="${jpg1DataUrl}" />
        </div>
        <input id="captchaStr" type="text" value="" />
      </form>
    `;
    const img = document.querySelector('#captchaBlock img') as HTMLImageElement;
    Object.defineProperty(img, 'complete', { value: true, configurable: true });
    Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });

    const h2 = mountCaptchaSolver(ctx, document, false);
    expect((document.querySelector('#captchaStr') as HTMLInputElement).value).toBe(
      '',
    );
    h2?.unmount();

    // 3. Logged-in shell / non-login page ignores any stray elements
    window.history.replaceState(null, '', '/vtop/content');
    document.body.innerHTML = `
      <nav id="vtopHeader"></nav>
      <div id="captchaBlock">
        <img class="form-control img-fluid bg-light border-0" src="${jpg1DataUrl}" />
      </div>
      <input id="captchaStr" type="text" value="" />
    `;
    const img3 = document.querySelector('#captchaBlock img') as HTMLImageElement;
    Object.defineProperty(img3, 'complete', { value: true, configurable: true });
    Object.defineProperty(img3, 'naturalWidth', { value: 200, configurable: true });

    const h3 = mountCaptchaSolver(ctx, document, true);
    expect((document.querySelector('#captchaStr') as HTMLInputElement).value).toBe(
      '',
    );
    h3?.unmount();
  });

  it('auto-submits /vtop/login after settle delay when saved credentials and solved CAPTCHA are present and resets counter when logged in', () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState(null, '', '/vtop/login');
      document.body.innerHTML = `
        <form id="vtopLoginForm" action="/vtop/login" method="post">
          <input id="username" name="username" type="text" value="25BCE7699" />
          <input id="password" name="password" type="password" value="saved-secret" />
          <div id="captchaBlock">
            <img class="form-control img-fluid bg-light border-0" src="${jpg1DataUrl}" />
          </div>
          <input id="captchaStr" name="captchaStr" type="text" value="" />
          <button type="submit" id="submitBtn">Sign In</button>
        </form>
      `;

      const form = document.querySelector('#vtopLoginForm') as HTMLFormElement;
      const submitBtn = document.querySelector('#submitBtn') as HTMLButtonElement;
      const img = document.querySelector('#captchaBlock img') as HTMLImageElement;
      const captchaInput = document.querySelector('#captchaStr') as HTMLInputElement;
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });

      const clickSpy = vi.fn();
      const submitSpy = vi.fn((e: Event) => e.preventDefault());
      submitBtn.addEventListener('click', clickSpy);
      form.addEventListener('submit', submitSpy);

      const ctx = new ContentScriptContext('test-auto-submit');
      const handle = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });

      expect(captchaInput.value).toBe(repoAnswers['1.jpg']);
      // Settle delay (~300ms) prevents immediate synchronous submit
      expect(submitSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(350);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(AUTO_LOGIN_ATTEMPTS_KEY)).toBe('1');

      handle?.unmount();

      // Chrome password manager :-webkit-autofill preview where .value is still "" must NOT submit blank credentials until unlocked
      window.sessionStorage.clear();
      const password = document.querySelector('#password') as HTMLInputElement;
      password.value = '';
      captchaInput.value = '';
      submitSpy.mockClear();
      const origMatches = password.matches.bind(password);
      vi.spyOn(password, 'matches').mockImplementation((sel: string) =>
        sel === ':-webkit-autofill' || sel === ':autofill' ? true : origMatches(sel),
      );
      const handleMasked = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      vi.advanceTimersByTime(350);
      expect(submitSpy).not.toHaveBeenCalled();
      expect(document.querySelector('[data-vh-autofill-hint="true"]')).not.toBeNull();

      // Once user clicks page and Chrome silently unlocks real password .value (without firing input), auto-submit fires and clears hint
      password.value = 'saved-secret';
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      vi.advanceTimersByTime(350);
      expect(submitSpy).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-vh-autofill-hint="true"]')).toBeNull();
      handleMasked?.unmount();

      handle?.unmount();

      // Authenticated page resets attempt counter to 0 cleanly
      resetAutoLoginAttempts(document);
      expect(window.sessionStorage.getItem(AUTO_LOGIN_ATTEMPTS_KEY)).toBe('0');
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for delayed browser password-manager autofill (up to 2500ms) and aborts if user types or clicks credentials', () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState(null, '', '/vtop/login');
      document.body.innerHTML = `
        <form id="vtopLoginForm" action="/vtop/login" method="post">
          <input id="username" name="username" type="text" value="" />
          <input id="password" name="password" type="password" value="" />
          <div id="captchaBlock">
            <img class="form-control img-fluid bg-light border-0" src="${jpg1DataUrl}" />
          </div>
          <input id="captchaStr" name="captchaStr" type="text" value="" />
          <button type="submit" id="submitBtn">Sign In</button>
        </form>
      `;

      const form = document.querySelector('#vtopLoginForm') as HTMLFormElement;
      const username = document.querySelector('#username') as HTMLInputElement;
      const password = document.querySelector('#password') as HTMLInputElement;
      const img = document.querySelector('#captchaBlock img') as HTMLImageElement;
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });

      const submitSpy = vi.fn((e: Event) => e.preventDefault());
      form.addEventListener('submit', submitSpy);

      const ctx = new ContentScriptContext('test-delayed-autofill');
      const handle = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });

      vi.advanceTimersByTime(400);
      expect(submitSpy).not.toHaveBeenCalled();

      // Simulate browser password manager filling credentials cleanly via input events (no mousedown/keydown)
      username.value = '25BCE7699';
      username.dispatchEvent(new Event('input', { bubbles: true }));
      password.value = 'saved-secret';
      password.dispatchEvent(new Event('input', { bubbles: true }));

      vi.advanceTimersByTime(350);
      expect(submitSpy).toHaveBeenCalledTimes(1);
      handle?.unmount();

      // If user clicks/types inside password manually, never auto-submit
      window.sessionStorage.clear();
      username.value = '25BCE7699';
      password.value = '';
      (document.querySelector('#captchaStr') as HTMLInputElement).value = '';
      submitSpy.mockClear();

      const handle2 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      password.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      password.value = 'typed-secret';
      password.dispatchEvent(new Event('input', { bubbles: true }));
      vi.advanceTimersByTime(3000);
      expect(submitSpy).not.toHaveBeenCalled();
      handle2?.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('aborts auto-submit on error banners, .g-recaptcha, autoSubmitLogin=false, or reaching session attempt cap (2)', () => {
    vi.useFakeTimers();
    try {
      const ctx = new ContentScriptContext('test-auto-submit-guards');

      const setupForm = (extraHtml = '') => {
        window.history.replaceState(null, '', '/vtop/login');
        document.body.innerHTML = `
          ${extraHtml}
          <form id="vtopLoginForm" action="/vtop/login" method="post">
            <input id="username" name="username" type="text" value="25BCE7699" />
            <input id="password" name="password" type="password" value="wrong" />
            <div id="captchaBlock">
              <img class="form-control img-fluid bg-light border-0" src="${jpg1DataUrl}" />
            </div>
            <input id="captchaStr" name="captchaStr" type="text" value="" />
            <button type="submit" id="submitBtn">Sign In</button>
          </form>
        `;
        const img = document.querySelector('#captchaBlock img') as HTMLImageElement;
        Object.defineProperty(img, 'complete', { value: true, configurable: true });
        Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
        Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });
        const form = document.querySelector('#vtopLoginForm') as HTMLFormElement;
        const submitSpy = vi.fn((e: Event) => e.preventDefault());
        form.addEventListener('submit', submitSpy);
        return submitSpy;
      };

      // 1. Invalid password / credential error banner
      const spy1 = setupForm(
        '<div class="alert alert-danger">Invalid Username or Invalid Password</div>',
      );
      const h1 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      expect((document.querySelector('#captchaStr') as HTMLInputElement).value).toBe(
        repoAnswers['1.jpg'],
      );
      vi.advanceTimersByTime(1000);
      expect(spy1).not.toHaveBeenCalled();
      h1?.unmount();

      // 2. autoSubmitLogin=false solves CAPTCHA without submitting
      const spy2 = setupForm();
      const h2 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: false,
      });
      expect((document.querySelector('#captchaStr') as HTMLInputElement).value).toBe(
        repoAnswers['1.jpg'],
      );
      vi.advanceTimersByTime(1000);
      expect(spy2).not.toHaveBeenCalled();
      h2?.unmount();

      // 3. Session attempt cap reached (2)
      window.sessionStorage.setItem(AUTO_LOGIN_ATTEMPTS_KEY, '2');
      const spy3 = setupForm();
      const h3 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      vi.advanceTimersByTime(1000);
      expect(spy3).not.toHaveBeenCalled();
      h3?.unmount();

      // 4. Google reCAPTCHA present alongside form prevents auto-submit
      window.sessionStorage.clear();
      const spy4 = setupForm('<div class="g-recaptcha"></div>');
      const h4 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      vi.advanceTimersByTime(1000);
      expect(spy4).not.toHaveBeenCalled();
      h4?.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('pauses cleanly on OTP verification screens, focuses the OTP field once, and never auto-submits', () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState(null, '', '/vtop/login/otp');
      document.body.innerHTML = `
        <form id="otpForm" action="/vtop/login/verify" method="post">
          <h3>OTP Verification</h3>
          <p>Please enter the verification code sent to your registered email.</p>
          <input id="otp" name="otpCode" type="text" placeholder="Enter OTP" value="" />
          <button type="submit" id="verifyBtn">Verify OTP</button>
        </form>
      `;

      const form = document.querySelector('#otpForm') as HTMLFormElement;
      const otpInput = document.querySelector('#otp') as HTMLInputElement;
      const submitSpy = vi.fn((e: Event) => e.preventDefault());
      form.addEventListener('submit', submitSpy);

      expect(handleOtpVerificationScreen(document)).toBe(true);
      expect(document.activeElement).toBe(otpInput);
      expect(otpInput.value).toBe('');

      const ctx = new ContentScriptContext('test-otp-pause');
      const handle = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoSubmitLogin: true,
      });
      expect(handle).toBeNull();
      vi.advanceTimersByTime(1000);
      expect(submitSpy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('immediately hides broken .g-recaptcha / iframe[src*="recaptcha"] even with hidden #captchaStr, recovers via /vtop/open/page up to 4 times, and falls back to reload when autoStudentLogin is disabled', async () => {
    vi.useFakeTimers();
    try {
      const ctx = new ContentScriptContext('test-missing-captcha-recovery');
      const reloadSpy = vi.fn();
      const navigateSpy = vi.fn();

      // Prelogin /vtop/login DOM where VTOP kept hidden #captchaStr and fell back to broken reCAPTCHA inside a wrapper
      window.history.replaceState(null, '', '/vtop/login');
      document.body.innerHTML = `
        <div class="card">
          <div class="card-body">
            <form id="vtopLoginForm" action="/vtop/login" method="post">
              <input id="username" name="username" type="text" value="25BCE7699" />
              <input id="password" name="password" type="password" value="saved-secret" />
              <input type="hidden" id="captchaStr" name="captchaStr" value="" />
              <div class="recaptcha-wrap">
                <div class="g-recaptcha" data-sitekey="broken-key">
                  <div style="width: 304px; height: 78px;">
                    <iframe src="https://www.google.com/recaptcha/api2/anchor?k=broken"></iframe>
                  </div>
                </div>
              </div>
              <div class="d-grid submit-row">
                <button type="submit" id="submitBtn">Sign In</button>
              </div>
            </form>
          </div>
          <div class="card-footer"><a href="/vtop/">Go to Home Page</a></div>
        </div>
      `;

      // Seed cooldown key to verify recovery clears auto-student-login cooldown before navigating
      window.sessionStorage.setItem(
        'vtop_helper_auto_student_login_ts',
        String(Date.now()),
      );

      const h1 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoStudentLogin: true,
        onReload: reloadSpy,
        onNavigate: navigateSpy,
      });
      expect(h1).not.toBeNull();

      // Immediate hiding & card placement right above Submit row (no 700ms flash when reCAPTCHA is present)
      const card1 = document.querySelector(
        '[data-vh-captcha-recovery-card="true"]',
      ) as HTMLElement | null;
      expect(card1).not.toBeNull();
      expect(card1?.textContent).toContain("VTOP didn't load the image CAPTCHA");
      expect(card1?.textContent).toContain(
        "CAPTCHA didn't load — refreshing VTOP session (1/4)...",
      );
      expect(card1?.nextElementSibling?.classList.contains('submit-row')).toBe(
        true,
      );

      const recaptcha1 = document.querySelector('.g-recaptcha') as HTMLElement;
      const iframe1 = document.querySelector(
        'iframe[src*="recaptcha"]',
      ) as HTMLElement;
      const wrap1 = document.querySelector('.recaptcha-wrap') as HTMLElement;
      expect(recaptcha1.getAttribute('data-vh-hidden-recaptcha')).toBe('true');
      expect(iframe1.getAttribute('data-vh-hidden-recaptcha')).toBe('true');
      expect(wrap1.getAttribute('data-vh-hidden-recaptcha')).toBe('true');

      const refreshBtn = card1?.querySelector('button') as HTMLButtonElement;
      expect(refreshBtn.textContent).toContain('Refresh CAPTCHA');
      const restartLink = card1?.querySelector('a') as HTMLAnchorElement;
      expect(restartLink.textContent).toContain('Restart Login');
      expect(restartLink.getAttribute('href')).toBe('/vtop/open/page');

      expect(navigateSpy).not.toHaveBeenCalled();
      vi.advanceTimersByTime(850);
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      expect(navigateSpy).toHaveBeenLastCalledWith('/vtop/open/page');
      expect(reloadSpy).not.toHaveBeenCalled();
      expect(
        window.sessionStorage.getItem(MISSING_CAPTCHA_RELOADS_KEY),
      ).toBe('1');
      expect(
        window.sessionStorage.getItem('vtop_helper_auto_student_login_ts'),
      ).toBeNull();
      h1?.unmount();

      // Attempts 2/4, 3/4, 4/4 via /vtop/open/page
      for (let attempt = 2; attempt <= 4; attempt += 1) {
        const hNext = mountCaptchaSolver(ctx, document, {
          enabled: true,
          autoStudentLogin: true,
          onReload: reloadSpy,
          onNavigate: navigateSpy,
        });
        expect(
          document.querySelector('[data-vh-captcha-recovery-card="true"]')?.textContent,
        ).toContain(`(${attempt}/4)`);
        vi.advanceTimersByTime(850);
        expect(navigateSpy).toHaveBeenCalledTimes(attempt);
        expect(
          window.sessionStorage.getItem(MISSING_CAPTCHA_RELOADS_KEY),
        ).toBe(String(attempt));
        hNext?.unmount();
      }

      // 5th attempt: cap (4) reached -> stops auto-refreshing, manual Refresh uses /vtop/open/page when autoStudentLogin=true
      const hCap = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoStudentLogin: true,
        onReload: reloadSpy,
        onNavigate: navigateSpy,
      });
      vi.advanceTimersByTime(5000);
      expect(navigateSpy).toHaveBeenCalledTimes(4);
      const manualBtn = document.querySelector(
        '[data-vh-captcha-recovery-card="true"] button',
      ) as HTMLButtonElement;
      expect(manualBtn).not.toBeNull();
      manualBtn.click();
      expect(navigateSpy).toHaveBeenCalledTimes(5);
      expect(navigateSpy).toHaveBeenLastCalledWith('/vtop/open/page');
      hCap?.unmount();

      // With autoStudentLogin disabled, manual Refresh falls back to reload()
      const hDisabledAutoLogin = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoStudentLogin: false,
        onReload: reloadSpy,
        onNavigate: navigateSpy,
      });
      const manualBtn2 = document.querySelector(
        '[data-vh-captcha-recovery-card="true"] button',
      ) as HTMLButtonElement;
      manualBtn2.click();
      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(navigateSpy).toHaveBeenCalledTimes(5);
      hDisabledAutoLogin?.unmount();

      // Dynamic MutationObserver detection of injected iframe[src*="recaptcha"] when no #captchaBlock img exists
      window.sessionStorage.setItem(MISSING_CAPTCHA_RELOADS_KEY, '4');
      document.body.innerHTML = `
        <form id="vtopLoginForm" action="/vtop/login" method="post">
          <input id="username" name="username" type="text" value="25BCE7699" />
          <div id="captchaBlock"><input type="hidden" id="captchaStr" value="" /></div>
          <div class="d-grid"><button type="submit" id="submitBtn">Sign In</button></div>
        </form>
      `;
      const hDyn = mountCaptchaSolver(ctx, document, {
        enabled: true,
        autoStudentLogin: true,
        onReload: reloadSpy,
        onNavigate: navigateSpy,
      });
      expect(
        document.querySelector('[data-vh-captcha-recovery-card="true"]'),
      ).toBeNull();
      const dynamicIframe = document.createElement('iframe');
      dynamicIframe.src = 'https://www.google.com/recaptcha/api2/anchor?k=x';
      document.querySelector('#captchaBlock')?.appendChild(dynamicIframe);
      await vi.advanceTimersByTimeAsync(20);
      expect(dynamicIframe.getAttribute('data-vh-hidden-recaptcha')).toBe('true');
      expect(
        document.querySelector('#captchaBlock')?.getAttribute('data-vh-hidden-recaptcha'),
      ).toBe('true');
      expect(
        document.querySelector('[data-vh-captcha-recovery-card="true"]'),
      ).not.toBeNull();
      hDyn?.unmount();

      // Reset on authenticated login
      resetMissingCaptchaReloads(document);
      expect(
        window.sessionStorage.getItem(MISSING_CAPTCHA_RELOADS_KEY),
      ).toBe('0');
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto-cleans recovery banner, restores recaptcha attr, resets reload count, and solves when #captchaBlock img loads dynamically via AJAX', async () => {
    vi.useFakeTimers();
    try {
      window.sessionStorage.setItem(MISSING_CAPTCHA_RELOADS_KEY, '4');
      window.history.replaceState(null, '', '/vtop/login');
      document.body.innerHTML = `
        <form id="vtopLoginForm" action="/vtop/login" method="post">
          <input id="username" name="username" type="text" value="25BCE7699" />
          <input id="password" name="password" type="password" value="" />
          <div class="g-recaptcha"><div>broken</div></div>
          <button type="submit" id="submitBtn">Sign In</button>
        </form>
      `;

      const reloadSpy = vi.fn();
      const ctx = new ContentScriptContext('test-ajax-captcha-arrival');
      const handle = mountCaptchaSolver(ctx, document, {
        enabled: true,
        onReload: reloadSpy,
      });

      vi.advanceTimersByTime(750);
      expect(
        document.querySelector('[data-vh-captcha-recovery-card="true"]'),
      ).not.toBeNull();

      // Now AJAX inserts native #captchaBlock img + #captchaStr dynamically
      const form = document.querySelector('#vtopLoginForm') as HTMLFormElement;
      const captchaBlock = document.createElement('div');
      captchaBlock.id = 'captchaBlock';
      const img = document.createElement('img');
      img.className = 'form-control img-fluid bg-light border-0';
      img.src = jpg1DataUrl;
      Object.defineProperty(img, 'complete', { value: true, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 200, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 40, configurable: true });
      captchaBlock.appendChild(img);
      const captchaInput = document.createElement('input');
      captchaInput.id = 'captchaStr';
      captchaInput.name = 'captchaStr';
      form.appendChild(captchaBlock);
      form.appendChild(captchaInput);

      // Flush microtasks for MutationObserver
      await vi.advanceTimersByTimeAsync(20);

      expect(
        document.querySelector('[data-vh-captcha-recovery-card="true"]'),
      ).toBeNull();
      expect(captchaInput.value).toBe(repoAnswers['1.jpg']);
      expect(
        window.sessionStorage.getItem(MISSING_CAPTCHA_RELOADS_KEY),
      ).toBe('0');
      expect(reloadSpy).not.toHaveBeenCalled();

      handle?.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('recovers when #captchaBlock img errors even with #captchaStr present and respects recoverMissingCaptcha without auto-solving', () => {
    vi.useFakeTimers();
    try {
      window.history.replaceState(null, '', '/vtop/login');
      document.body.innerHTML = `
        <form id="vtopLoginForm" action="/vtop/login" method="post">
          <div id="captchaBlock">
            <img class="form-control img-fluid bg-light border-0" src="data:image/jpeg;base64,BROKEN" />
          </div>
          <div class="g-recaptcha"><div>widget</div></div>
          <input id="captchaStr" name="captchaStr" type="text" value="" />
          <button type="submit" id="submitBtn">Sign In</button>
        </form>
      `;

      const img = document.querySelector('#captchaBlock img') as HTMLImageElement;
      Object.defineProperty(img, 'complete', { value: false, configurable: true });
      Object.defineProperty(img, 'naturalWidth', { value: 0, configurable: true });

      const reloadSpy = vi.fn();
      const navigateSpy = vi.fn();
      const ctx = new ContentScriptContext('test-img-error-recovery');
      const handle = mountCaptchaSolver(ctx, document, {
        enabled: false,
        recoverMissingCaptcha: true,
        autoStudentLogin: false,
        onReload: reloadSpy,
        onNavigate: navigateSpy,
      });

      img.dispatchEvent(new Event('error'));
      const card = document.querySelector(
        '[data-vh-captcha-recovery-card="true"]',
      ) as HTMLElement | null;
      expect(card).not.toBeNull();
      expect(card?.textContent).toContain("VTOP didn't load the image CAPTCHA");
      // Even when #captchaStr is present, broken .g-recaptcha MUST be hidden cleanly
      expect(
        document.querySelector('.g-recaptcha')?.getAttribute('data-vh-hidden-recaptcha'),
      ).toBe('true');

      vi.advanceTimersByTime(850);
      expect(reloadSpy).toHaveBeenCalledTimes(1);
      expect(navigateSpy).not.toHaveBeenCalled();
      handle?.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles full /vtop/login DOM with top <nav id="vtopHeader">, .g-recaptcha, .grecaptcha-badge, body > div > iframe, and recovery hops through 4/4', async () => {
    vi.useFakeTimers();
    try {
      const ctx = new ContentScriptContext('test-e2e-login-recaptcha-overlay');
      const navigateSpy = vi.fn();

      const mountBrokenLoginDom = () => {
        window.history.replaceState(null, '', '/vtop/login');
        document.body.innerHTML = `
          <nav class="navbar fixed-top" id="vtopHeader">
            <a class="navbar-brand" href="/vtop/">VIT-AP</a>
          </nav>
          <main>
            <div class="card">
              <div class="card-body">
                <form id="vtopLoginForm" action="/vtop/login" method="post">
                  <div class="input-group mb-3">
                    <input id="username" name="username" type="text" value="25BCE7699" />
                  </div>
                  <div class="input-group mb-3">
                    <input id="password" name="password" type="password" value="saved-secret" />
                  </div>
                  <div class="mb-3 captcha-spacer">
                    <div id="captchaBlock"></div>
                    <div class="g-recaptcha" data-sitekey="broken-key">
                      <div>ERROR for site owner: Invalid domain for site key</div>
                    </div>
                  </div>
                  <div class="d-grid submit-row">
                    <button type="submit" id="submitBtn">Sign In</button>
                  </div>
                </form>
              </div>
              <div class="card-footer">
                <a href="/vtop/open/page">Go to Home Page</a>
              </div>
            </div>
          </main>
          <div class="grecaptcha-badge"></div>
          <div id="rc-body-overlay">
            <div><iframe title="recaptcha challenge expires in two minutes" src="https://www.google.com/recaptcha/api2/bframe?k=broken"></iframe></div>
          </div>
        `;
      };

      // 1. Adapter must recognize /vtop/login with top <nav id="vtopHeader"> as logged OUT
      mountBrokenLoginDom();
      expect(vitapAdapter.isLoggedIn(document)).toBe(false);

      // 2. Auto-recovery hops 1/4 through 4/4
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        mountBrokenLoginDom();

        const handle = mountCaptchaSolver(ctx, document, {
          enabled: false, // Even when autoSolveCaptcha=false, missing-CAPTCHA recovery runs!
          recoverMissingCaptcha: true,
          autoStudentLogin: true,
          onNavigate: navigateSpy,
        });
        expect(handle).not.toBeNull();

        // Inline display:none AND data-vh-hidden-recaptcha="true" applied across widget, badge, overlay, and empty spacer
        const recaptcha = document.querySelector('.g-recaptcha') as HTMLElement;
        const badge = document.querySelector('.grecaptcha-badge') as HTMLElement;
        const bodyOverlay = document.querySelector('#rc-body-overlay') as HTMLElement;
        const iframe = document.querySelector(
          'iframe[title*="recaptcha" i]',
        ) as HTMLElement;
        const emptySpacer = document.querySelector('.captcha-spacer') as HTMLElement;

        for (const el of [recaptcha, badge, bodyOverlay, iframe, emptySpacer]) {
          expect(el.getAttribute('data-vh-hidden-recaptcha')).toBe('true');
          expect(el.style.display).toBe('none');
        }

        const card = document.querySelector(
          '[data-vh-captcha-recovery-card="true"]',
        ) as HTMLElement;
        expect(card).not.toBeNull();
        expect(card.closest('form')?.id).toBe('vtopLoginForm');
        expect(card.nextElementSibling?.classList.contains('submit-row')).toBe(
          true,
        );
        expect(card.textContent).toContain(`(${attempt}/4)`);

        vi.advanceTimersByTime(850);
        expect(navigateSpy).toHaveBeenCalledTimes(attempt);
        expect(navigateSpy).toHaveBeenLastCalledWith('/vtop/open/page');
        expect(
          window.sessionStorage.getItem(MISSING_CAPTCHA_RELOADS_KEY),
        ).toBe(String(attempt));
        handle?.unmount();

        // Simulate landing on /vtop/open/page (with top <nav id="vtopHeader">) immediately on every recovery hop:
        // tryAutoStudentLogin must immediately click #stdForm without being throttled by cooldown
        window.history.replaceState(null, '', '/vtop/open/page');
        document.body.innerHTML = `
          <nav class="navbar" id="vtopHeader"></nav>
          <div class="card">
            <h5>Student</h5>
            <form id="stdForm" action="/vtop/prelogin/setup" method="post">
              <button type="submit" id="stdBtn">Student Login</button>
            </form>
          </div>
        `;
        const stdClickSpy = vi.fn();
        document.querySelector('#stdBtn')?.addEventListener('click', stdClickSpy);
        document
          .querySelector('#stdForm')
          ?.addEventListener('submit', (e) => e.preventDefault());
        const hopResult = tryAutoStudentLogin(document, {
          enabled: true,
          now: 1000 + attempt * 500,
        });
        expect(hopResult.triggered).toBe(true);
        expect(stdClickSpy).toHaveBeenCalledTimes(1);
      }

      // 3. 5th attempt stops auto-navigating and leaves Refresh CAPTCHA & Restart Login active
      mountBrokenLoginDom();
      const handle5 = mountCaptchaSolver(ctx, document, {
        enabled: true,
        recoverMissingCaptcha: true,
        autoStudentLogin: true,
        onNavigate: navigateSpy,
      });
      await vi.advanceTimersByTimeAsync(5000);
      expect(navigateSpy).toHaveBeenCalledTimes(4);
      const card5 = document.querySelector(
        '[data-vh-captcha-recovery-card="true"]',
      ) as HTMLElement;
      expect(card5.querySelector('button')?.textContent).toContain(
        'Refresh CAPTCHA',
      );
      expect(card5.querySelector('a')?.getAttribute('href')).toBe(
        '/vtop/open/page',
      );
      handle5?.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it('guards against NaN propagation on pure-black (0, 0, 0) pixels in saturationBlocks and thresholdBlock (#6)', () => {
    const rgb = new Uint8Array(CAPTCHA_WIDTH * CAPTCHA_HEIGHT * 3); // all pure black (0, 0, 0)
    // Inject one non-black accent pixel inside first crop
    const sampleOffset = (15 * CAPTCHA_WIDTH + 32) * 3;
    rgb[sampleOffset] = 200;
    rgb[sampleOffset + 1] = 20;
    rgb[sampleOffset + 2] = 20;

    const blocks = saturationBlocks(rgb, CAPTCHA_WIDTH, CAPTCHA_HEIGHT);
    expect(blocks).toHaveLength(6);
    for (const block of blocks) {
      expect([...block].every(Number.isFinite)).toBe(true);
      const bits = thresholdBlock(block);
      expect(bits).toHaveLength(CAPTCHA_INPUTS);
    }

    const nanGuardBlock = new Float32Array([Number.NaN, 10, 200, 0]);
    const nanSafeBits = thresholdBlock(nanGuardBlock);
    expect([...nanSafeBits]).toEqual([0, 0, 1, 0]);
  });
});
