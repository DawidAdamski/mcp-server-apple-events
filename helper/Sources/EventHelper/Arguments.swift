/// The parsed options of one command.
struct Arguments {
  private var values: [Option: [String]] = [:]

  /// Accepts `--name=value`, `--name value` and `--name` for options without a value.
  init(_ tokens: [String], allowed: [Option]) throws {
    var rest = tokens[...]
    while let token = rest.popFirst() {
      // By scalars: as characters, "=" and an accent after it would be one.
      let parts = token.unicodeScalars.split(
        separator: "=", maxSplits: 1, omittingEmptySubsequences: false
      ).map { String($0) }
      guard let option = allowed.first(where: { $0.flag == parts[0] }) else {
        // The name is left out, because it can hold private text.
        throw HelperError.usage("Unknown option. Run the command with --help for the list.")
      }
      let attached = parts.count == 2 ? parts[1] : nil
      try add(option, value: Self.value(of: option, attached: attached, rest: &rest))
    }
  }

  private static func value(
    of option: Option, attached: String?, rest: inout ArraySlice<String>
  ) throws -> String {
    guard option.placeholder != nil else {
      guard attached == nil else {
        throw HelperError.usage("\(option.flag) does not take a value.")
      }
      return ""
    }
    guard let value = attached ?? rest.popFirst() else {
      throw HelperError.usage("\(option.flag) needs a value.")
    }
    return value
  }

  private mutating func add(_ option: Option, value: String) throws {
    guard option.isRepeatable || values[option] == nil else {
      throw HelperError.usage("\(option.flag) was given twice.")
    }
    values[option, default: []].append(value)
  }

  func has(_ option: Option) -> Bool { values[option] != nil }

  subscript(_ option: Option) -> String? { values[option]?.first }

  func required(_ option: Option) throws -> String {
    guard let value = self[option] else {
      throw HelperError.usage("\(option.flag) is required.")
    }
    return value
  }

  /// Reads a value that is not text, such as a number.
  func parsed<Value: LosslessStringConvertible>(
    _ option: Option, as type: Value.Type = Value.self
  ) throws -> Value? {
    try self[option].map { try Self.parse($0, for: option) }
  }

  /// `nil` when the option was not given.
  func minutes(_ option: Option) throws -> [Int]? {
    try values[option]?.map { text in
      let minutes: Int = try Self.parse(text, for: option)
      guard minutes >= 0 else {
        throw HelperError.invalidInput("\(option.flag) must be zero or greater.")
      }
      return minutes
    }
  }

  func numbers(_ option: Option, in range: ClosedRange<Int>) throws -> [Int]? {
    try self[option]?.split(separator: ",", omittingEmptySubsequences: false).map { part in
      guard let number = Int(part), range.contains(number) else {
        throw HelperError.invalidInput(
          "\(option.flag) needs whole numbers from \(range.lowerBound) to \(range.upperBound).")
      }
      return number
    }
  }

  /// Fails when two options that exclude each other were both given.
  func requireOnlyOne(of options: Option...) throws {
    let given = options.filter(has)
    guard given.count <= 1 else {
      throw HelperError.invalidInput(
        "Use only one of \(options.map(\.flag).joined(separator: ", ")).")
    }
  }

  private static func parse<Value: LosslessStringConvertible>(
    _ text: String, for option: Option
  ) throws -> Value {
    guard let value = Value(text) else {
      throw HelperError.usage(
        "The value of \(option.flag) is not valid. Expected \(option.placeholder ?? "no value").")
    }
    return value
  }
}
