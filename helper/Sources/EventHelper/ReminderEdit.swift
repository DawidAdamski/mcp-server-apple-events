import EventKit

/// The fields to write on a reminder, checked before any change.
struct ReminderEdit {
  /// `keep` leaves the field of an existing reminder as it is.
  enum Change<Value> {
    case keep
    case clear
    case set(Value)
  }

  static let createOptions: [Option] =
    [.title, .list, .notes, .url, .due, .priority, .alarm]
    + LocationRecord.options + RecurrenceInput.options

  static let updateOptions: [Option] =
    [.id] + createOptions
    + [.start, .completed, .addAlarm, .clearAlarms, .clearLocation, .clearRecurrence]

  private let title: String?
  private let notes: String?
  private let url: URL?
  private let due: LocalTime?
  private let start: LocalTime?
  private let priority: Int?
  private let isCompleted: Bool?
  private let location: Change<LocationRecord>
  private let recurrence: Change<RecurrenceInput>
  private let alarms: AlarmChange?

  init(_ arguments: Arguments) throws {
    title = arguments[.title]
    notes = arguments[.notes]
    url = try arguments[.url].map(Self.url)
    due = try arguments[.due].map { try LocalTime($0) }
    start = try arguments[.start].map { try LocalTime($0) }
    priority = try arguments.parsed(.priority)
    isCompleted = try arguments.parsed(.completed)
    location = try Self.change(LocationRecord(arguments), .clearLocation, in: arguments)
    recurrence = try Self.change(RecurrenceInput(arguments), .clearRecurrence, in: arguments)
    alarms = try AlarmChange(arguments)
    guard (0...9).contains(priority ?? 0) else {
      throw HelperError.invalidInput("--priority must be from 0 to 9.")
    }
  }

  private static func url(_ text: String) throws -> URL {
    guard let url = URL(string: text) else {
      throw HelperError.invalidInput("--url is not a valid URL.")
    }
    return url
  }

  private static func change<Value>(
    _ value: Value?, _ clear: Option, in arguments: Arguments
  ) throws -> Change<Value> {
    guard let value else { return arguments.has(clear) ? .clear : .keep }
    guard !arguments.has(clear) else {
      throw HelperError.invalidInput("\(clear.flag) cannot be used with a new value.")
    }
    return .set(value)
  }

  func apply(to reminder: EKReminder) throws {
    if let title { reminder.title = title }
    if let notes { reminder.notes = notes.isEmpty ? nil : notes }
    if let url { reminder.url = url }
    if let due { reminder.dueDateComponents = due.reminderComponents }
    try applyStart(to: reminder)
    if let priority { reminder.priority = priority }
    if let isCompleted { reminder.isCompleted = isCompleted }
    applyLocation(to: reminder)
    // Both depend on the due date, so they come after it.
    try applyRecurrence(to: reminder)
    try applyAlarms(to: reminder)
  }

  /// EventKit makes the due date all-day when the start is, and the reverse.
  /// That would silently drop the time of the due date.
  private func applyStart(to reminder: EKReminder) throws {
    guard let start else { return }
    if let due = reminder.dueDateComponents, (due.hour != nil) != start.hasTime {
      throw HelperError.invalidInput("--start and --due must both have a time, or neither.")
    }
    reminder.startDateComponents = start.reminderComponents
  }

  private func applyLocation(to reminder: EKReminder) {
    if case .keep = location { return }
    reminder.removeAlarms { $0.structuredLocation != nil }
    if case .set(let place) = location { reminder.addAlarm(place.makeAlarm()) }
  }

  private func applyRecurrence(to reminder: EKReminder) throws {
    switch recurrence {
    case .keep: return
    case .clear: reminder.recurrenceRules = nil
    case .set(let rule):
      guard reminder.dueDateComponents != nil else {
        throw HelperError.invalidInput("A repeat rule needs a due date. Set --due as well.")
      }
      reminder.recurrenceRules = [rule.makeRule()]
    }
  }

  private func applyAlarms(to reminder: EKReminder) throws {
    guard let alarms else { return }
    guard alarms.minutes.isEmpty || reminder.dueDateComponents?.hour != nil else {
      throw HelperError.invalidInput(
        "An alarm needs a due date with a time. Set --due \"yyyy-MM-dd HH:mm:ss\" as well.")
    }
    if case .replace = alarms { reminder.removeAlarms { $0.structuredLocation == nil } }
    reminder.addAlarms(minutesBefore: alarms.minutes)
  }
}
