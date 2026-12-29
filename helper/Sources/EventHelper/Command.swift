import Foundation

let helperVersion = "1.0.0"

struct Command: Sendable {
  let name: String
  let summary: String
  let options: [Option]
  let run: @Sendable (Arguments) throws -> String

  init(
    _ name: String, _ summary: String, options: [Option],
    run: @escaping @Sendable (Arguments) throws -> String
  ) {
    self.name = name
    self.summary = summary
    self.options = options
    self.run = run
  }

  // The server and scripts/check-event-options.sh look for the flags in this text.
  var help: String {
    let lines = options.map { "  \($0.flag) \($0.placeholder ?? "")" }
    return (["\(summary).", "", "Usage: event \(name) [options]", ""] + lines)
      .joined(separator: "\n")
  }

  static var all: [Command] { ReminderCommands.all + ListCommands.all + CalendarCommands.all }

  static var overview: String {
    let lines = all.map { "  \($0.name)  -  \($0.summary)" }
    return """
      Reads and changes Apple Reminders and Calendar for the MCP server.

      Usage: event <command> [options]
             event <command> --help
             event --version

      \(lines.joined(separator: "\n"))
      """
  }
}

/// The text to print for a command line.
func answer(to tokens: [String]) throws -> String {
  if tokens == ["--version"] { return helperVersion }
  let words = Array(tokens.prefix { !$0.hasPrefix("-") })
  let options = Array(tokens.dropFirst(words.count))
  let command = Command.all.first { $0.name == words.joined(separator: " ") }
  if options == ["--help"] { return command?.help ?? Command.overview }
  guard let command else {
    throw HelperError.usage("Unknown command. Run 'event --help' for the list.")
  }
  return try command.run(Arguments(options, allowed: command.options))
}

func json(_ value: some Encodable) throws -> String {
  let encoder = JSONEncoder()
  encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
  return String(decoding: try encoder.encode(value), as: UTF8.self)
}

/// Prints the answer, or `Error: …` to stderr, and returns the exit code.
public func runHelper(_ tokens: [String]) -> Int32 {
  do {
    FileHandle.standardOutput.write(Data((try answer(to: tokens) + "\n").utf8))
    return EXIT_SUCCESS
  } catch {
    let message = "Error: \(error.localizedDescription)\n"
    FileHandle.standardError.write(Data(message.utf8))
    return (error as? HelperError)?.exitCode ?? EXIT_FAILURE
  }
}
