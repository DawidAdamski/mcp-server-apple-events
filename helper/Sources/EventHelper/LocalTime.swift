import Foundation

/// Dates as the server writes them: `yyyy-MM-dd`, or `yyyy-MM-dd HH:mm:ss` in
/// the local time of a time zone.
///
/// Always Gregorian. The calendar of the user's system can count other years.
struct LocalTime: Equatable {
  let date: Date
  /// False for a bare date, which means an all-day item.
  let hasTime: Bool

  /// A bare date is always read in the current time zone, as EventKit expects.
  init(_ text: String, in timeZone: TimeZone = .current) throws {
    let pattern =
      /([0-9]{4})-([0-9]{2})-([0-9]{2})(?: ([0-9]{2}):([0-9]{2}):([0-9]{2}))?/
    guard let match = text.wholeMatch(of: pattern)?.output else {
      throw HelperError.invalidInput(
        "Write dates as yyyy-MM-dd or \"yyyy-MM-dd HH:mm:ss\".")
    }
    let hasTime = match.4 != nil
    let zone = hasTime ? timeZone : .current
    let components = DateComponents(
      year: Int(match.1), month: Int(match.2), day: Int(match.3),
      hour: match.4.flatMap { Int($0) }, minute: match.5.flatMap { Int($0) },
      second: match.6.flatMap { Int($0) })
    // Foundation moves an impossible date, such as February 30, to a real one.
    guard let date = Self.calendar(in: zone).date(from: components),
      Self.text(date, in: zone, withTime: hasTime) == text
    else {
      throw HelperError.invalidInput("The date \(text) does not exist in \(zone.identifier).")
    }
    guard (1900...2100).contains(components.year ?? 0) else {
      throw HelperError.invalidInput("The year must be from 1900 to 2100.")
    }
    self.date = date
    self.hasTime = hasTime
  }

  static func calendar(in timeZone: TimeZone) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return calendar
  }

  static func text(_ date: Date, in timeZone: TimeZone, withTime: Bool) -> String {
    let parts = calendar(in: timeZone)
      .dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
    let day = dayText(parts)
    guard withTime else { return day }
    return day
      + String(format: " %02d:%02d:%02d", parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0)
  }

  static func dayText(_ parts: DateComponents) -> String {
    String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  /// UTC with milliseconds, for moments such as the creation date.
  static func utcText(_ date: Date) -> String {
    utcFormatter.string(from: date)
  }

  // `Date.ISO8601FormatStyle` rounds down and can show a millisecond less.
  // Safe to share: Apple documents this class as thread-safe, and nothing
  // changes it after this line.
  private nonisolated(unsafe) static let utcFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
  }()
}

// MARK: - Reminder dates

extension LocalTime {
  /// Without an hour, EventKit shows the reminder as all-day.
  var reminderComponents: DateComponents {
    guard hasTime else {
      return Self.calendar(in: .current).dateComponents([.year, .month, .day], from: date)
    }
    var parts = Self.calendar(in: .current)
      .dateComponents([.year, .month, .day, .hour, .minute], from: date)
    parts.timeZone = .current
    return parts
  }

  static func text(ofReminder parts: DateComponents) -> String? {
    guard parts.hour != nil else { return dayText(parts) }
    // A reminder from another time zone is shown in the local time.
    return calendar(in: parts.timeZone ?? .current).date(from: parts)
      .map { text($0, in: .current, withTime: true) }
  }
}
