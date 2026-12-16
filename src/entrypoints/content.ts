import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { vitapAdapter, type VtopPageKind } from '../adapters/vitap';
import { startVtopRouter } from '../core/router';
import { getSettings, watchSettings } from '../core/storage/client';
import type { ExtensionSettings } from '../core/storage/schema';
import {
  mountAttendanceCalcUi,
  type AttendanceCalcMountHandle,
} from '../features/attendance-calc';
import { tryAutoStudentLogin } from '../features/auto-student-login';
import {
  handleOtpVerificationScreen,
  mountCaptchaSolver,
  resetAutoLoginAttempts,
  resetMissingCaptchaReloads,
  type CaptchaSolverMountHandle,
} from '../features/captcha-solver';
import {
  mountCgpaCalcUi,
  type CgpaCalcMountHandle,
} from '../features/cgpa-calc';
import { startCommandPalette } from '../features/command-palette';
import { startCourseMaterialDownloader } from '../features/course-materials';
import { applyDarkMode, startDarkModeObservers } from '../features/dark-mode';
import { startAvatarFix } from '../features/dark-mode/avatarFix';
import { startMarksInsights } from '../features/insights';
import { mountStandaloneLogout } from '../features/logout';
import { startNextClass, syncNextClassPill } from '../features/next-class';
import { applyPrivacyMode } from '../features/privacy-mode';
import {
  mountQuickBar,
  type QuickBarMountHandle,
} from '../features/quick-bar';
import { syncRememberSemesterOnRoute } from '../features/remember-semester';
import { startSemesterFilter } from '../features/semester-filter';
import {
  ensureBaseLayoutFix,
  syncSidePanelClearance,
} from '../features/shared/layoutFix';
import {
  mountTimetableUi,
  type TimetableMountHandle,
} from '../features/timetable';
import { startTimetableTools } from '../features/timetable-tools';

type PageMountHandle =
  | TimetableMountHandle
  | AttendanceCalcMountHandle
  | CgpaCalcMountHandle;

type PageFeatureKey = 'timetable' | 'attendanceCalc' | 'cgpaCalc';

const PAGE_FEATURE_MOUNT: Partial<
  Record<
    VtopPageKind,
    {
      feature: PageFeatureKey;
      mount: (
        ctx: ContentScriptContext,
        doc: Document,
        settings: ExtensionSettings,
      ) => Promise<PageMountHandle | null>;
    }
  >
> = {
  timetable: { feature: 'timetable', mount: mountTimetableUi },
  attendance: { feature: 'attendanceCalc', mount: mountAttendanceCalcUi },
  'grade-history': { feature: 'cgpaCalc', mount: mountCgpaCalcUi },
};

function getPageAnchorAndSignature(
  doc: Document,
  page: VtopPageKind,
): { anchor: Element; signature: string } | null {
  if (page === 'timetable') {
    const anchor = doc.querySelector('#ttview');
    if (!anchor) {
      return null;
    }
    return { anchor, signature: `tt:${anchor.querySelectorAll('tr, td').length}` };
  }
  if (page === 'attendance') {
    const anchor = doc.querySelector('#AttendanceDetailDataTable');
    if (!anchor) {
      return null;
    }
    return { anchor, signature: `att:${anchor.querySelectorAll('tbody tr').length}` };
  }
  if (page === 'grade-history') {
    const anchor = doc.querySelector(
      '#studentGradeView .box, #studentGradeView, #studentGradeHistory .box, #studentGradeHistory',
    );
    if (!anchor) {
      return null;
    }
    return { anchor, signature: `cgpa:${anchor.querySelectorAll('tr').length}` };
  }
  return null;
}

function isHandleConnected(handle: PageMountHandle): boolean {
  if ('isConnected' in handle && typeof handle.isConnected === 'function') {
    return handle.isConnected();
  }
  return true;
}

export default defineContentScript({
  matches: ['https://vtop.vitap.ac.in/*'],
  runAt: 'document_idle',
  async main(ctx) {
    let currentSettings: ExtensionSettings = await getSettings();
    let invalidated = false;
    let quickBarHandle: QuickBarMountHandle | null = null;
    let standaloneLogoutCleanup: (() => void) | null = null;
    let captchaSolverHandle: CaptchaSolverMountHandle | null = null;
    let activePageHandle: PageMountHandle | null = null;
    let activePageKey: VtopPageKind | null = null;
    let activePageAnchor: Element | null = null;
    let activePageSignature: string | null = null;
    let pageMountSeq = 0;
    let shellSyncQueue: Promise<void> = Promise.resolve();
    let pageSyncQueue: Promise<void> = Promise.resolve();

    const clearActivePage = () => {
      activePageHandle?.unmount();
      activePageHandle = null;
      activePageKey = null;
      activePageAnchor = null;
      activePageSignature = null;
    };

    const syncPageUi = (page: VtopPageKind): void => {
      pageSyncQueue = pageSyncQueue
        .catch(() => {})
        .then(async () => {
          if (invalidated) {
            return;
          }
          const entry = PAGE_FEATURE_MOUNT[page];
          const enabled = Boolean(entry && currentSettings.features[entry.feature]);
          const viewInfo =
            enabled && entry ? getPageAnchorAndSignature(document, page) : null;

          if (
            activePageHandle &&
            enabled &&
            viewInfo &&
            activePageKey === page &&
            activePageAnchor === viewInfo.anchor &&
            activePageSignature === viewInfo.signature &&
            isHandleConnected(activePageHandle)
          ) {
            activePageHandle.update(currentSettings);
            return;
          }

          clearActivePage();
          if (!entry || !enabled || !viewInfo) {
            return;
          }

          const seq = ++pageMountSeq;
          const handle = await entry.mount(ctx, document, currentSettings);
          if (!handle) {
            return;
          }
          if (invalidated || seq !== pageMountSeq) {
            handle.unmount();
            return;
          }
          activePageHandle = handle;
          activePageKey = page;
          activePageAnchor = viewInfo.anchor;
          activePageSignature = viewInfo.signature;
        });
    };

    const syncNativeOverlays = () => {
      ensureBaseLayoutFix(document);
      applyDarkMode(document, currentSettings.features.darkMode);
      syncSidePanelClearance(document);
      applyPrivacyMode(
        document,
        {
          enabled: currentSettings.features.privacyMode,
          peek: currentSettings.privacyPeek,
          includeIdentity: currentSettings.privacyMaskIdentity,
        },
        vitapAdapter,
      );
    };

    const syncShellUi = (loggedIn: boolean, activePage?: VtopPageKind): void => {
      shellSyncQueue = shellSyncQueue
        .catch(() => {})
        .then(async () => {
          if (invalidated) {
            return;
          }
          const wantQuickBar = loggedIn && currentSettings.features.quickBar;
          const wantStandaloneLogout =
            loggedIn &&
            currentSettings.features.logout &&
            !currentSettings.features.quickBar;

          if (wantQuickBar) {
            if (quickBarHandle && quickBarHandle.isConnected()) {
              quickBarHandle.update(currentSettings, activePage);
            } else {
              if (quickBarHandle) {
                quickBarHandle.unmount();
                quickBarHandle = null;
              }
              quickBarHandle = await mountQuickBar(
                ctx,
                document,
                vitapAdapter,
                currentSettings,
                activePage,
              );
            }
          } else if (quickBarHandle) {
            quickBarHandle.unmount();
            quickBarHandle = null;
          }

          if (wantStandaloneLogout) {
            if (!standaloneLogoutCleanup) {
              standaloneLogoutCleanup = await mountStandaloneLogout(
                ctx,
                document,
                vitapAdapter,
              );
            }
          } else if (standaloneLogoutCleanup) {
            standaloneLogoutCleanup();
            standaloneLogoutCleanup = null;
          }

          if (loggedIn) {
            resetAutoLoginAttempts(document);
            resetMissingCaptchaReloads(document);
          } else {
            handleOtpVerificationScreen(document);
          }

          if (!loggedIn) {
            if (!captchaSolverHandle || !captchaSolverHandle.isConnected()) {
              captchaSolverHandle?.unmount();
              captchaSolverHandle = mountCaptchaSolver(ctx, document, {
                enabled: currentSettings.features.autoSolveCaptcha,
                recoverMissingCaptcha: true,
                autoSubmitLogin: currentSettings.features.autoSubmitLogin,
                autoStudentLogin: currentSettings.features.autoStudentLogin,
              });
            } else {
              captchaSolverHandle.updateOptions?.({
                enabled: currentSettings.features.autoSolveCaptcha,
                recoverMissingCaptcha: true,
                autoSubmitLogin: currentSettings.features.autoSubmitLogin,
                autoStudentLogin: currentSettings.features.autoStudentLogin,
              });
            }
          } else if (captchaSolverHandle) {
            captchaSolverHandle.unmount();
            captchaSolverHandle = null;
          }
        });
    };

    const stopDarkObservers = startDarkModeObservers(document);
    const stopCommandPalette = startCommandPalette(document);
    const stopNextClass = startNextClass(document);
    const stopTimetableTools = startTimetableTools(document);
    const stopMarksInsights = startMarksInsights(document);
    const stopAvatarFix = startAvatarFix(document);
    const stopSemesterFilter = startSemesterFilter(document);
    const stopCourseMaterialDownloader = startCourseMaterialDownloader(
      document,
      () => currentSettings,
    );

    const router = startVtopRouter({
      doc: document,
      adapter: vitapAdapter,
      isOwnNode: (node) =>
        (node.nodeType === Node.COMMENT_NODE && node.nodeValue === 'vh-modal-anchor') ||
        (node instanceof HTMLElement &&
          (/^VTOP-HELPER-/i.test(node.tagName) ||
            node.hasAttribute('wxt-shadow-root-document-styles') ||
            node.dataset.vtopHelperHost === 'true' ||
            node.dataset.vtopHelperStyle !== undefined ||
            (node !== document.documentElement &&
              node
                .getAttributeNames()
                .some(
                  (attr) =>
                    attr.startsWith('data-vtop-privacy-') ||
                    attr.startsWith('data-vtop-dark-') ||
                    attr.startsWith('data-vh-') ||
                    attr === 'data-vtop-helper-clearance',
                )))),
      onRouteChange: (route) => {
        tryAutoStudentLogin(document, {
          enabled: currentSettings.features.autoStudentLogin,
        });
        void syncRememberSemesterOnRoute(document, {
          enabled: currentSettings.features.rememberSemester,
        });
        syncNativeOverlays();
        syncShellUi(route.loggedIn, route.page);
        syncPageUi(route.page);
        void syncNextClassPill(document);
      },
    });

    const unwatch = watchSettings((next, prev) => {
      currentSettings = next;
      router.suppress(() => {
        syncNativeOverlays();
      });
      syncShellUi(
        vitapAdapter.isLoggedIn(document),
        vitapAdapter.detectPage(document),
      );

      const pageFeatureChanged =
        next.features.timetable !== prev.features.timetable ||
        next.features.attendanceCalc !== prev.features.attendanceCalc ||
        next.features.cgpaCalc !== prev.features.cgpaCalc;

      if (pageFeatureChanged) {
        router.refresh();
      } else {
        activePageHandle?.update(next);
      }
    });

    const handleResize = () => {
      if (invalidated) {
        return;
      }
      router.suppress(() => {
        syncSidePanelClearance(document);
      });
    };
    window.addEventListener('resize', handleResize);

    ctx.onInvalidated(() => {
      invalidated = true;
      pageMountSeq += 1;
      window.removeEventListener('resize', handleResize);
      unwatch();
      router.stop();
      stopCourseMaterialDownloader();
      stopSemesterFilter();
      stopAvatarFix();
      stopMarksInsights();
      stopTimetableTools();
      stopNextClass();
      stopCommandPalette();
      stopDarkObservers();
      quickBarHandle?.unmount();
      quickBarHandle = null;
      standaloneLogoutCleanup?.();
      standaloneLogoutCleanup = null;
      captchaSolverHandle?.unmount();
      captchaSolverHandle = null;
      clearActivePage();
    });
  },
});
