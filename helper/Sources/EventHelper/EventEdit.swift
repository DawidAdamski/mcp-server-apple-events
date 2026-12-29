import EventKit

/// The fields to write on an event, checked before any change.
struct EventEdit {
  static let createOptions: [Option] = [
    .title, .start, .end, .calendar, .notes, .location, .timezone, .url, .availability, .alarm,
  ]

  static let updateOptions: [Option] = [
    .id, .title, .start, .end, .notes, .location, .timezone, .url, .clearURL, .availability,
    .alarm, .addAlarm, .clearAlarms,
  ]

  struct Times: Equatable {
    var start: Date
    var end: Date
    var isAllDay: Bool
  }

  private let title: String?
  private let notes: String?
  private let location: String?
  private let url: URL?
  private let clearsURL: Bool
  private let timeZone: TimeZone?
  private let availability: (value: EKEventAvailability, mask: EKCalendarEventAvailabilityMask)?
  private let alarms: AlarmChange?
  private let start: String?
  private let end: String?

  init(_ arguments: Arguments) throws {
    try arguments.requireOnlyOne(of: .url, .clearURL)
    title = arguments[.title]
    notes = arguments[.notes]
    location = arguments[.location]
    url = try arguments[.url].map(Self.url)
    clearsURL = arguments.has(.clearURL)
    timeZone = try arguments[.timezone].map(Self.timeZone)
    availability = try arguments[.availability].map(Self.availability)
    alarms = try AlarmChange(arguments)
    // Read later: their time zone can come from the stored event.
    start = arguments[.start]
    end = arguments[.end]
  }

  private static func url(_ text: String) throws -> URL {
    if let url = URL(string: text) {
      switch url.scheme?.lowercased() {
      case "http", "https": if url.host?.isEmpty == false { return url }
      case "mailto": if !url.path.isEmpty { return url }
      default: break
      }
    }
    throw HelperError.invalidInput("--url must be a full http, https or mailto address.")
  }

  private static func timeZone(_ name: String) throws -> TimeZone {
    guard let zone = TimeZone(identifier: name) else {
      throw HelperError.invalidInput("Unknown IANA timezone '\(name)'")
    }
    return zone
  }

  private static func availability(
    _ name: String
  ) throws -> (EKEventAvailability, EKCalendarEventAvailabilityMask) {
    switch name {
    case "busy": return (.busy, .busy)
    case "free": return (.free, .free)
    case "tentative": return (.tentative, .tentative)
    case "unavailable": return (.unavailable, .unavailable)
    default:
      throw HelperError.invalidInput(
        "--availability must be busy, free, tentative or unavailable.")
    }
  }

  /// The times after the change. A new event has no `event` to fall back on.
  func times(changing event: EKEvent?) throws -> Times {
    let zone = timeZone ?? event?.timeZone ?? .current
    let newStart = try start.map { try LocalTime($0, in: zone) }
    let newEnd = try end.map { try LocalTime($0, in: zone) }
    if let newStart, let newEnd, newStart.hasTime != newEnd.hasTime {
      throw HelperError.invalidInput("--start and --end must both have a time, or neither.")
    }
    guard let startDate = newStart?.date ?? event?.startDate,
      let endDate = newEnd?.date ?? event?.endDate
    else {
      throw HelperError.usage("--start and --end are required.")
    }
    guard startDate <= endDate else {
      throw HelperError.invalidInput("The end must not be before the start.")
    }
    let isAllDay = (newStart ?? newEnd).map { !$0.hasTime } ?? event?.isAllDay ?? false
    guard !isAllDay || timeZone == nil else {
      throw HelperError.invalidInput("--timezone needs an event with a time.")
    }
    return Times(start: startDate, end: endDate, isAllDay: isAllDay)
  }

  func apply(to event: EKEvent, times: Times) throws {
    applyTimes(times, to: event)
    if let title { event.title = title }
    if let notes { event.notes = notes }
    if let location { event.location = location }
    if clearsURL {
      event.url = nil
    } else if let url {
      event.url = url
    }
    try applyAvailability(to: event)
    applyAlarms(to: event)
  }

  /// The time zone comes before the dates. EventKit moves an all-day event to
  /// midnight in its time zone, which can be on another day.
  private func applyTimes(_ times: Times, to event: EKEvent) {
    if times.isAllDay {
      event.timeZone = nil
    } else if let timeZone {
      event.timeZone = timeZone
    }
    guard start != nil || end != nil else { return }
    event.isAllDay = times.isAllDay
    event.startDate = times.start
    event.endDate = times.end
  }

  /// Reads the calendar of the event, which must be set before.
  private func applyAvailability(to event: EKEvent) throws {
    guard let availability else { return }
    guard event.calendar?.supportedEventAvailabilities.contains(availability.mask) == true else {
      throw HelperError.invalidInput(
        "The calendar of the event does not support this availability.")
    }
    event.availability = availability.value
  }

  private func applyAlarms(to event: EKEvent) {
    guard let alarms else { return }
    if case .replace = alarms { event.removeAlarms { _ in true } }
    event.addAlarms(minutesBefore: alarms.minutes)
  }
}
