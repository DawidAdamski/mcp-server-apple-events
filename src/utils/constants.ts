/**
 * constants.ts
 * Centralized constants and configuration values to eliminate magic numbers
 */

/**
 * File system and path constants
 */
export const FILE_SYSTEM = {
  /** Maximum directory traversal depth when searching for project root */
  MAX_DIRECTORY_SEARCH_DEPTH: 10,

  /** Package.json filename for project root detection */
  PACKAGE_JSON_FILENAME: 'package.json',

  /** Swift binary filename — points at the vendored `event` CLI (FradSer/event). */
  SWIFT_BINARY_NAME: 'event',
} as const;

/**
 * Validation and security constants
 */
export const VALIDATION = {
  /** Maximum lengths for different text fields */
  MAX_TITLE_LENGTH: 200,
  MAX_NOTE_LENGTH: 20000,
  MAX_LIST_NAME_LENGTH: 100,
  MAX_SEARCH_LENGTH: 100,
  MAX_URL_LENGTH: 500,
  MAX_LOCATION_LENGTH: 200,
  MAX_ATTENDEES: 50,
  /**
   * Shape check for attendee addresses. Deliberately permissive on the local
   * part — the job is rejecting anything that plainly is not an address before
   * it reaches AppleScript interpolation, not full RFC 5322 validation.
   */
  ATTENDEE_EMAIL_PATTERN: /^[^\s@"\\]+@[^\s@"\\]+\.[^\s@"\\]+$/,
} as const;

/**
 * Size of a read. The result carries the records twice, as data and as text,
 * and Claude Code moves a result over 50,000 characters out of the model's view.
 */
export const RESPONSE = {
  DEFAULT_LIMIT: 50,
  MAX_LIMIT: 100,
  MAX_PAGE_BYTES: 20_000,
} as const;

/** `<milliseconds or none>:<record ID>` */
export const CURSOR_PATTERN = /^(none|-?\d+):(.+)$/s;

/** Stands in for notes that network mode cannot decrypt. */
export const NOTES_UNAVAILABLE = '[Encrypted data unavailable]';

/**
 * Names of the MCP tools
 */
export type ToolName =
  | 'reminders_read'
  | 'reminders_lists_read'
  | 'reminders_write'
  | 'reminders_lists_write'
  | 'reminders_subtasks_write'
  | 'reminders_delete'
  | 'reminders_lists_delete'
  | 'calendar_read'
  | 'calendar_calendars_read'
  | 'calendar_write'
  | 'calendar_delete'
  | 'calendar_invite';

/**
 * Time and date constants for consistent time-based logic
 */
export const TIME = {
  /** Working hours boundaries */
  WORKING_HOURS_START: 9,
  WORKING_HOURS_END: 18,

  /** Time of day boundaries for categorization */
  MORNING_START: 5,
  NOON: 12,
  AFTERNOON_END: 17,
  EVENING_START: 17,
  NIGHT_START: 21,

  /** Default time suggestions */
  LATER_TODAY_HOURS: 4,
  END_OF_WEEK_HOUR: 17,
  DEFAULT_MORNING_HOUR: 9,

  /** Day of week constants (0 = Sunday, 6 = Saturday) */
  SUNDAY: 0,
  FRIDAY: 5,
  SATURDAY: 6,
} as const;

/**
 * Error message templates
 */
export const MESSAGES = {
  ERROR: {
    UNKNOWN_TOOL: (name: string) => `Unknown tool: ${name}`,
    UNKNOWN_ACTION: (tool: string, action: string) =>
      `Unknown ${tool} action: ${action}`,
  },
} as const;
