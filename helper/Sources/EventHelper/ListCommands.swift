import EventKit

enum ListCommands {
  static let all = [
    Command("reminders lists list", "Show all reminder lists", options: [.json], run: list),
    Command("reminders lists create", "Create a list", options: [.name, .json], run: create),
    Command(
      "reminders lists update", "Rename a list", options: [.id, .name, .json], run: update),
    Command(
      "reminders lists delete", "Delete a list and its reminders", options: [.id], run: delete),
  ]

  private static func list(_ arguments: Arguments) throws -> String {
    try Access.reminders.withStore { store in
      try json(store.calendars(for: .reminder).map(CalendarRecord.init))
    }
  }

  private static func create(_ arguments: Arguments) throws -> String {
    let name = try arguments.required(.name)
    return try Access.reminders.withStore { store in
      let list = EKCalendar(for: .reminder, eventStore: store)
      list.title = name
      // The account of the default list. Any other choice could send private
      // reminders to a work or school server.
      list.source = try store.defaultReminderList().source
      try store.saveCalendar(list, commit: true)
      return try json(CalendarRecord(list))
    }
  }

  private static func update(_ arguments: Arguments) throws -> String {
    let name = try arguments.required(.name)
    return try Access.reminders.withStore { store in
      let list = try changeableList(arguments, in: store)
      list.title = name
      try store.saveCalendar(list, commit: true)
      return try json(CalendarRecord(list))
    }
  }

  private static func delete(_ arguments: Arguments) throws -> String {
    return try Access.reminders.withStore { store in
      try store.removeCalendar(changeableList(arguments, in: store), commit: true)
      return "List deleted successfully"
    }
  }

  private static func changeableList(
    _ arguments: Arguments, in store: EKEventStore
  ) throws -> EKCalendar {
    let id = try arguments.required(.id)
    // The same ID space holds event calendars, which this must never touch.
    guard let list = store.calendars(for: .reminder).first(where: { $0.calendarIdentifier == id })
    else {
      throw HelperError.notFound("List with ID '\(id)' not found")
    }
    guard !list.isImmutable else {
      throw HelperError.invalidInput("The system list '\(list.title)' cannot be changed.")
    }
    return list
  }
}
