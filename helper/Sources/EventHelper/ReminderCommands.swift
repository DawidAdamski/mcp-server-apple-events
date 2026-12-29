import EventKit

enum ReminderCommands {
  static let all = [
    Command(
      "reminders list", "List reminders, by default only the open ones",
      options: [.list, .start, .end, .includeCompleted, .json], run: list),
    Command("reminders get", "Show one reminder", options: [.id, .json], run: get),
    Command(
      "reminders create", "Create a reminder",
      options: ReminderEdit.createOptions + [.json], run: create),
    Command(
      "reminders update", "Change a reminder",
      options: ReminderEdit.updateOptions + [.json], run: update),
    Command("reminders delete", "Delete a reminder", options: [.id], run: delete),
  ]

  private static func list(_ arguments: Arguments) throws -> String {
    let window = try dueWindow(arguments)
    let includeCompleted = arguments.has(.includeCompleted)
    return try Access.reminders.withStore { store in
      let lists =
        try arguments[.list].map(store.reminderLists(named:))
        ?? store.calendars(for: .reminder)
      let records = try store.readReminders(in: lists) { reminder -> ReminderRecord? in
        guard includeCompleted || !reminder.isCompleted else { return nil }
        if let window {
          guard let due = dueDate(of: reminder), window.contains(due) else { return nil }
        }
        return ReminderRecord(reminder)
      }
      return try json(records.compactMap { $0 })
    }
  }

  /// From the start of the first day to the start of the last day.
  private static func dueWindow(_ arguments: Arguments) throws -> Range<Date>? {
    guard arguments.has(.start) || arguments.has(.end) else { return nil }
    let start = try LocalTime(arguments.required(.start)).date
    let end = try LocalTime(arguments.required(.end)).date
    guard start <= end else {
      throw HelperError.invalidInput("--end must not be before --start.")
    }
    return start..<end
  }

  private static func dueDate(of reminder: EKReminder) -> Date? {
    reminder.dueDateComponents.flatMap {
      LocalTime.calendar(in: $0.timeZone ?? .current).date(from: $0)
    }
  }

  private static func get(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    return try Access.reminders.withStore { try json(ReminderRecord($0.reminder(withID: id))) }
  }

  private static func create(_ arguments: Arguments) throws -> String {
    _ = try arguments.required(.title)
    let edit = try ReminderEdit(arguments)
    return try Access.reminders.withStore { store in
      let reminder = EKReminder(eventStore: store)
      if let name = arguments[.list] {
        reminder.calendar = try store.reminderLists(named: name)
          .choose(preferring: store.defaultCalendarForNewReminders())
      } else {
        reminder.calendar = try store.defaultReminderList()
      }
      try edit.apply(to: reminder)
      try store.save(reminder, commit: true)
      return try json(ReminderRecord(reminder))
    }
  }

  private static func update(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    let edit = try ReminderEdit(arguments)
    return try Access.reminders.withStore { store in
      let reminder = try store.reminder(withID: id)
      let target = try arguments[.list].flatMap { try newList(for: reminder, named: $0, in: store) }
      if let target { reminder.calendar = target }
      try edit.apply(to: reminder)
      do {
        try store.save(reminder, commit: true)
        return try json(ReminderRecord(reminder))
      } catch {
        guard let target, ReminderMove.isRefusal(error) else { throw error }
        let moved = try ReminderMove(store: store, reminderID: id, target: target).run()
        return try json(ReminderRecord(save(edit, on: moved, in: store)))
      }
    }
  }

  /// `nil` when the reminder is already in a list with this name.
  private static func newList(
    for reminder: EKReminder, named name: String, in store: EKEventStore
  ) throws -> EKCalendar? {
    let lists = try store.reminderLists(named: name)
    // Also when the reminder is in one of them: the call can mean the other.
    guard lists.count == 1 else {
      throw HelperError.invalidInput(
        "Several lists are named '\(name)'. Give the new list a unique name first.")
    }
    return lists[0].calendarIdentifier == reminder.calendar?.calendarIdentifier ? nil : lists[0]
  }

  /// The move is already done, so an error must say so.
  private static func save(
    _ edit: ReminderEdit, on moved: EKReminder, in store: EKEventStore
  ) throws -> EKReminder {
    do {
      try edit.apply(to: moved)
      try store.save(moved, commit: true)
      return moved
    } catch {
      throw HelperError.eventKit(
        "The reminder was moved and now has the ID \(moved.calendarItemIdentifier), but the "
          + "other changes were not saved: \(error.localizedDescription) "
          + "Do not repeat the move. Send the other changes with this ID.")
    }
  }

  private static func delete(_ arguments: Arguments) throws -> String {
    let id = try arguments.required(.id)
    return try Access.reminders.withStore { store in
      try store.remove(store.reminder(withID: id), commit: true)
      return "Reminder deleted successfully"
    }
  }
}

extension EKEventStore {
  func reminder(withID id: String) throws -> EKReminder {
    guard let reminder = calendarItem(withIdentifier: id) as? EKReminder else {
      throw HelperError.notFound("Reminder with ID '\(id)' not found")
    }
    return reminder
  }

  /// Never empty. Two accounts can have lists with the same name.
  func reminderLists(named name: String) throws -> [EKCalendar] {
    let lists = calendars(for: .reminder).filter { $0.title == name }
    guard !lists.isEmpty else { throw HelperError.notFound("List '\(name)' not found") }
    return lists
  }

  func defaultReminderList() throws -> EKCalendar {
    guard let list = defaultCalendarForNewReminders() else {
      throw HelperError.eventKit(
        "No default reminder list. Choose one in the Reminders settings, then retry.")
    }
    return list
  }

  /// Converts inside the callback, because `EKReminder` must not leave it.
  func readReminders<Record: Sendable>(
    in lists: [EKCalendar], convert: @escaping @Sendable (EKReminder) -> Record
  ) throws -> [Record] {
    let answer: [Record]?? = waitForAnswer { finish in
      fetchReminders(matching: predicateForReminders(in: lists)) { reminders in
        finish(reminders?.map(convert))
      }
    }
    guard let records = answer ?? nil else {
      throw HelperError.eventKit("Failed to fetch reminders")
    }
    return records
  }
}
