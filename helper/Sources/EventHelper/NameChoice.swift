import EventKit

extension [EKCalendar] {
  /// Chooses where to put a new item among calendars or lists with one name.
  ///
  /// Another person can share a calendar with the name of a private one. A
  /// silent choice could then show them the new item. Read-only matches count
  /// too, because the one that was meant can be read-only.
  func choose(preferring preferred: EKCalendar?) throws -> EKCalendar {
    let choice =
      count == 1
      ? first : first { $0.calendarIdentifier == preferred?.calendarIdentifier }
    guard let choice else {
      throw HelperError.invalidInput(
        "\(count) calendars or lists have this name. Rename one first. Nothing was changed.")
    }
    guard choice.allowsContentModifications else {
      throw HelperError.invalidInput("Nothing can be added there, because it is read-only.")
    }
    return choice
  }
}
