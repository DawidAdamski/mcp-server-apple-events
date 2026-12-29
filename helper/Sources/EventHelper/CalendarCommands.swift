import EventKit

enum CalendarCommands {
  static let all = [
    Command(
      "calendar list", "List events between two days",
      options: [.start, .end, .calendar, .json], run: list),
    Command("calendar get", "Show one event", options: [.id, .json], run: get),
    Command("calendar calendars", "Show all calendars", options: [.json], run: calendars),
    Command(
      "calendar create", "Create an event",
      options: EventEdit.createOptions + [.json], run: create),
    Command(
      "calendar update", "Change an event, or the first event of a series",
      options: EventEdit.updateOptions + [.json], run: update),
    Command(
      "calendar delete", "Delete an event, or with --span=all its series",
      options: [.id, .span], run: delete),
  ]

  private static func list(_ arguments: Arguments) throws -> String {
    let start = try LocalTime(arguments.required(.start)).date
    let end = try LocalTime(arguments.required(.end)).date
    return try Access.calendars.withStore { store in
      let calendars =
        try arguments[.calendar].map(store.eventCalendars(named:))
        ?? store.calendars(for: .event)
      let predicate = store.predicateForEvents(withStart: start, end: end, calendars: calendars)
      return try json(store.events(matching: predicate).map(EventRecord.init))
    }
  }

  private static func get(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    return try Access.calendars.withStore { try json(EventRecord($0.event(withID: id))) }
  }

  private static func calendars(_ arguments: Arguments) throws -> String {
    return try Access.calendars.withStore { store in
      // Right after the permission is granted, the calendars can still be missing.
      store.refreshSourcesIfNecessary()
      return try json(store.calendars(for: .event).map(CalendarRecord.init))
    }
  }

  private static func create(_ arguments: Arguments) throws -> String {
    _ = try arguments.required(.title)
    let edit = try EventEdit(arguments)
    return try Access.calendars.withStore { store in
      let event = EKEvent(eventStore: store)
      if let name = arguments[.calendar] {
        event.calendar = try store.eventCalendars(named: name)
          .choose(preferring: store.defaultCalendarForNewEvents)
      } else {
        event.calendar = store.defaultCalendarForNewEvents
      }
      // Without a time zone, EventKit keeps the event at the same local time
      // everywhere.
      event.timeZone = nil
      try edit.apply(to: event, times: edit.times(changing: nil))
      try store.save(event, span: .thisEvent, commit: true)
      return try json(EventRecord(event))
    }
  }

  private static func update(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    let edit = try EventEdit(arguments)
    return try Access.calendars.withStore { store in
      let event = try store.event(withID: id)
      try edit.apply(to: event, times: edit.times(changing: event))
      try store.save(event, span: .thisEvent, commit: true)
      return try json(EventRecord(event))
    }
  }

  private static func delete(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    let span = try span(arguments[.span] ?? "this")
    return try Access.calendars.withStore { store in
      try store.remove(store.event(withID: id), span: span, commit: true)
      return "Event deleted successfully"
    }
  }

  private static func span(_ name: String) throws -> EKSpan {
    switch name {
    case "this": return .thisEvent
    // The ID finds the first event of a series, so all later ones are the rest.
    case "all": return .futureEvents
    default: throw HelperError.invalidInput("--span must be this or all.")
    }
  }
}

extension EKEventStore {
  func event(withID id: String) throws -> EKEvent {
    guard let event = event(withIdentifier: id) else {
      throw HelperError.notFound("Event with ID '\(id)' not found")
    }
    return event
  }

  /// Never empty. Two accounts can have calendars with the same name.
  func eventCalendars(named name: String) throws -> [EKCalendar] {
    let calendars = calendars(for: .event).filter { $0.title == name }
    guard !calendars.isEmpty else {
      throw HelperError.notFound("Calendar '\(name)' not found")
    }
    return calendars
  }
}
