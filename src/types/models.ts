import { StudySubjectId } from '../data/ncertCatalog';

export type TaskBucket = 'today' | 'tomorrow' | 'later';

export function formatTaskBucketLabel(bucket: TaskBucket): string {
  if (bucket === 'today') return 'Today';
  if (bucket === 'tomorrow') return 'Tomorrow';
  return 'Later';
}

export type CategoryColorToken =
  | 'blue'
  | 'green'
  | 'amber'
  | 'teal'
  | 'coral'
  | 'cyan'
  | 'slate';

export interface CategoryConfig {
  id: string;
  name: string;
  colorToken: CategoryColorToken;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_REVISION_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_REVISION_COVERAGE_THRESHOLD = 35;

export const GEMINI_MODEL_PRESETS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Default)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
] as const;

export const DEFAULT_CATEGORIES: CategoryConfig[] = [
  { id: 'cat-work', name: 'Work', colorToken: 'blue' },
  { id: 'cat-personal', name: 'Personal', colorToken: 'teal' },
  { id: 'cat-health', name: 'Health', colorToken: 'green' },
  { id: 'cat-learning', name: 'Learning', colorToken: 'amber' },
  { id: 'cat-doubts', name: 'Doubts', colorToken: 'coral' },
  { id: 'cat-mistakes', name: 'Mistakes', colorToken: 'coral' },
  { id: 'cat-home', name: 'Home', colorToken: 'slate' },
  { id: 'cat-social', name: 'Social', colorToken: 'cyan' },
];

export type RevisionConfidence = 'shaky' | 'okay' | 'solid';
export type RevisionBudgetPreset = 'light' | 'standard' | 'deep';
export type RevisionActionMode =
  | 'formula_recall'
  | 'ncert_trap'
  | 'mistake_patch'
  | 'active_recall'
  | 'pyq_sprint'
  | 'doubt_clear';

export const REVISION_ACTION_MODES: RevisionActionMode[] = [
  'formula_recall',
  'ncert_trap',
  'mistake_patch',
  'active_recall',
  'pyq_sprint',
  'doubt_clear',
];

export const REVISION_ACTION_MODE_META: Record<
  RevisionActionMode,
  { label: string; colorToken: CategoryColorToken }
> = {
  formula_recall: { label: 'Formula Recall', colorToken: 'blue' },
  ncert_trap: { label: 'NCERT Trap', colorToken: 'teal' },
  mistake_patch: { label: 'Mistake Patch', colorToken: 'coral' },
  active_recall: { label: 'Active Recall', colorToken: 'green' },
  pyq_sprint: { label: 'PYQ Sprint', colorToken: 'amber' },
  doubt_clear: { label: 'Doubt Clear', colorToken: 'cyan' },
};

export const REVISION_BUDGET_META: Record<
  RevisionBudgetPreset,
  { label: string; shortLabel: string; targetMinutes: number }
> = {
  light: { label: 'Light · 30m', shortLabel: '30m', targetMinutes: 30 },
  standard: { label: 'Standard · 60m', shortLabel: '60m', targetMinutes: 60 },
  deep: { label: 'Deep · 90m', shortLabel: '90m', targetMinutes: 90 },
};

export function isValidRevisionConfidence(value: unknown): value is RevisionConfidence {
  return value === 'shaky' || value === 'okay' || value === 'solid';
}

export function isValidRevisionBudgetPreset(value: unknown): value is RevisionBudgetPreset {
  return value === 'light' || value === 'standard' || value === 'deep';
}

export function isValidRevisionActionMode(value: unknown): value is RevisionActionMode {
  return (
    value === 'formula_recall' ||
    value === 'ncert_trap' ||
    value === 'mistake_patch' ||
    value === 'active_recall' ||
    value === 'pyq_sprint' ||
    value === 'doubt_clear'
  );
}

export interface RevisionChecklistItem {
  id: string;
  subjectId: StudySubjectId;
  chapterId: string;
  title: string;
  directive: string;
  mode: RevisionActionMode;
  estimatedMinutes: number;
  reasonTag: string;
  priority: 'high' | 'medium' | 'low';
  completed: boolean;
  completedAt?: number | null;
  confidence?: RevisionConfidence;
  snoozedUntilDateKey?: string | null;
  linkedTaskId?: string | null;
}

export interface DailyRevisionPlan {
  dateKey: string;
  budget: RevisionBudgetPreset;
  modelUsed: string;
  generatedAt: number;
  coachNote?: string;
  items: RevisionChecklistItem[];
  updatedAt: number;
}

export interface StudySettings {
  showArchivedNcert: boolean;
  pyqYearStart: number;
  pyqYearEnd: number;
  revisionModel?: string;
  revisionCoverageThreshold?: number;
  targetExamDateKey?: string;
  targetExamLabel?: string;
}

export const DEFAULT_STUDY_SETTINGS: StudySettings = {
  showArchivedNcert: false,
  pyqYearStart: 2013,
  pyqYearEnd: 2026,
  revisionModel: DEFAULT_REVISION_GEMINI_MODEL,
  revisionCoverageThreshold: DEFAULT_REVISION_COVERAGE_THRESHOLD,
};

export interface UserPreferences {
  geminiApiKey: string;
  geminiModel: string;
  categories: CategoryConfig[];
  studySettings?: StudySettings;
  updatedAt: number;
}

export interface TaskItem {
  id: string;
  title: string;
  bucket: TaskBucket;
  /** Local YYYY-MM-DD date when a 'tomorrow' task is scheduled to roll into 'today'. */
  scheduledForDateKey?: string;
  completed: boolean;
  completedAt: number | null;
  completedDateKey: string | null;
  linkedLogEntryId: string | null;
  category?: string;
  subjectId?: StudySubjectId;
  chapterId?: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export type LogEntrySource = 'brain_dump' | 'task_checkoff' | 'manual';

export interface LogEntry {
  id: string;
  dateKey: string; // Local YYYY-MM-DD
  title: string;
  category: string;
  subjectId?: StudySubjectId;
  chapterId?: string;
  isRevision?: boolean;
  revisionConfidence?: RevisionConfidence;
  source: LogEntrySource;
  linkedTaskId: string | null;
  rawDumpId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChapterStudyState {
  chapterId: string;
  subjectId: StudySubjectId;
  coveragePercent: number;
  coverageSource: 'ai' | 'manual';
  aiSummary?: string;
  lastEvaluatedAt?: number;
  completedPyqYears: number[];
  mistakesSummaryAi?: string;
  mistakesSummaryUpdatedAt?: number;
  mistakesSummaryCount?: number;
  doubtsSummaryAi?: string;
  doubtsSummaryUpdatedAt?: number;
  doubtsSummaryCount?: number;
  revisionEnrolled?: boolean;
  revisionCount?: number;
  lastRevisedDateKey?: string;
  nextDueDateKey?: string;
  revisionIntervalDays?: number;
  lastConfidence?: RevisionConfidence;
  updatedAt: number;
}

export type DoubtStatus = 'open' | 'resolved';
export type DoubtSource = 'manual' | 'photo_ocr' | 'brain_dump';

export interface DoubtItem {
  id: string;
  subjectId: StudySubjectId;
  chapterId: string;
  title: string;
  questionText: string;
  imageDataUrl?: string | null;
  pyqYear?: number | null;
  status: DoubtStatus;
  resolutionNote: string;
  aiExplanation?: string;
  source: DoubtSource;
  createdAt: number;
  updatedAt: number;
}

export type MistakeType = 'conceptual' | 'silly' | 'formula' | 'misread' | 'ncert_trap';
export type MistakeStatus = 'active' | 'fixed';
export type MistakeSource = 'manual' | 'brain_dump' | 'from_doubt' | 'gemini_quick';

export const MISTAKE_TYPES: MistakeType[] = [
  'conceptual',
  'silly',
  'formula',
  'misread',
  'ncert_trap',
];

export const MISTAKE_TYPE_META: Record<
  MistakeType,
  { label: string; shortLabel: string; colorToken: CategoryColorToken }
> = {
  conceptual: { label: 'Conceptual Gap', shortLabel: 'Conceptual', colorToken: 'coral' },
  silly: { label: 'Silly / Calculation', shortLabel: 'Silly', colorToken: 'amber' },
  formula: { label: 'Formula / Memory', shortLabel: 'Formula', colorToken: 'blue' },
  misread: { label: 'Misread Question', shortLabel: 'Misread', colorToken: 'cyan' },
  ncert_trap: { label: 'NCERT Fact / Trap', shortLabel: 'NCERT Trap', colorToken: 'teal' },
};

export function isValidMistakeType(value: unknown): value is MistakeType {
  return (
    value === 'conceptual' ||
    value === 'silly' ||
    value === 'formula' ||
    value === 'misread' ||
    value === 'ncert_trap'
  );
}

export interface MistakeItem {
  id: string;
  subjectId: StudySubjectId;
  chapterId: string;
  title: string;
  mistakeText: string;
  correctionNote: string;
  mistakeType: MistakeType;
  sourceLabel?: string;
  status: MistakeStatus;
  repeatCount: number;
  lastRepeatedAt?: number;
  linkedDoubtId?: string;
  source: MistakeSource;
  createdAt: number;
  updatedAt: number;
}

export interface SuggestedTaskItem {
  id: string;
  title: string;
  suggestedBucket: TaskBucket;
  category: string;
  subjectId?: StudySubjectId;
  chapterId?: string;
}

export interface MatchedOpenTaskItem {
  id: string;
  taskId: string;
  taskTitle: string;
  activityTitle: string;
  category: string;
  linkedLogEntryId: string;
}

export interface PendingSuggestions {
  dateKey: string;
  unfinishedTasks: SuggestedTaskItem[];
  matchedTasks: MatchedOpenTaskItem[];
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export type VaultResourceType = 'image' | 'pdf' | 'link' | 'markdown';
export type VaultResourceTag =
  | 'trends'
  | 'volatile_facts'
  | 'formulas'
  | 'ncert_pdf'
  | 'short_notes';
export type VaultSyncState = 'cloud' | 'local_only';

export const VAULT_RESOURCE_TAGS: VaultResourceTag[] = [
  'trends',
  'volatile_facts',
  'formulas',
  'ncert_pdf',
  'short_notes',
];

export const VAULT_RESOURCE_TAG_META: Record<
  VaultResourceTag,
  { label: string; shortLabel: string; colorToken: CategoryColorToken }
> = {
  trends: { label: 'Trends', shortLabel: 'Trends', colorToken: 'amber' },
  volatile_facts: { label: 'Volatile Facts', shortLabel: 'Volatile Facts', colorToken: 'coral' },
  formulas: { label: 'Formulas', shortLabel: 'Formulas', colorToken: 'blue' },
  ncert_pdf: { label: 'NCERT PDF', shortLabel: 'NCERT PDF', colorToken: 'green' },
  short_notes: { label: 'Short Notes', shortLabel: 'Short Notes', colorToken: 'teal' },
};

export function isValidVaultResourceTag(value: unknown): value is VaultResourceTag {
  return (
    value === 'trends' ||
    value === 'volatile_facts' ||
    value === 'formulas' ||
    value === 'ncert_pdf' ||
    value === 'short_notes'
  );
}

export function isValidVaultResourceType(value: unknown): value is VaultResourceType {
  return value === 'image' || value === 'pdf' || value === 'link' || value === 'markdown';
}

export interface VaultResource {
  id: string;
  subjectId: StudySubjectId;
  chapterId: string;
  title: string;
  resourceType: VaultResourceType;
  tag: VaultResourceTag;
  note?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  externalUrl?: string;
  markdownContent?: string;
  inlineDataUrl?: string | null;
  syncState: VaultSyncState;
  createdAt: number;
  updatedAt: number;
}

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type HabitScheduleType = 'daily' | 'weekdays';

export const HABIT_COLOR_TOKENS: CategoryColorToken[] = [
  'blue',
  'green',
  'amber',
  'teal',
  'coral',
  'cyan',
];

export function isValidHabitColorToken(value: unknown): value is CategoryColorToken {
  return (
    value === 'blue' ||
    value === 'green' ||
    value === 'amber' ||
    value === 'teal' ||
    value === 'coral' ||
    value === 'cyan'
  );
}

export const CALENDAR_WEEK_DAYS: Array<{ day: WeekdayIndex; short: string; letter: string }> = [
  { day: 1, short: 'Mon', letter: 'M' },
  { day: 2, short: 'Tue', letter: 'T' },
  { day: 3, short: 'Wed', letter: 'W' },
  { day: 4, short: 'Thu', letter: 'T' },
  { day: 5, short: 'Fri', letter: 'F' },
  { day: 6, short: 'Sat', letter: 'S' },
  { day: 0, short: 'Sun', letter: 'S' },
];

export interface HabitItem {
  id: string;
  title: string;
  colorToken: CategoryColorToken;
  scheduleType: HabitScheduleType;
  weekdays: WeekdayIndex[];
  completedDateKeys: string[];
  archived?: boolean;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface StrikeExportPayload {
  version: 1 | 2 | 3 | 4 | 5;
  exportedAt: string;
  app: 'Strike';
  tasks: TaskItem[];
  logs: LogEntry[];
  categories: CategoryConfig[];
  chapterProgress?: Record<string, ChapterStudyState>;
  doubts?: DoubtItem[];
  mistakes?: MistakeItem[];
  studySettings?: StudySettings;
  revisionPlans?: Record<string, DailyRevisionPlan>;
  vaultResources?: VaultResource[];
  habits?: HabitItem[];
}

export type ActiveTab = 'plan' | 'today' | 'study' | 'history' | 'settings';

