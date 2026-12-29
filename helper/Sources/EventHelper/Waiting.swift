import Foundation
import os

/// Runs a callback-based EventKit call and waits for its answer.
///
/// The helper does one thing and exits, so blocking the main thread is simpler
/// than concurrency. Returns `nil` when the time is up.
func waitForAnswer<Answer: Sendable>(
  timeout: DispatchTime = .distantFuture,
  _ start: (@escaping @Sendable (Answer) -> Void) -> Void
) -> Answer? {
  let box = OSAllocatedUnfairLock<Answer?>(initialState: nil)
  let done = DispatchSemaphore(value: 0)
  start { answer in
    box.withLock { $0 = answer }
    done.signal()
  }
  guard done.wait(timeout: timeout) == .success else { return nil }
  return box.withLock { $0 }
}
