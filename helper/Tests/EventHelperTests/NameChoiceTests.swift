import EventKit
import Testing

@testable import EventHelper

// Unsaved objects. Nothing here opens or changes the user's data.
@Suite struct NameChoiceTests {
  private let store = EKEventStore()

  private func calendar() -> EKCalendar {
    let calendar = EKCalendar(for: .event, eventStore: store)
    calendar.title = "Home"
    return calendar
  }

  @Test func takesTheOnlyOne() throws {
    let only = calendar()
    #expect(try [only].choose(preferring: nil) === only)
  }

  @Test func prefersTheDefaultAmongEqualNames() throws {
    let (shared, own) = (calendar(), calendar())
    #expect(try [shared, own].choose(preferring: own) === own)
  }

  @Test func refusesToGuess() {
    #expect(throws: HelperError.self) {
      try [calendar(), calendar()].choose(preferring: calendar())
    }
  }
}
