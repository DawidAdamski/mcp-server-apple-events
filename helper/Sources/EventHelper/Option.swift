/// Every option of every command. The raw value is the name after `--`.
enum Option: String, CaseIterable {
  case addAlarm = "add-alarm"
  case alarm
  case availability
  case calendar
  case clearAlarms = "clear-alarms"
  case clearLocation = "clear-location"
  case clearRecurrence = "clear-recurrence"
  case clearURL = "clear-url"
  case completed
  case due
  case end
  case id
  case includeCompleted = "include-completed"
  case json
  case latitude
  case list
  case location
  case longitude
  case name
  case notes
  case priority
  case proximity
  case radius
  case recurrence
  case recurrenceCount = "recurrence-count"
  case recurrenceDays = "recurrence-days"
  case recurrenceDaysOfMonth = "recurrence-days-of-month"
  case recurrenceEnd = "recurrence-end"
  case recurrenceInterval = "recurrence-interval"
  case recurrenceMonths = "recurrence-months"
  case span
  case start
  case timezone
  case title
  case url

  var flag: String { "--\(rawValue)" }

  /// Shown in the help. `nil` means that the option takes no value.
  var placeholder: String? {
    switch self {
    case .clearAlarms, .clearLocation, .clearRecurrence, .clearURL, .includeCompleted, .json: nil
    case .addAlarm, .alarm: "<minutes before, repeatable>"
    case .availability: "<busy|free|tentative|unavailable>"
    case .completed: "<true|false>"
    case .due, .end, .start: "<yyyy-MM-dd or \"yyyy-MM-dd HH:mm:ss\">"
    case .latitude, .longitude: "<degrees>"
    case .priority: "<0-9>"
    case .proximity: "<enter|leave>"
    case .radius: "<meters>"
    case .recurrence: "<daily|weekly|monthly|yearly>"
    case .recurrenceCount, .recurrenceInterval: "<number>"
    case .recurrenceDays: "<1-7, 1 is Sunday, comma-separated>"
    case .recurrenceDaysOfMonth: "<1-31, comma-separated>"
    case .recurrenceEnd: "<yyyy-MM-dd>"
    case .recurrenceMonths: "<1-12, comma-separated>"
    case .span: "<this|all>"
    case .timezone: "<IANA name>"
    case .calendar, .id, .list, .location, .name, .notes, .title, .url: "<text>"
    }
  }

  var isRepeatable: Bool { self == .alarm || self == .addAlarm }
}
