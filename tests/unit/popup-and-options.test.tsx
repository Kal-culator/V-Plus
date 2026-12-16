import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { getSettings } from '../../src/core/storage/client';
import { PopupApp } from '../../src/entrypoints/popup/App';
import { OptionsApp } from '../../src/entrypoints/options/App';
import pkgMeta from '../../package.json';

function readProjectText(relPath: string): string {
  const proc = (
    globalThis as {
      process?: {
        cwd?: () => string;
        getBuiltinModule?: (id: string) => unknown;
      };
    }
  ).process;
  const fs = proc?.getBuiltinModule?.('node:fs') as
    | { readFileSync: (path: string, encoding: 'utf8') => string }
    | undefined;
  const path = proc?.getBuiltinModule?.('node:path') as
    | { resolve: (...parts: string[]) => string }
    | undefined;
  const cwd = proc?.cwd?.();
  if (!fs || !path || !cwd) {
    throw new Error('node builtins unavailable in test environment');
  }
  return fs.readFileSync(path.resolve(cwd, relPath), 'utf8');
}

const uiCss = readProjectText('src/features/shared/ui.css');
const popupStyleCss = readProjectText('src/entrypoints/popup/style.css');

describe('Popup and Options UI', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders all 11 feature toggles, Open VTOP action, version, GitHub link, anti-clipping layout, and disclaimer in Popup and persists changes', async () => {
    render(<PopupApp />);

    expect(screen.getByRole('heading', { name: 'V+' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Open VTOP/i })).toBeDefined();
    expect(screen.getByText(/v1\.1/i)).toBeDefined();
    expect(
      screen.getByText(/Unofficial student-built extension • Not affiliated with VIT-AP University/i),
    ).toBeDefined();

    const popupRepoLink = screen.getByRole('link', {
      name: /Open Source \(GitHub\)/i,
    }) as HTMLAnchorElement;
    expect(popupRepoLink.getAttribute('href')).toBe(
      (pkgMeta as { homepage?: string }).homepage,
    );

    const shell = document.querySelector('main.vh-shell');
    expect(shell?.classList.contains('vh-popup-shell')).toBe(true);
    expect(uiCss).toContain('.vh-popup-shell');
    expect(uiCss).toContain('align-items: stretch');
    expect(uiCss).toContain('justify-content: flex-start');
    expect(uiCss).toContain('overflow-y: auto');
    expect(uiCss).toContain('max-height: 580px');
    expect(uiCss).toContain('padding: 6px 12px');
    expect(popupStyleCss).toContain('max-height: 580px');

    const privacyToggle = await screen.findByLabelText(/Privacy Mode/i);
    expect((privacyToggle as HTMLInputElement).checked).toBe(false);

    fireEvent.click(privacyToggle);
    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.features.privacyMode).toBe(true);
    });

    const quickBarToggle = screen.getByLabelText(/Top Quick-Access Bar/i);
    expect((quickBarToggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(quickBarToggle);

    const autoLoginToggle = screen.getByLabelText(/Auto-Open Student Login/i);
    expect((autoLoginToggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(autoLoginToggle);

    const autoCaptchaToggle = screen.getByLabelText(/Auto-Solve Image CAPTCHA/i);
    expect((autoCaptchaToggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(autoCaptchaToggle);

    const autoSubmitToggle = screen.getByLabelText(/Auto-Submit Login/i);
    expect((autoSubmitToggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(autoSubmitToggle);

    const rememberSemToggle = screen.getByLabelText(/Remember Semester/i);
    expect((rememberSemToggle as HTMLInputElement).checked).toBe(true);
    fireEvent.click(rememberSemToggle);

    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.features.quickBar).toBe(false);
      expect(settings.features.autoStudentLogin).toBe(false);
      expect(settings.features.autoSolveCaptcha).toBe(false);
      expect(settings.features.autoSubmitLogin).toBe(false);
      expect(settings.features.rememberSemester).toBe(false);
    });
  });

  it('omits removed Target Attendance % input and updates 9-pointer mode and privacy options from OptionsApp', async () => {
    render(<OptionsApp />);

    expect(screen.getByRole('heading', { name: 'V+ Settings' })).toBeDefined();
    const optRepoLink = screen.getByRole('link', {
      name: /Open Source \(GitHub\)/i,
    }) as HTMLAnchorElement;
    expect(optRepoLink.getAttribute('href')).toBe(
      (pkgMeta as { homepage?: string }).homepage,
    );
    expect(screen.queryByLabelText(/Target Attendance %/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/target switcher/i);

    const ninePointerToggle = await screen.findByLabelText(/9-Pointer Mode/i);
    fireEvent.click(ninePointerToggle);

    const peekToggle = screen.getByLabelText(/Allow click\/hover to peek/i);
    fireEvent.click(peekToggle);

    const renameMaterialsToggle = screen.getByLabelText(
      /Rename downloaded Course Page materials after topic/i,
    ) as HTMLInputElement;
    expect(renameMaterialsToggle.checked).toBe(true);
    fireEvent.click(renameMaterialsToggle);

    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.isNinePointer).toBe(true);
      expect(settings.privacyPeek).toBe(true);
      expect(settings.renameCourseMaterialsByTopic).toBe(false);
    });
  });
});
