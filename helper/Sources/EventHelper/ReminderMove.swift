import EventKit

/// Moves a reminder with AppleScript when EventKit refuses to, which happens
/// with some shared lists. The Reminders app can give it a new ID.
struct ReminderMove {
  let store: EKEventStore
  let reminderID: String
  let target: EKCalendar

  /// Recognizes a moved reminder whose ID changed.
  struct Candidate: Equatable {
    var id: String
    var title: String?
    var creationDate: Date?
  }

  // The server stops the helper after 30 s. The script, its forced end and
  // the search for the reminder must fit.
  private static let scriptTimeout = 20
  private static let killDelay = 2
  private static let searchAttempts = 10
  private static let searchDelay = 0.5

  private static let script = """
    on run argv
      tell application "Reminders"
        move (first reminder whose id is ("x-apple-reminder://" & item 1 of argv)) ¬
          to (first list whose id is item 2 of argv)
      end tell
    end run
    """

  static func isRefusal(_ error: any Error) -> Bool {
    let error = error as NSError
    if error.domain == "com.apple.reminderkit", error.code == -3002 { return true }
    return error.underlyingErrors.contains(where: isRefusal)
  }

  /// Returns the reminder in its new list.
  func run() throws -> EKReminder {
    // Drop the refused change. Later reads must show what is stored.
    store.reset()
    guard let original = store.calendarItem(withIdentifier: reminderID) as? EKReminder else {
      throw HelperError.notFound("Reminder with ID '\(reminderID)' not found")
    }
    let wanted = Candidate(
      id: reminderID, title: original.title, creationDate: original.creationDate)
    let listID = target.calendarIdentifier
    // Without these, a similar reminder already in the list could match.
    let idsBefore = Set(try candidates(in: listID).map(\.id))

    try Self.runScript(arguments: [reminderID, listID])

    for _ in 0..<Self.searchAttempts {
      store.reset()
      if let moved = try find(wanted, in: listID, ignoring: idsBefore) { return moved }
      Thread.sleep(forTimeInterval: Self.searchDelay)
    }
    throw HelperError.eventKit(
      "The reminder was moved, but it could not be found in the new list, so the other changes "
        + "were not saved. Do not repeat the move. Find the reminder in the new list.")
  }

  private func find(
    _ wanted: Candidate, in listID: String, ignoring idsBefore: Set<String>
  ) throws -> EKReminder? {
    if let same = store.calendarItem(withIdentifier: wanted.id) as? EKReminder,
      same.calendar?.calendarIdentifier == listID
    {
      return same
    }
    let found = try candidates(in: listID).filter { !idsBefore.contains($0.id) }
    return Self.match(wanted, in: found)
      .flatMap { store.calendarItem(withIdentifier: $0) as? EKReminder }
  }

  /// The ID of the only candidate with the same title and creation time.
  static func match(_ wanted: Candidate, in candidates: [Candidate]) -> String? {
    guard let created = wanted.creationDate else { return nil }
    let matches = candidates.filter {
      guard $0.title == wanted.title, let date = $0.creationDate else { return false }
      return abs(date.timeIntervalSince(created)) < 1
    }
    return matches.count == 1 ? matches[0].id : nil
  }

  private func candidates(in listID: String) throws -> [Candidate] {
    guard let list = store.calendar(withIdentifier: listID) else {
      throw HelperError.eventKit("The new list could not be read.")
    }
    return try store.readReminders(in: [list]) {
      Candidate(id: $0.calendarItemIdentifier, title: $0.title, creationDate: $0.creationDate)
    }
  }

  /// The IDs are arguments and never part of the script text.
  private static func runScript(arguments: [String]) throws {
    let process = Process()
    let errors = Pipe()
    let ended = DispatchSemaphore(value: 0)
    process.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    process.arguments = ["-e", script] + arguments
    process.standardOutput = FileHandle.nullDevice
    process.standardError = errors
    process.terminationHandler = { _ in ended.signal() }
    try process.run()

    guard ended.wait(timeout: .now() + .seconds(scriptTimeout)) == .success else {
      process.terminate()
      if ended.wait(timeout: .now() + .seconds(killDelay)) == .timedOut {
        kill(process.processIdentifier, SIGKILL)
      }
      throw HelperError.eventKit(
        "Moving the reminder took too long. Check which list it is in before you try again.")
    }
    guard process.terminationStatus == 0 else {
      let output = String(decoding: errors.fileHandleForReading.availableData, as: UTF8.self)
      throw failure(output.trimmingCharacters(in: .whitespacesAndNewlines))
    }
  }

  private static func failure(_ output: String) -> HelperError {
    let isDenied = output.contains("-1743")
    let advice =
      isDenied
      ? " Allow it under System Settings > Privacy & Security > Automation > Reminders." : ""
    return .eventKit("Reminders did not move the reminder: \(output)\(advice)")
  }
}
