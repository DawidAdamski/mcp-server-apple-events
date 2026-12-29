import Foundation
import Testing

@testable import EventHelper

@Suite struct LocalTimeTests {
  private let warsaw = TimeZone(identifier: "Europe/Warsaw")!

  @Test func readsATimeInItsTimeZone() throws {
    let time = try LocalTime("2027-07-01 10:00:00", in: warsaw)
    #expect(time.hasTime)
    #expect(LocalTime.utcText(time.date) == "2027-07-01T08:00:00.000Z")
    #expect(LocalTime.text(time.date, in: warsaw, withTime: true) == "2027-07-01 10:00:00")
  }

  @Test func readsABareDateAsAllDay() throws {
    let day = try LocalTime("2028-02-29", in: warsaw)
    #expect(!day.hasTime)
    #expect(day.reminderComponents.hour == nil)
    #expect(LocalTime.text(ofReminder: day.reminderComponents) == "2028-02-29")
  }

  @Test(arguments: [
    "2027-02-30", "2027-02-29", "2027-13-01", "2027-01-01 24:00:00", "2027-01-01 10:60:00",
    "2027-1-1", "2027-01-01T10:00:00", "2027-01-01 10:00", "tomorrow", "", "1899-01-01",
    "2101-01-01", " 2027-01-01",
  ])
  func refusesAnotherFormOrAnImpossibleDate(text: String) {
    #expect(throws: HelperError.self) { try LocalTime(text) }
  }

  @Test func refusesATimeThatTheClockSkips() {
    #expect(throws: HelperError.self) { try LocalTime("2027-03-28 02:30:00", in: warsaw) }
  }

  @Test func showsAReminderFromAnotherTimeZoneInLocalTime() throws {
    var parts = DateComponents(year: 2027, month: 7, day: 1, hour: 10, minute: 0)
    parts.timeZone = TimeZone(identifier: "Asia/Tokyo")
    let expected = try LocalTime("2027-07-01 10:00:00", in: #require(parts.timeZone))
    #expect(
      LocalTime.text(ofReminder: parts)
        == LocalTime.text(expected.date, in: .current, withTime: true))
  }
}
