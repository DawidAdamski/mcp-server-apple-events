import Foundation

/// An error whose text the server may show to the model.
///
/// The server reads the prefixes: `Permission denied:` selects its permission
/// error, so keep them when you change a message.
enum HelperError: LocalizedError, Equatable {
  case permissionDenied(String)
  case notFound(String)
  case invalidInput(String)
  case eventKit(String)
  /// The command line itself is wrong.
  case usage(String)

  var errorDescription: String? {
    switch self {
    case .permissionDenied(let message): "Permission denied: \(message)"
    case .notFound(let message): "Not found: \(message)"
    case .invalidInput(let message): "Invalid input: \(message)"
    case .eventKit(let message): "EventKit error: \(message)"
    case .usage(let message): message
    }
  }

  var exitCode: Int32 {
    if case .usage = self { return EX_USAGE }
    return EXIT_FAILURE
  }
}
