import { defineContentScript } from 'wxt/utils/define-content-script';
import {
  getSettings,
  readEarlyPaintMirrors,
  syncEarlyPaintMirrors,
  watchSettings,
} from '../core/storage/client';
import { applyEarlyDarkMode } from '../features/dark-mode/early';
import { applyEarlyPrivacyAttributes } from '../features/privacy-mode';
import { tryAutoStudentLogin } from '../features/auto-student-login';

export default defineContentScript({
  matches: ['https://vtop.vitap.ac.in/*'],
  runAt: 'document_start',
  main(ctx) {
    // Synchronous mirror read avoids white flash before async chrome.storage.local resolves.
    const mirror = readEarlyPaintMirrors();
    applyEarlyDarkMode(document, mirror.darkMode);
    applyEarlyPrivacyAttributes(document, mirror.privacyMode, false);

    let invalidated = false;
    const syncFromSettings = (
      settings: Awaited<ReturnType<typeof getSettings>>,
    ) => {
      syncEarlyPaintMirrors({
        darkMode: settings.features.darkMode,
        privacyMode: settings.features.privacyMode,
      });
      applyEarlyDarkMode(document, settings.features.darkMode);
      applyEarlyPrivacyAttributes(
        document,
        settings.features.privacyMode,
        settings.privacyPeek,
      );
    };

    const scheduleAutoLogin = (
      settings: Awaited<ReturnType<typeof getSettings>>,
    ) => {
      if (invalidated || !settings.features.autoStudentLogin) {
        return;
      }
      const run = () => {
        if (!invalidated) {
          tryAutoStudentLogin(document, {
            enabled: settings.features.autoStudentLogin,
          });
        }
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', run, { once: true });
      } else {
        run();
      }
    };

    void getSettings()
      .then((settings) => {
        syncFromSettings(settings);
        scheduleAutoLogin(settings);
      })
      .catch(() => {});
    const unwatch = watchSettings((next) => {
      syncFromSettings(next);
    });
    ctx.onInvalidated(() => {
      invalidated = true;
      unwatch();
    });
  },
});
