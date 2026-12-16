export type FeatureKey =
  | 'darkMode'
  | 'quickBar'
  | 'logout'
  | 'privacyMode'
  | 'timetable'
  | 'attendanceCalc'
  | 'cgpaCalc'
  | 'autoStudentLogin'
  | 'autoSolveCaptcha'
  | 'autoSubmitLogin'
  | 'rememberSemester';

export type FeatureFlags = Record<FeatureKey, boolean>;

export type TimetableDay = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN';

export type CourseKind = 'THEORY' | 'LAB' | 'PROJECT' | 'OTHER';

export interface TimetableSlot {
  courseCode: string;
  courseTitle: string;
  courseType: CourseKind;
  slot: string;
  day: TimetableDay;
  startTime: string;
  endTime: string;
  venue: string;
  faculty: string;
}

export interface CachedCourseSummary {
  courseCode: string;
  courseTitle: string;
  courseType: CourseKind;
  credits: number;
  slot: string;
  venue: string;
  faculty: string;
}

export interface CachedTimetable {
  semesterLabel: string | null;
  activeSemesterId?: string;
  updatedAt: number;
  slots: TimetableSlot[];
  courses?: CachedCourseSummary[];
}

export interface CachedGradeSummary {
  cgpa: number;
  creditsRegistered: number;
  creditsEarned: number;
  gradedCredits: number;
  updatedAt: number;
}

export interface ExtensionSettings {
  features: FeatureFlags;
  attendanceTargetPercent: number;
  isNinePointer: boolean;
  privacyPeek: boolean;
  privacyMaskIdentity: boolean;
  showNativeTimetable: boolean;
  renameCourseMaterialsByTopic: boolean;
}

export interface SettingsPatch {
  features?: Partial<FeatureFlags>;
  attendanceTargetPercent?: number;
  isNinePointer?: boolean;
  privacyPeek?: boolean;
  privacyMaskIdentity?: boolean;
  showNativeTimetable?: boolean;
  renameCourseMaterialsByTopic?: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  features: {
    darkMode: true,
    quickBar: true,
    logout: true,
    privacyMode: false,
    timetable: true,
    attendanceCalc: true,
    cgpaCalc: true,
    autoStudentLogin: true,
    autoSolveCaptcha: true,
    autoSubmitLogin: true,
    rememberSemester: true,
  },
  attendanceTargetPercent: 75,
  isNinePointer: false,
  privacyPeek: false,
  privacyMaskIdentity: false,
  showNativeTimetable: false,
  renameCourseMaterialsByTopic: true,
};

/** Clamp an attendance percentage target to integer/finite [1, 100], falling back to default 75. */
export function clampAttendanceTarget(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SETTINGS.attendanceTargetPercent;
  }
  return Math.min(100, Math.max(1, value));
}

/** Merge a partial or persisted settings value safely with defaults. */
export function normalizeSettings(raw?: SettingsPatch | null): ExtensionSettings {
  const features: FeatureFlags = {
    ...DEFAULT_SETTINGS.features,
    ...(raw?.features ?? {}),
  };

  return {
    features,
    attendanceTargetPercent:
      raw?.attendanceTargetPercent === undefined
        ? DEFAULT_SETTINGS.attendanceTargetPercent
        : clampAttendanceTarget(raw.attendanceTargetPercent),
    isNinePointer: raw?.isNinePointer ?? DEFAULT_SETTINGS.isNinePointer,
    privacyPeek: raw?.privacyPeek ?? DEFAULT_SETTINGS.privacyPeek,
    privacyMaskIdentity: raw?.privacyMaskIdentity ?? DEFAULT_SETTINGS.privacyMaskIdentity,
    showNativeTimetable: raw?.showNativeTimetable ?? DEFAULT_SETTINGS.showNativeTimetable,
    renameCourseMaterialsByTopic:
      raw?.renameCourseMaterialsByTopic ?? DEFAULT_SETTINGS.renameCourseMaterialsByTopic,
  };
}
