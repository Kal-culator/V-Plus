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
const optionsIndexHtml = readProjectText('src/entrypoints/options/index.html');
const optionsStyleCss = readProjectText('src/entrypoints/options/style.css');

describe('Popup and Options UI', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders compact V+ / v1.4.3 header, 12 toggles in 3 groups, aligned 9-Pointer Mode, and 1-line GitHub footer in Popup and persists changes', async () => {
    render(<PopupApp />);

    const brand = document.querySelector('header.vh-header .vh-brand');
    expect(brand).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'V+' })).toBeDefined();
    expect(brand?.querySelector('.vh-version')?.textContent?.trim()).toBe('v1.4.3');
    expect(document.body.textContent).not.toMatch(/Local-only\s*•\s*Offline/i);
    expect(screen.getByRole('button', { name: /Open VTOP/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Options/i })).toBeDefined();

    const groups = [
      {
        name: 'APPEARANCE & PRIVACY',
        labels: [
          'Dark Mode',
          'Top Quick-Access Bar',
          'Fixed Logout Button',
          'Privacy Mode',
        ],
      },
      {
        name: 'ACADEMICS',
        labels: [
          'Redesigned Timetable',
          'Attendance Calculator',
          '9-Pointer Mode',
          'CGPA & Target Planner',
          'Remember Semester',
        ],
      },
      {
        name: 'LOGIN',
        labels: [
          'Auto-Open Student Login',
          'Auto-Solve Image CAPTCHA',
          'Auto-Submit Login',
        ],
      },
    ];

    const sections = Array.from(document.querySelectorAll('section.vh-popup-group'));
    expect(sections).toHaveLength(3);
    groups.forEach((group, idx) => {
      const section = sections[idx]!;
      const heading = section.querySelector('h2.vh-group-label');
      expect(heading?.textContent?.trim()).toBe(group.name);
      const titles = Array.from(
        section.querySelectorAll('li.vh-toggle-row .vh-toggle-title'),
      ).map((el) => el.textContent?.trim());
      expect(titles).toEqual(group.labels);
    });

    // 9-Pointer Mode lives inside ACADEMICS with identical row/label/switch classes
    const ninePointerInput = screen.getByLabelText('9-Pointer Mode') as HTMLInputElement;
    const ninePointerRow = ninePointerInput.closest('li.vh-toggle-row');
    expect(ninePointerRow).not.toBeNull();
    expect(ninePointerRow?.closest('section.vh-popup-group')).toBe(sections[1]);
    expect(ninePointerRow?.querySelector('label.vh-toggle-label span.vh-toggle-title')?.textContent).toBe(
      '9-Pointer Mode',
    );
    expect(ninePointerInput.classList.contains('vh-switch')).toBe(true);
    expect(document.querySelectorAll('li.vh-toggle-row')).toHaveLength(12);
    expect(document.querySelectorAll('input.vh-switch')).toHaveLength(12);

    // Single-line compact footer with GitHub, Report a Bug, and Rate V+ links
    const footer = document.querySelector('footer.vh-popup-footer');
    expect(footer?.textContent?.trim()).toBe('GitHub•Report a Bug•Rate V+');
    expect(footer?.textContent).not.toMatch(/Local-only|Unofficial VIT-AP tool/i);
    expect(pkgMeta.homepage).toBe('https://github.com/Kal-culator/V-Plus');
    expect(pkgMeta.repository.url).toBe('https://github.com/Kal-culator/V-Plus.git');

    const expectedFooterLinks = [
      { name: /^GitHub$/i, href: 'https://github.com/Kal-culator/V-Plus' },
      {
        name: /^Report a Bug$/i,
        href: 'https://github.com/Kal-culator/V-Plus/issues',
      },
      {
        name: /^Rate V\+$/i,
        href: 'https://chromewebstore.google.com/detail/ibdahidleidcipnaemdjblmpbjpeeceo/reviews',
      },
    ];
    for (const item of expectedFooterLinks) {
      const link = screen.getByRole('link', { name: item.name }) as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe(item.href);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    const separators = Array.from(footer?.querySelectorAll('.vh-footer-sep') ?? []);
    expect(separators).toHaveLength(2);
    separators.forEach((sep) => {
      expect(sep.getAttribute('aria-hidden')).toBe('true');
      expect(sep.parentElement).toBe(footer);
    });
    expect(Array.from(footer?.children ?? []).map((el) => el.tagName)).toEqual([
      'A',
      'SPAN',
      'A',
      'SPAN',
      'A',
    ]);

    const footerCssMatch = uiCss.match(/\.vh-footer\s*\{[^}]*\}/);
    expect(footerCssMatch?.[0]).toContain('justify-content: flex-start');
    expect(footerCssMatch?.[0]).not.toContain('space-between');
    expect(footerCssMatch?.[0]).toContain('flex-wrap: nowrap');
    expect(footerCssMatch?.[0]).toContain('gap: 8px');
    const popupFooterCssMatch = uiCss.match(/\.vh-footer\.vh-popup-footer\s*\{[^}]*\}/);
    expect(popupFooterCssMatch?.[0]).toContain('justify-content: flex-start');
    expect(popupFooterCssMatch?.[0]).not.toContain('space-between');
    expect(popupFooterCssMatch?.[0]).toContain('gap: 8px');

    const shell = document.querySelector('main.vh-shell');
    expect(shell?.classList.contains('vh-popup-shell')).toBe(true);
    expect(uiCss).toContain('.vh-popup-shell');
    expect(uiCss).toContain('.vh-brand');
    expect(uiCss).toContain('.vh-version');
    expect(uiCss).toContain('.vh-group-label');
    expect(uiCss).toContain('.vh-popup-footer');
    expect(uiCss).toContain('font-size: 23px;');
    expect(uiCss).toContain('width: 36px;');
    expect(uiCss).toContain('height: 20px;');
    expect(uiCss).toContain('align-items: stretch');
    expect(uiCss).toContain('justify-content: flex-start');
    expect(uiCss).toContain('overflow-y: auto');
    expect(uiCss).toContain('max-height: 580px');
    expect(uiCss).toContain('padding: 6px 11px');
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

    fireEvent.click(ninePointerInput);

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
      expect(settings.isNinePointer).toBe(true);
      expect(settings.features.quickBar).toBe(false);
      expect(settings.features.autoStudentLogin).toBe(false);
      expect(settings.features.autoSolveCaptcha).toBe(false);
      expect(settings.features.autoSubmitLogin).toBe(false);
      expect(settings.features.rememberSemester).toBe(false);
    });
  });

  it('renders grouped OptionsApp opening in tab with V+ / v1.4.3 header, 3 toggle groups, 1-line footer, and persists sub-settings', async () => {
    expect(optionsIndexHtml).toContain(
      '<meta name="manifest.open_in_tab" content="true" />',
    );

    render(<OptionsApp />);

    const brand = document.querySelector('header.vh-header .vh-brand');
    expect(brand).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'V+' })).toBeDefined();
    expect(brand?.querySelector('.vh-version')?.textContent?.trim()).toBe('v1.4.3');
    expect(document.body.textContent).not.toMatch(/Local-only\s*•\s*Offline/i);
    expect(screen.getByRole('button', { name: /Open VTOP/i })).toBeDefined();

    const grid = document.querySelector('div.vh-options-grid');
    expect(grid).not.toBeNull();
    const cols = Array.from(grid!.querySelectorAll(':scope > div.vh-options-col'));
    expect(cols).toHaveLength(2);
    const leftHeadings = Array.from(
      cols[0]!.querySelectorAll(':scope > section.vh-group > h2.vh-group-label'),
    ).map((el) => el.textContent?.trim());
    const rightHeadings = Array.from(
      cols[1]!.querySelectorAll(':scope > section.vh-group > h2.vh-group-label'),
    ).map((el) => el.textContent?.trim());
    expect(leftHeadings).toEqual(['APPEARANCE & PRIVACY', 'LOGIN']);
    expect(rightHeadings).toEqual(['ACADEMICS & DOWNLOADS', 'LOCAL DATA']);

    expect(optionsStyleCss).toContain('max-width: 1040px');
    expect(optionsStyleCss).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(optionsStyleCss).toContain('@media (max-width: 839px)');
    expect(optionsStyleCss).toContain('grid-template-columns: 1fr');

    const groups = [
      {
        col: cols[0]!,
        name: 'APPEARANCE & PRIVACY',
        labels: [
          'Dark Mode',
          'Top Quick-Access Bar',
          'Fixed Logout Button',
          'Privacy Mode',
          'Privacy Mode Peek',
          'Mask Student Identity',
        ],
      },
      {
        col: cols[1]!,
        name: 'ACADEMICS & DOWNLOADS',
        labels: [
          'Redesigned Timetable',
          'Show Original Native Timetable',
          'Attendance Calculator',
          '9-Pointer Mode',
          'CGPA & Target Planner',
          'Remember Semester',
          'Rename Course Page Materials by Topic',
        ],
      },
      {
        col: cols[0]!,
        name: 'LOGIN',
        labels: [
          'Auto-Open Student Login',
          'Auto-Solve Image CAPTCHA',
          'Auto-Submit Login',
        ],
      },
    ];

    expect(document.querySelectorAll('section.vh-options-group')).toHaveLength(3);
    groups.forEach((group) => {
      const section = Array.from(
        group.col.querySelectorAll('section.vh-options-group'),
      ).find(
        (el) => el.querySelector('h2.vh-group-label')?.textContent?.trim() === group.name,
      );
      expect(section).toBeDefined();
      const titles = Array.from(
        section!.querySelectorAll('li.vh-toggle-row .vh-toggle-title'),
      ).map((el) => el.textContent?.trim());
      expect(titles).toEqual(group.labels);
    });
    expect(document.querySelectorAll('input.vh-switch')).toHaveLength(16);

    expect(
      screen.getByText('Allow click or hover to temporarily reveal blurred values.'),
    ).toBeDefined();
    expect(
      screen.getByText('Also blur Student Name & Register Number in Privacy Mode.'),
    ).toBeDefined();
    expect(
      screen.getByText(
        "Keep VTOP's native timetable visible alongside the redesigned grid.",
      ),
    ).toBeDefined();
    expect(
      screen.getByText('Marks the 75% attendance requirement as exempt.'),
    ).toBeDefined();
    expect(
      screen.getByText(
        'Name downloaded lecture files and bulk ZIP entries after the lecture topic.',
      ),
    ).toBeDefined();

    // Cache actions preserved under LOCAL DATA
    expect(screen.getByRole('button', { name: /Clear Cached Timetable/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Clear Cached CGPA/i })).toBeDefined();

    const footer = document.querySelector('footer.vh-popup-footer');
    expect(footer?.textContent?.trim()).toBe('GitHub•Report a Bug•Rate V+');
    expect(footer?.textContent).not.toMatch(/Local-only|Unofficial VIT-AP tool/i);

    const expectedFooterLinks = [
      { name: /^GitHub$/i, href: 'https://github.com/Kal-culator/V-Plus' },
      {
        name: /^Report a Bug$/i,
        href: 'https://github.com/Kal-culator/V-Plus/issues',
      },
      {
        name: /^Rate V\+$/i,
        href: 'https://chromewebstore.google.com/detail/ibdahidleidcipnaemdjblmpbjpeeceo/reviews',
      },
    ];
    for (const item of expectedFooterLinks) {
      const link = screen.getByRole('link', { name: item.name }) as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe(item.href);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    const separators = Array.from(footer?.querySelectorAll('.vh-footer-sep') ?? []);
    expect(separators).toHaveLength(2);
    separators.forEach((sep) => {
      expect(sep.getAttribute('aria-hidden')).toBe('true');
      expect(sep.parentElement).toBe(footer);
    });
    expect(Array.from(footer?.children ?? []).map((el) => el.tagName)).toEqual([
      'A',
      'SPAN',
      'A',
      'SPAN',
      'A',
    ]);

    const footerCssMatch = uiCss.match(/\.vh-footer\s*\{[^}]*\}/);
    expect(footerCssMatch?.[0]).toContain('justify-content: flex-start');
    expect(footerCssMatch?.[0]).not.toContain('space-between');
    expect(footerCssMatch?.[0]).toContain('flex-wrap: nowrap');
    expect(footerCssMatch?.[0]).toContain('gap: 8px');
    const popupFooterCssMatch = uiCss.match(/\.vh-footer\.vh-popup-footer\s*\{[^}]*\}/);
    expect(popupFooterCssMatch?.[0]).toContain('justify-content: flex-start');
    expect(popupFooterCssMatch?.[0]).not.toContain('space-between');
    expect(popupFooterCssMatch?.[0]).toContain('gap: 8px');

    expect(screen.queryByLabelText(/Target Attendance %/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/target switcher/i);

    const ninePointerToggle = await screen.findByLabelText(/9-Pointer Mode/i);
    fireEvent.click(ninePointerToggle);

    const peekToggle = screen.getByLabelText(/Privacy Mode Peek/i);
    fireEvent.click(peekToggle);

    const maskIdentityToggle = screen.getByLabelText(/Mask Student Identity/i);
    fireEvent.click(maskIdentityToggle);

    const nativeTtToggle = screen.getByLabelText(/Show Original Native Timetable/i);
    fireEvent.click(nativeTtToggle);

    const renameMaterialsToggle = screen.getByLabelText(
      /Rename Course Page Materials by Topic/i,
    ) as HTMLInputElement;
    expect(renameMaterialsToggle.checked).toBe(true);
    fireEvent.click(renameMaterialsToggle);

    await waitFor(async () => {
      const settings = await getSettings();
      expect(settings.isNinePointer).toBe(true);
      expect(settings.privacyPeek).toBe(true);
      expect(settings.privacyMaskIdentity).toBe(true);
      expect(settings.showNativeTimetable).toBe(true);
      expect(settings.renameCourseMaterialsByTopic).toBe(false);
    });
  });
});
