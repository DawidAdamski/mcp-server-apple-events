import EventKit
import Testing

@testable import EventHelper

// These use unsaved objects. Nothing here opens or changes the user's data.

private func reminder(_ options: String..., from start: EKReminder? = nil) throws -> EKReminder {
  let reminder = start ?? EKReminder(eventStore: EKEventStore())
  let arguments = try Arguments(options, allowed: ReminderEdit.updateOptions)
  try ReminderEdit(arguments).apply(to: reminder)
  return reminder
}

private func offsets(_ item: EKCalendarItem) -> [Double] {
  (item.alarms ?? []).filter { $0.structuredLocation == nil }.map(\.relativeOffset).sorted()
}

private let timed = "--due=2027-05-04 09:30:00"
private let home = ["--location=Home", "--latitude=52.2", "--longitude=21"]

@Suite struct ReminderEditTests {
  @Test func writesTheGivenFields() throws {
    let record = ReminderRecord(
      try reminder(
        "--title=Milk", "--notes=2 l", "--url=https://a.example/b", timed,
        "--start=2027-05-03 08:00:00", "--priority=5", "--completed=true"))
    #expect(record.title == "Milk")
    #expect(record.notes == "2 l")
    #expect(record.url == "https://a.example/b")
    #expect(record.dueDate == "2027-05-04 09:30:00")
    #expect(record.startDate == "2027-05-03 08:00:00")
    #expect(record.priority == 5)
    #expect(record.isCompleted)
  }

  @Test func keepsTheFieldsThatWereNotGiven() throws {
    let first = try reminder("--title=Milk", "--notes=2 l", timed, "--alarm=15")
    let record = ReminderRecord(try reminder("--priority=1", from: first))
    #expect(record.title == "Milk")
    #expect(record.notes == "2 l")
    #expect(record.dueDate == "2027-05-04 09:30:00")
    #expect(record.alarms?.count == 1)
  }

  @Test func emptyNotesClearThem() throws {
    let first = try reminder("--notes=2 l")
    #expect(try reminder("--notes", "", from: first).notes == nil)
  }

  @Test func addsReplacesAndClearsTimeAlarms() throws {
    let item = try reminder(timed, "--alarm=0", "--alarm=60", "--alarm=60")
    #expect(offsets(item) == [-3600, 0])
    #expect(
      offsets(try reminder("--add-alarm=60", "--add-alarm=5", from: item)) == [-3600, -300, 0])
    #expect(offsets(try reminder("--alarm=10", from: item)) == [-600])
    #expect(offsets(try reminder("--clear-alarms", from: item)) == [])
  }

  @Test func timeAndLocationAlarmsDoNotTouchEachOther() throws {
    let item = try reminder(timed, "--alarm=10", home[0], home[1], home[2])
    #expect(ReminderRecord(item).locationTrigger?.radius == 100)
    _ = try reminder("--clear-alarms", from: item)
    #expect(ReminderRecord(item).locationTrigger?.title == "Home")
    _ = try reminder("--alarm=5", "--clear-location", from: item)
    #expect(ReminderRecord(item).locationTrigger == nil)
    #expect(offsets(item) == [-300])
  }

  @Test func replacesTheLocation() throws {
    let item = try reminder(home[0], home[1], home[2])
    _ = try reminder(
      "--location=Work", home[1], home[2], "--radius=250", "--proximity=leave", from: item)
    #expect(item.alarms?.count == 1)
    let place = ReminderRecord(item).locationTrigger
    #expect(place?.title == "Work")
    #expect(place?.radius == 250)
    #expect(place?.proximity == "leave")
  }

  @Test(arguments: [
    ["--alarm=5"], ["--due=2027-05-04", "--alarm=5"], ["--recurrence=daily"],
    [timed, "--alarm=5", "--add-alarm=5"], [timed, "--alarm=5", "--clear-alarms"],
    [timed, "--start=2027-05-03"], ["--due=2027-05-04", "--start=2027-05-03 08:00:00"],
    ["--priority=10"], ["--url", ""], ["--completed=yes"], ["--location=Home"],
    [home[0], home[1], home[2], "--clear-location"],
    [home[0], "--latitude=91", home[2]], [home[0], home[1], home[2], "--radius=0"],
    [home[0], home[1], home[2], "--proximity=near"],
  ])
  func refusesFieldsThatDoNotFit(options: [String]) {
    #expect(throws: HelperError.self) {
      let arguments = try Arguments(options, allowed: ReminderEdit.updateOptions)
      try ReminderEdit(arguments).apply(to: EKReminder(eventStore: EKEventStore()))
    }
  }
}

@Suite struct RecurrenceTests {
  private func rule(_ options: String...) throws -> RecurrenceRecord {
    let arguments = try Arguments(options, allowed: RecurrenceInput.options)
    return RecurrenceRecord(try #require(try RecurrenceInput(arguments)).makeRule())
  }

  @Test func readsAWeeklyRuleWithACount() throws {
    let rule = try rule(
      "--recurrence=weekly", "--recurrence-interval=2", "--recurrence-days=2,6",
      "--recurrence-count=4")
    #expect(rule.frequency == "weekly")
    #expect(rule.interval == 2)
    #expect(rule.daysOfWeek == ["Monday", "Friday"])
    #expect(rule.occurrenceCount == 4)
    #expect(rule.endDate == nil)
  }

  @Test func readsMonthlyAndYearlyRules() throws {
    #expect(
      try rule("--recurrence=monthly", "--recurrence-days-of-month=1,31").daysOfMonth == [1, 31])
    #expect(try rule("--recurrence=yearly", "--recurrence-months=3").monthsOfYear == [3])
  }

  @Test func countsTheLastDay() throws {
    let rule = try rule("--recurrence=daily", "--recurrence-end=2027-06-30")
    #expect(rule.endDate == "2027-06-30")
    #expect(rule.occurrenceCount == nil)
  }

  @Test(arguments: [
    ["--recurrence=hourly"], ["--recurrence-interval=2"],
    ["--recurrence=daily", "--recurrence-interval=0"],
    ["--recurrence=daily", "--recurrence-count=0"],
    ["--recurrence=daily", "--recurrence-days=2"],
    ["--recurrence=weekly", "--recurrence-days-of-month=2"],
    ["--recurrence=monthly", "--recurrence-months=2"],
    ["--recurrence=daily", "--recurrence-end=2027-06-30 10:00:00"],
    ["--recurrence=daily", "--recurrence-end=2027-06-30", "--recurrence-count=2"],
  ])
  func refusesARuleThatEventKitWouldChange(options: [String]) {
    #expect(throws: HelperError.self) {
      try RecurrenceInput(Arguments(options, allowed: RecurrenceInput.options))
    }
  }

  @Test func updateRemovesTheRule() throws {
    let item = try reminder(timed, "--recurrence=daily")
    #expect(item.recurrenceRules?.count == 1)
    #expect(try reminder("--clear-recurrence", from: item).recurrenceRules?.isEmpty != false)
  }
}

@Suite struct EventEditTests {
  private func event(_ options: String..., from start: EKEvent? = nil) throws -> EKEvent {
    let event = start ?? EKEvent(eventStore: EKEventStore())
    let edit = try EventEdit(Arguments(options, allowed: EventEdit.updateOptions))
    try edit.apply(to: event, times: edit.times(changing: start))
    return event
  }

  private func meeting() throws -> EKEvent {
    try event(
      "--title=Call", "--start=2027-05-04 09:00:00", "--end=2027-05-04 10:00:00",
      "--timezone=Asia/Tokyo", "--alarm=15", "--url=https://a.example/b")
  }

  @Test func writesTimesInTheGivenTimeZone() throws {
    let event = try meeting()
    #expect(event.timeZone?.identifier == "Asia/Tokyo")
    #expect(LocalTime.utcText(event.startDate) == "2027-05-04T00:00:00.000Z")
    #expect(offsets(event) == [-900])
  }

  @Test func readsNewTimesInTheTimeZoneOfTheEvent() throws {
    let event = try event("--end=2027-05-04 11:00:00", from: meeting())
    #expect(LocalTime.utcText(event.startDate) == "2027-05-04T00:00:00.000Z")
    #expect(LocalTime.utcText(event.endDate) == "2027-05-04T02:00:00.000Z")
  }

  @Test func changesATimedEventToAllDay() throws {
    let event = try event("--start=2027-05-04", "--end=2027-05-05", from: meeting())
    #expect(event.isAllDay)
    #expect(event.timeZone == nil)
    #expect(EventRecord(event).startDate == "2027-05-04")
    #expect(EventRecord(event).endDate == "2027-05-05")
  }

  @Test func changesAnAllDayEventToTimed() throws {
    let day = try event("--start=2027-05-04", "--end=2027-05-04")
    let event = try event(
      "--start=2027-05-04 09:00:00", "--end=2027-05-04 10:00:00", "--timezone=Asia/Tokyo",
      from: day)
    #expect(!event.isAllDay)
    #expect(EventRecord(event).startDate == "2027-05-04 09:00:00")
    #expect(EventRecord(event).endDate == "2027-05-04 10:00:00")
  }

  @Test func keepsTheTimesWhenOnlyTheTitleChanges() throws {
    let event = try event("--title=New", "--clear-url", "--clear-alarms", from: meeting())
    #expect(event.title == "New")
    #expect(event.url == nil)
    #expect(offsets(event) == [])
    #expect(LocalTime.utcText(event.startDate) == "2027-05-04T00:00:00.000Z")
  }

  @Test(arguments: [
    ["--start=2027-05-04"], ["--start=2027-05-04", "--end=2027-05-04 10:00:00"],
    ["--start=2027-05-04", "--end=2027-05-03"],
    ["--start=2027-05-04", "--end=2027-05-04", "--timezone=Asia/Tokyo"],
    ["--timezone=Mars/Base"], ["--availability=maybe"], ["--url=file:///etc/passwd"],
    ["--url=https://"], ["--url=https://a.example", "--clear-url"],
  ])
  func refusesFieldsThatDoNotFit(options: [String]) {
    #expect(throws: HelperError.self) {
      let edit = try EventEdit(Arguments(options, allowed: EventEdit.updateOptions))
      _ = try edit.times(changing: nil)
    }
  }
}

@Suite struct ReminderMoveTests {
  private let created = Date(timeIntervalSince1970: 1_800_000_000)

  private func candidate(_ id: String, title: String = "Milk", after: Double = 0)
    -> ReminderMove.Candidate
  {
    .init(id: id, title: title, creationDate: created + after)
  }

  @Test func recognizesTheRefusalInsideAnotherError() {
    let refusal = NSError(domain: "com.apple.reminderkit", code: -3002)
    let outer = NSError(domain: "x", code: 1, userInfo: [NSUnderlyingErrorKey: refusal])
    #expect(ReminderMove.isRefusal(refusal))
    #expect(ReminderMove.isRefusal(outer))
    #expect(!ReminderMove.isRefusal(NSError(domain: "x", code: -3002)))
  }

  @Test func findsTheMovedReminderOnlyWhenThereIsNoDoubt() {
    let wanted = candidate("old")
    let others = [candidate("b", title: "Tea"), candidate("c", after: 5)]
    #expect(ReminderMove.match(wanted, in: others + [candidate("a", after: 0.4)]) == "a")
    #expect(ReminderMove.match(wanted, in: others) == nil)
    #expect(ReminderMove.match(wanted, in: [candidate("a"), candidate("d")]) == nil)
  }
}
