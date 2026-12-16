import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  DEFAULT_SETTINGS,
  type CachedGradeSummary,
  type CachedTimetable,
  type FeatureKey,
} from '../../src/core/storage/schema';
import {
  getCachedGradeSummary,
  getCachedTimetable,
  getSettings,
  readEarlyPaintMirrors,
  setCachedGradeSummary,
  setCachedTimetable,
  setFeatureEnabled,
  syncEarlyPaintMirrors,
  updateSettings,
  watchSettings,
} from '../../src/core/storage/client';

describe('storage schema and client', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    window.localStorage.clear();
  });

  it('returns default settings when chrome.storage.local is empty', async () => {
    const settings = await getSettings();

    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(settings.features.privacyMode).toBe(false);
    expect(settings.features.darkMode).toBe(true);
    expect(settings.features.autoSolveCaptcha).toBe(true);
    expect(settings.features.autoSubmitLogin).toBe(true);
    expect(settings.features.rememberSemester).toBe(true);
    expect(settings.attendanceTargetPercent).toBe(75);
    expect(settings.isNinePointer).toBe(false);
    expect(settings.privacyPeek).toBe(false);
    expect(settings.renameCourseMaterialsByTopic).toBe(true);
  });

  it('toggles individual feature flags in chrome.storage.local without clobbering siblings', async () => {
    const keys: FeatureKey[] = [
      'darkMode',
      'quickBar',
      'logout',
      'privacyMode',
      'timetable',
      'attendanceCalc',
      'cgpaCalc',
      'autoStudentLogin',
      'autoSolveCaptcha',
      'autoSubmitLogin',
      'rememberSemester',
    ];

    await setFeatureEnabled('privacyMode', true);
    await setFeatureEnabled('quickBar', false);

    const settings = await getSettings();
    for (const key of keys) {
      if (key === 'privacyMode') {
        expect(settings.features[key]).toBe(true);
      } else if (key === 'quickBar') {
        expect(settings.features[key]).toBe(false);
      } else {
        expect(settings.features[key]).toBe(DEFAULT_SETTINGS.features[key]);
      }
    }
  });

  it('clamps attendanceTargetPercent to [1, 100] and falls back on non-finite input', async () => {
    const high = await updateSettings({ attendanceTargetPercent: 140 });
    expect(high.attendanceTargetPercent).toBe(100);

    const low = await updateSettings({ attendanceTargetPercent: 0 });
    expect(low.attendanceTargetPercent).toBe(1);

    const invalid = await updateSettings({ attendanceTargetPercent: Number.NaN });
    expect(invalid.attendanceTargetPercent).toBe(75);
  });

  it('notifies watchers when settings change', async () => {
    const listener = vi.fn();
    const unwatch = watchSettings(listener);

    await setFeatureEnabled('privacyMode', true);
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
    });
    expect(listener.mock.calls[0]?.[0].features.privacyMode).toBe(true);

    unwatch();
  });

  it('persists and retrieves cached timetable data', async () => {
    expect(await getCachedTimetable()).toBeNull();

    const payload: CachedTimetable = {
      semesterLabel: 'Fall Semester 2026-27',
      updatedAt: 1733660000000,
      slots: [
        {
          courseCode: 'CSE2001',
          courseTitle: 'Data Structures',
          courseType: 'THEORY',
          slot: 'A1',
          day: 'MON',
          startTime: '09:00',
          endTime: '09:50',
          venue: 'AB1-204',
          faculty: 'Dr. Test',
        },
      ],
    };

    await setCachedTimetable(payload);
    expect(await getCachedTimetable()).toEqual(payload);
  });

  it('persists and retrieves cached grade summary in chrome.storage.local', async () => {
    expect(await getCachedGradeSummary()).toBeNull();

    const summary: CachedGradeSummary = {
      cgpa: 7.53,
      creditsRegistered: 42,
      creditsEarned: 42,
      gradedCredits: 40,
      updatedAt: 1733660000000,
    };

    await setCachedGradeSummary(summary);
    expect(await getCachedGradeSummary()).toEqual(summary);

    await setCachedGradeSummary(null);
    expect(await getCachedGradeSummary()).toBeNull();
  });

  it('preserves all concurrent updateSettings patches without lost writes', async () => {
    await Promise.all([
      updateSettings({ attendanceTargetPercent: 80 }),
      updateSettings({ isNinePointer: true }),
      updateSettings({ privacyPeek: true }),
      updateSettings({ renameCourseMaterialsByTopic: false }),
      setFeatureEnabled('privacyMode', true),
    ]);

    const settings = await getSettings();
    expect(settings.attendanceTargetPercent).toBe(80);
    expect(settings.isNinePointer).toBe(true);
    expect(settings.privacyPeek).toBe(true);
    expect(settings.renameCourseMaterialsByTopic).toBe(false);
    expect(settings.features.privacyMode).toBe(true);
  });

  it('syncs and reads boolean early-paint mirrors safely even if localStorage throws', () => {
    syncEarlyPaintMirrors({ darkMode: false, privacyMode: true });
    expect(readEarlyPaintMirrors()).toEqual({ darkMode: false, privacyMode: true });

    const brokenStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    } as unknown as Storage;

    expect(() => syncEarlyPaintMirrors({ darkMode: true, privacyMode: false }, brokenStorage)).not.toThrow();
    expect(readEarlyPaintMirrors(brokenStorage)).toEqual({
      darkMode: DEFAULT_SETTINGS.features.darkMode,
      privacyMode: DEFAULT_SETTINGS.features.privacyMode,
    });
  });
});
