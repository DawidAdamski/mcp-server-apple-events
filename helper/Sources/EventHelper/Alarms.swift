import CoreLocation
import EventKit

struct LocationRecord: Codable, Equatable {
  var title: String
  var latitude: Double
  var longitude: Double
  var radius: Double
  var proximity: String

  static let defaultRadius = 100.0

  static let options: [Option] = [.location, .latitude, .longitude, .radius, .proximity]

  /// `nil` for an alarm that does not wait for a place.
  init?(_ alarm: EKAlarm) {
    guard let place = alarm.structuredLocation, let point = place.geoLocation?.coordinate,
      alarm.proximity != .none
    else { return nil }
    title = place.title ?? "Location"
    latitude = point.latitude
    longitude = point.longitude
    radius = place.radius > 0 ? place.radius : Self.defaultRadius
    proximity = alarm.proximity == .leave ? "leave" : "enter"
  }

  /// `nil` when no option asks for a place.
  init?(_ arguments: Arguments) throws {
    guard Self.options.contains(where: arguments.has) else { return nil }
    guard let title = arguments[.location],
      let latitude: Double = try arguments.parsed(.latitude),
      let longitude: Double = try arguments.parsed(.longitude)
    else {
      throw HelperError.invalidInput(
        "A location alarm needs --location, --latitude and --longitude together.")
    }
    guard (-90...90).contains(latitude), (-180...180).contains(longitude) else {
      throw HelperError.invalidInput(
        "--latitude must be from -90 to 90, and --longitude from -180 to 180.")
    }
    let radius: Double = try arguments.parsed(.radius) ?? Self.defaultRadius
    let proximity = arguments[.proximity] ?? "enter"
    guard radius > 0, radius.isFinite, ["enter", "leave"].contains(proximity) else {
      throw HelperError.invalidInput(
        "--radius must be greater than 0, and --proximity must be enter or leave.")
    }
    self.title = title
    self.latitude = latitude
    self.longitude = longitude
    self.radius = radius
    self.proximity = proximity
  }

  func makeAlarm() -> EKAlarm {
    let place = EKStructuredLocation(title: title)
    place.geoLocation = CLLocation(latitude: latitude, longitude: longitude)
    place.radius = radius
    let alarm = EKAlarm()
    alarm.structuredLocation = place
    alarm.proximity = proximity == "leave" ? .leave : .enter
    return alarm
  }
}

struct AlarmRecord: Codable, Equatable {
  /// Seconds from the due or start time. Negative means before.
  var relativeOffset: Double?
  var absoluteDate: String?
  var locationTrigger: LocationRecord?
  var alarmType: String?

  init(_ alarm: EKAlarm) {
    alarmType = Self.name(of: alarm.type)
    locationTrigger = LocationRecord(alarm)
    guard locationTrigger == nil else { return }
    absoluteDate = alarm.absoluteDate.map(LocalTime.utcText)
    if absoluteDate == nil { relativeOffset = alarm.relativeOffset }
  }

  private static func name(of type: EKAlarmType) -> String? {
    switch type {
    case .display: "display"
    case .audio: "audio"
    case .procedure: "procedure"
    case .email: "email"
    @unknown default: nil
    }
  }
}

/// A change to the alarms that ring some minutes before an item.
enum AlarmChange: Equatable {
  /// An empty list removes them all.
  case replace([Int])
  case add([Int])

  static let options: [Option] = [.alarm, .addAlarm, .clearAlarms]

  /// `nil` when no option changes the alarms.
  init?(_ arguments: Arguments) throws {
    try arguments.requireOnlyOne(of: .alarm, .addAlarm, .clearAlarms)
    if arguments.has(.clearAlarms) {
      self = .replace([])
    } else if let minutes = try arguments.minutes(.alarm) {
      self = .replace(minutes)
    } else if let minutes = try arguments.minutes(.addAlarm) {
      self = .add(minutes)
    } else {
      return nil
    }
  }

  var minutes: [Int] {
    switch self {
    case .replace(let minutes), .add(let minutes): minutes
    }
  }
}

extension EKCalendarItem {
  func removeAlarms(where shouldRemove: (EKAlarm) -> Bool) {
    for alarm in (alarms ?? []).filter(shouldRemove) { removeAlarm(alarm) }
  }

  /// Skips a time at which the item already has an alarm.
  func addAlarms(minutesBefore: [Int]) {
    // An alarm at a fixed date also reports the offset 0, so leave it out.
    var offsets = Set(
      (alarms ?? [])
        .filter { $0.structuredLocation == nil && $0.absoluteDate == nil }
        .map(\.relativeOffset))
    for minutes in minutesBefore {
      let offset = -Double(minutes) * 60
      if offsets.insert(offset).inserted { addAlarm(EKAlarm(relativeOffset: offset)) }
    }
  }
}
