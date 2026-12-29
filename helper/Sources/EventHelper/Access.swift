import CoreGraphics
import EventKit

/// Checks the permission of macOS before each command, and asks for it once.
enum Access {
  case reminders
  case calendars

  /// The server finds the permission domain by this word.
  private var domain: String { self == .reminders ? "Reminders" : "Calendar" }
  private var settingsPane: String { self == .reminders ? "Reminders" : "Calendars" }
  private var entityType: EKEntityType { self == .reminders ? .reminder : .event }

  /// Runs `body` with a store that may read and change the data of this domain.
  ///
  /// Events and reminders lose their fields when their store is gone, and Swift
  /// may release it after its last use. So convert them inside `body`.
  func withStore<Answer>(_ body: (EKEventStore) throws -> Answer) throws -> Answer {
    let store = try openStore()
    return try withExtendedLifetime(store) { try body(store) }
  }

  private func openStore() throws -> EKEventStore {
    let store = EKEventStore()
    switch EKEventStore.authorizationStatus(for: entityType) {
    case .fullAccess: break
    case .notDetermined: try ask(store)
    case .denied: throw denied
    case .restricted:
      throw HelperError.permissionDenied("\(domain) access is restricted by system policy.")
    case .writeOnly:
      throw HelperError.permissionDenied(
        "\(domain) access is write-only. Allow full access in \(settings).")
    @unknown default:
      throw HelperError.permissionDenied("\(domain) access has an unknown status.")
    }
    return store
  }

  private var settings: String {
    "System Settings > Privacy & Security > \(settingsPane)"
  }

  private var denied: HelperError {
    .permissionDenied("\(domain) access was denied. Please grant access in \(settings).")
  }

  private func ask(_ store: EKEventStore) throws {
    // Without a window session, such as over SSH, the question never appears.
    guard CGSessionCopyCurrentDictionary() != nil else {
      throw HelperError.permissionDenied(
        "\(domain) access needs a question that macOS can only show in a logged-in session.")
    }
    let timeout = Self.timeoutMilliseconds(ProcessInfo.processInfo.environment)
    let answer: (granted: Bool, error: String?)? = waitForAnswer(
      timeout: .now() + .milliseconds(timeout)
    ) { finish in
      let handler: @Sendable (Bool, (any Error)?) -> Void = {
        finish(($0, $1?.localizedDescription))
      }
      switch self {
      case .reminders: store.requestFullAccessToReminders(completion: handler)
      case .calendars: store.requestFullAccessToEvents(completion: handler)
      }
    }
    guard let answer else {
      throw HelperError.permissionDenied(
        "\(domain) access was not answered in time. Grant access in \(settings), "
          + "or raise EVENT_PERMISSION_TIMEOUT_MS.")
    }
    if let error = answer.error {
      throw HelperError.permissionDenied("\(domain) access could not be requested: \(error)")
    }
    guard answer.granted else { throw denied }
  }

  /// Shorter than the 30 s after which the server stops the helper, so that
  /// the server gets this error and not a silent end.
  static func timeoutMilliseconds(_ environment: [String: String]) -> Int {
    let hour = 3_600_000
    guard let value = environment["EVENT_PERMISSION_TIMEOUT_MS"].flatMap(Int.init), value > 0
    else { return 15_000 }
    return min(value, hour)
  }
}
