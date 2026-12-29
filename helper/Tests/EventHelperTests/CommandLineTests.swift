import Foundation
import Testing

@testable import EventHelper

private func parse(_ tokens: String...) throws -> Arguments {
  try Arguments(tokens, allowed: [.title, .priority, .alarm, .json, .recurrenceDays])
}

@Suite struct ArgumentsTests {
  @Test func readsBothFormsOfAValue() throws {
    #expect(try parse("--title=a=b")[.title] == "a=b")
    #expect(try parse("--title", "- milk")[.title] == "- milk")
    #expect(try parse("--title", "")[.title] == "")
  }

  @Test func readsRepeatedMinutes() throws {
    #expect(try parse("--alarm=0", "--alarm=60").minutes(.alarm) == [0, 60])
    #expect(try parse("--json").minutes(.alarm) == nil)
  }

  @Test(arguments: [
    ["--titles=a"], ["title"], ["--title"], ["--json=1"], ["--title=a", "--title=b"],
  ])
  func refusesAWrongCommandLine(tokens: [String]) {
    #expect(throws: HelperError.self) { try Arguments(tokens, allowed: [.title, .json]) }
  }

  @Test func refusesValuesOfTheWrongKind() throws {
    let arguments = try parse("--priority=high", "--alarm=-5", "--recurrence-days=1,8")
    #expect(throws: HelperError.self) { try arguments.parsed(.priority, as: Int.self) }
    #expect(throws: HelperError.self) { try arguments.minutes(.alarm) }
    #expect(throws: HelperError.self) { try arguments.numbers(.recurrenceDays, in: 1...7) }
  }

  @Test func doesNotRepeatAPrivateValueInTheError() {
    for token in ["--secret=my diary", "my diary"] {
      let error = #expect(throws: HelperError.self) { try parse(token) }
      #expect(error?.localizedDescription.contains("diary") == false)
    }
  }

  /// As characters, "=" and the accent after it are one, so the option would
  /// look unknown.
  @Test func acceptsAValueThatStartsWithAnAccent() throws {
    #expect(try parse("--title=\u{301}diary")[.title] == "\u{301}diary")
  }
}

@Suite struct AnswerTests {
  @Test func printsTheVersion() throws {
    #expect(try answer(to: ["--version"]) == helperVersion)
  }

  @Test(arguments: Command.all.map(\.name))
  func helpListsEveryOption(name: String) throws {
    let command = try #require(Command.all.first { $0.name == name })
    let words = try answer(to: name.split(separator: " ").map(String.init) + ["--help"])
      .split(whereSeparator: \.isWhitespace).map(String.init)
    for option in command.options { #expect(words.contains(option.flag)) }
  }

  @Test func showsAllCommandsForAGroup() throws {
    #expect(try answer(to: ["reminders", "--help"]).contains("calendar list"))
  }

  @Test(arguments: [[], ["nope"], ["reminders"], ["reminders", "lists"]])
  func refusesAnUnknownCommand(tokens: [String]) {
    #expect(throws: HelperError.self) { try answer(to: tokens) }
  }

  // These must fail before the helper asks for access to private data.
  @Test(arguments: [
    ["reminders", "create"],
    ["reminders", "get"],
    ["reminders", "delete"],
    ["reminders", "list", "--start=2027-01-01"],
    ["reminders", "list", "--start=2027-01-02", "--end=2027-01-01"],
    ["reminders", "lists", "create"],
    ["calendar", "list"],
    ["calendar", "create", "--start=2027-01-01", "--end=2027-01-01"],
    ["calendar", "delete", "--id=x", "--span=future"],
  ])
  func checksTheCommandLineFirst(tokens: [String]) {
    #expect(throws: HelperError.self) { try answer(to: tokens) }
  }

  @Test func keepsThePrefixThatTheServerReads() {
    let error = HelperError.permissionDenied("Calendar access was denied.")
    #expect(error.localizedDescription == "Permission denied: Calendar access was denied.")
    #expect(HelperError.usage("x").exitCode == 64)
    #expect(error.exitCode == 1)
  }
}

@Suite struct AccessTests {
  @Test(arguments: [
    (nil, 15_000), ("500", 500), ("0", 15_000), ("soon", 15_000), ("99999999999", 3_600_000),
  ])
  func limitsTheWaitingTime(value: String?, expected: Int) {
    let environment = value.map { ["EVENT_PERMISSION_TIMEOUT_MS": $0] } ?? [:]
    #expect(Access.timeoutMilliseconds(environment) == expected)
  }

  @Test func waitingEndsWithoutAnAnswer() {
    let answer: Int? = waitForAnswer(timeout: DispatchTime.now() + .milliseconds(10)) { _ in }
    #expect(answer == nil)
    #expect(waitForAnswer { $0(7) } == 7)
  }
}
