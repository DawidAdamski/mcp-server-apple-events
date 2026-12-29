import EventKit

/// A repeat rule, as the server reads and writes it.
struct RecurrenceRecord: Codable, Equatable {
  var frequency: String
  var interval: Int
  var daysOfWeek: [String]?
  var daysOfMonth: [Int]?
  var monthsOfYear: [Int]?
  var weeksOfYear: [Int]?
  var daysOfYear: [Int]?
  var setPositions: [Int]?
  var endDate: String?
  var occurrenceCount: Int?

  /// In the order of `EKWeekday`, which starts at 1 for Sunday.
  private static let weekdayNames = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  ]

  init(_ rule: EKRecurrenceRule) {
    frequency = Self.name(of: rule.frequency)
    interval = rule.interval
    daysOfWeek = rule.daysOfTheWeek?.map { Self.weekdayNames[$0.dayOfTheWeek.rawValue - 1] }
    daysOfMonth = rule.daysOfTheMonth?.map(\.intValue)
    monthsOfYear = rule.monthsOfTheYear?.map(\.intValue)
    weeksOfYear = rule.weeksOfTheYear?.map(\.intValue)
    daysOfYear = rule.daysOfTheYear?.map(\.intValue)
    setPositions = rule.setPositions?.map(\.intValue)
    endDate = rule.recurrenceEnd?.endDate
      .map { LocalTime.text($0, in: .current, withTime: false) }
    // EventKit reports 0 for a rule that ends on a date.
    occurrenceCount = (rule.recurrenceEnd?.occurrenceCount).flatMap { $0 > 0 ? $0 : nil }
  }

  private static func name(of frequency: EKRecurrenceFrequency) -> String {
    switch frequency {
    case .daily: "daily"
    case .weekly: "weekly"
    case .monthly: "monthly"
    case .yearly: "yearly"
    @unknown default: "unknown"
    }
  }
}

/// A repeat rule from the command line, checked before any change.
struct RecurrenceInput {
  private let frequency: EKRecurrenceFrequency
  private let interval: Int
  private let daysOfWeek: [Int]?
  private let daysOfMonth: [Int]?
  private let monthsOfYear: [Int]?
  private let end: End?

  private enum End {
    case lastDay(Date)
    case count(Int)
  }

  static let options: [Option] = [
    .recurrence, .recurrenceInterval, .recurrenceEnd, .recurrenceCount,
    .recurrenceDays, .recurrenceDaysOfMonth, .recurrenceMonths,
  ]

  /// `nil` when no option asks for a rule.
  init?(_ arguments: Arguments) throws {
    guard Self.options.contains(where: arguments.has) else { return nil }
    frequency = try Self.frequency(arguments.required(.recurrence))
    interval = try Self.positive(.recurrenceInterval, in: arguments) ?? 1
    daysOfWeek = try arguments.numbers(.recurrenceDays, in: 1...7)
    daysOfMonth = try arguments.numbers(.recurrenceDaysOfMonth, in: 1...31)
    monthsOfYear = try arguments.numbers(.recurrenceMonths, in: 1...12)
    end = try Self.end(arguments)

    // EventKit ignores a part that does not fit the frequency.
    guard daysOfWeek == nil || frequency != .daily else {
      throw HelperError.invalidInput("\(Option.recurrenceDays.flag) does not fit a daily rule.")
    }
    guard daysOfMonth == nil || frequency == .monthly else {
      throw HelperError.invalidInput(
        "\(Option.recurrenceDaysOfMonth.flag) needs a monthly rule.")
    }
    guard monthsOfYear == nil || frequency == .yearly else {
      throw HelperError.invalidInput("\(Option.recurrenceMonths.flag) needs a yearly rule.")
    }
  }

  private static func frequency(_ name: String) throws -> EKRecurrenceFrequency {
    switch name {
    case "daily": return .daily
    case "weekly": return .weekly
    case "monthly": return .monthly
    case "yearly": return .yearly
    default:
      throw HelperError.invalidInput(
        "\(Option.recurrence.flag) must be daily, weekly, monthly or yearly.")
    }
  }

  private static func positive(_ option: Option, in arguments: Arguments) throws -> Int? {
    guard let number: Int = try arguments.parsed(option) else { return nil }
    guard number >= 1 else {
      throw HelperError.invalidInput("\(option.flag) must be at least 1.")
    }
    return number
  }

  private static func end(_ arguments: Arguments) throws -> End? {
    try arguments.requireOnlyOne(of: .recurrenceEnd, .recurrenceCount)
    if let count = try positive(.recurrenceCount, in: arguments) { return .count(count) }
    guard let text = arguments[.recurrenceEnd] else { return nil }
    let day = try LocalTime(text)
    // The last second of the day, so that an occurrence on that day counts.
    guard !day.hasTime,
      let lastSecond = LocalTime.calendar(in: .current)
        .date(byAdding: DateComponents(day: 1, second: -1), to: day.date)
    else {
      throw HelperError.invalidInput("\(Option.recurrenceEnd.flag) must be a day, yyyy-MM-dd.")
    }
    return .lastDay(lastSecond)
  }

  /// A new object each time: EventKit ties a rule to the item that gets it.
  func makeRule() -> EKRecurrenceRule {
    let recurrenceEnd: EKRecurrenceEnd? =
      switch end {
      case .lastDay(let date): EKRecurrenceEnd(end: date)
      case .count(let count): EKRecurrenceEnd(occurrenceCount: count)
      case nil: nil
      }
    return EKRecurrenceRule(
      recurrenceWith: frequency,
      interval: interval,
      daysOfTheWeek: daysOfWeek?.compactMap(EKWeekday.init(rawValue:))
        .map { EKRecurrenceDayOfWeek($0) },
      daysOfTheMonth: daysOfMonth?.map(NSNumber.init(value:)),
      monthsOfTheYear: monthsOfYear?.map(NSNumber.init(value:)),
      weeksOfTheYear: nil,
      daysOfTheYear: nil,
      setPositions: nil,
      end: recurrenceEnd
    )
  }
}
