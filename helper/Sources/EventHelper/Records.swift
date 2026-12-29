import EventKit

struct ReminderRecord: Codable {
  var id: String
  var title: String
  var isCompleted: Bool
  var list: String
  var notes: String?
  var url: String?
  var location: String?
  var timeZone: String?
  var dueDate: String?
  var startDate: String?
  var completionDate: String?
  var creationDate: String?
  var lastModifiedDate: String?
  var externalId: String?
  var priority: Int
  var alarms: [AlarmRecord]?
  var recurrenceRules: [RecurrenceRecord]?
  var locationTrigger: LocationRecord?

  init(_ reminder: EKReminder) {
    id = reminder.calendarItemIdentifier
    title = reminder.title ?? ""
    isCompleted = reminder.isCompleted
    list = reminder.calendar?.title ?? "Unknown"
    notes = reminder.notes
    url = reminder.url?.absoluteString
    location = reminder.location
    timeZone = reminder.timeZone?.identifier
    dueDate = reminder.dueDateComponents.flatMap(LocalTime.text(ofReminder:))
    startDate = reminder.startDateComponents.flatMap(LocalTime.text(ofReminder:))
    completionDate = reminder.completionDate.map(LocalTime.utcText)
    creationDate = reminder.creationDate.map(LocalTime.utcText)
    lastModifiedDate = reminder.lastModifiedDate.map(LocalTime.utcText)
    externalId = reminder.calendarItemExternalIdentifier
    priority = reminder.priority
    alarms = reminder.alarms?.map(AlarmRecord.init)
    recurrenceRules = reminder.recurrenceRules?.map(RecurrenceRecord.init)
    locationTrigger = alarms?.compactMap(\.locationTrigger).first
  }
}

struct EventRecord: Codable {
  var id: String
  var title: String
  var calendar: String
  var startDate: String
  /// For an all-day event, its last day.
  var endDate: String
  var isAllDay: Bool
  var location: String?
  var notes: String?
  var url: String?
  /// `startDate` and `endDate` are in this time zone. Local time without it.
  var timeZone: String?
  var creationDate: String?
  var lastModifiedDate: String?
  var status: String
  var availability: String
  var alarms: [AlarmRecord]?
  var recurrenceRules: [RecurrenceRecord]?
  var attendees: [ParticipantRecord]?

  init(_ event: EKEvent) {
    let zone = (event.isAllDay ? nil : event.timeZone) ?? .current
    let start: Date = event.startDate
    let end: Date = event.endDate
    // An all-day event can end at midnight after its last day.
    let lastMoment = event.isAllDay && end > start ? end.addingTimeInterval(-1) : end

    id = event.eventIdentifier ?? event.calendarItemIdentifier
    title = event.title ?? ""
    calendar = event.calendar?.title ?? "Unknown"
    startDate = LocalTime.text(start, in: zone, withTime: !event.isAllDay)
    endDate = LocalTime.text(lastMoment, in: zone, withTime: !event.isAllDay)
    isAllDay = event.isAllDay
    location = event.location
    notes = event.notes
    url = event.url?.absoluteString
    timeZone = event.timeZone?.identifier
    creationDate = event.creationDate.map(LocalTime.utcText)
    lastModifiedDate = event.lastModifiedDate.map(LocalTime.utcText)
    status = Self.name(of: event.status)
    availability = Self.name(of: event.availability)
    alarms = event.alarms?.map(AlarmRecord.init)
    recurrenceRules = event.recurrenceRules?.map(RecurrenceRecord.init)
    attendees = event.attendees?.map(ParticipantRecord.init)
  }

  private static func name(of status: EKEventStatus) -> String {
    switch status {
    case .none: "none"
    case .confirmed: "confirmed"
    case .tentative: "tentative"
    case .canceled: "canceled"
    @unknown default: "unknown"
    }
  }

  private static func name(of availability: EKEventAvailability) -> String {
    switch availability {
    case .notSupported: "notSupported"
    case .busy: "busy"
    case .free: "free"
    case .tentative: "tentative"
    case .unavailable: "unavailable"
    @unknown default: "unknown"
    }
  }
}

struct ParticipantRecord: Codable {
  var name: String?
  var url: String
  var status: String
  var role: String
  var type: String
  var isCurrentUser: Bool

  init(_ participant: EKParticipant) {
    name = participant.name
    url = participant.url.absoluteString
    status = Self.name(of: participant.participantStatus)
    role = Self.name(of: participant.participantRole)
    type = Self.name(of: participant.participantType)
    isCurrentUser = participant.isCurrentUser
  }

  private static func name(of status: EKParticipantStatus) -> String {
    switch status {
    case .unknown: "unknown"
    case .pending: "pending"
    case .accepted: "accepted"
    case .declined: "declined"
    case .tentative: "tentative"
    case .delegated: "delegated"
    case .completed: "completed"
    case .inProcess: "inProcess"
    @unknown default: "unknown"
    }
  }

  private static func name(of role: EKParticipantRole) -> String {
    switch role {
    case .unknown: "unknown"
    case .required: "required"
    case .optional: "optional"
    case .chair: "chair"
    case .nonParticipant: "nonParticipant"
    @unknown default: "unknown"
    }
  }

  private static func name(of type: EKParticipantType) -> String {
    switch type {
    case .unknown: "unknown"
    case .person: "person"
    case .room: "room"
    case .resource: "resource"
    case .group: "group"
    @unknown default: "unknown"
    }
  }
}

/// A calendar, or a list of reminders. EventKit uses one type for both.
struct CalendarRecord: Codable {
  var id: String
  var title: String
  var source: String?
  var sourceType: String?
  var allowsContentModifications: Bool
  var isImmutable: Bool
  var color: String?

  init(_ calendar: EKCalendar) {
    id = calendar.calendarIdentifier
    title = calendar.title
    source = calendar.source?.title
    sourceType = calendar.source.map { Self.name(of: $0.sourceType) }
    allowsContentModifications = calendar.allowsContentModifications
    isImmutable = calendar.isImmutable
    color = calendar.cgColor.flatMap(Self.hexText)
  }

  private static func hexText(_ color: CGColor) -> String? {
    guard let parts = color.components, parts.count >= 3 else { return nil }
    return "#" + parts.prefix(3).map { String(format: "%02X", Int($0 * 255)) }.joined()
  }

  private static func name(of type: EKSourceType) -> String {
    switch type {
    case .local: "local"
    case .exchange: "exchange"
    case .calDAV: "calDAV"
    case .mobileMe: "mobileMe"
    case .subscribed: "subscribed"
    case .birthdays: "birthdays"
    @unknown default: "unknown"
    }
  }
}
