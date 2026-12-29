import EventKit

extension [EKCalendar] {
  /// Chooses where to put a new item among calendars or lists with one name.
  ///
  /// Another person can share a calendar with the name of a private one. A
  /// silent choice could then show them the new item.
  func choose(preferring preferred: EKCalendar?) throws -> EKCalendar {
    let writable = filter(\.allowsContentModifications)
    guard let first = writable.first else {
      throw HelperError.invalidInput("Nothing can be added there, because it is read-only.")
    }
    if writable.count == 1 { return first }
    if let match = writable.first(where: { $0.calendarIdentifier == preferred?.calendarIdentifier })
    {
      return match
    }
    throw HelperError.invalidInput(
      "\(writable.count) calendars or lists have this name. Rename one first. "
        + "Nothing was changed.")
  }
}
