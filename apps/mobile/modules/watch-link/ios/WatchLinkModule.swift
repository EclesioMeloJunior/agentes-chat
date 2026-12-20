import ExpoModulesCore
import WatchConnectivity

/// The Apple Watch app's session (ADR 0279). The iPhone app hands the watch what it needs to talk to the server on its
/// own: the server's address, the session cookie and the person's language, as WatchConnectivity's application context
/// (the latest one wins, delivered when the watch wakes), and answers the watch when it asks again (a new install, a
/// session refused). Signing out hands over an empty context, and the watch forgets its session.
public class WatchLinkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchLink")

    OnCreate {
      WatchLinkSession.shared.start()
    }

    // The session for the watch: `server`, `cookie`, `locale` (strings). Kept, and sent once the link is up.
    Function("share") { (context: [String: String]) in
      WatchLinkSession.shared.share(context)
    }

    // Signed out: the watch forgets its session.
    Function("clear") {
      WatchLinkSession.shared.share(nil)
    }

    // Whether a watch is paired and has the app: what Settings shows.
    Function("status") { () -> [String: Bool] in
      WatchLinkSession.shared.status()
    }
  }
}

/// The WatchConnectivity session on the iPhone, one for the app.
final class WatchLinkSession: NSObject, WCSessionDelegate {
  static let shared = WatchLinkSession()

  private let lock = NSLock()
  /// The latest context the app gave (nil: signed out), sent when the session is active.
  private var latest: [String: Any]? = nil
  private var given = false

  func start() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil {
      session.delegate = self
      session.activate()
    }
  }

  func share(_ context: [String: String]?) {
    lock.lock()
    var next: [String: Any] = context ?? ["signedOut": "1"]
    // Always new, so WatchConnectivity never drops it as the same context sent twice.
    next["at"] = String(Int(Date().timeIntervalSince1970 * 1000))
    latest = next
    given = true
    lock.unlock()
    send()
  }

  func status() -> [String: Bool] {
    guard WCSession.isSupported() else { return ["paired": false, "installed": false] }
    let session = WCSession.default
    guard session.activationState == .activated else { return ["paired": false, "installed": false] }
    return ["paired": session.isPaired, "installed": session.isWatchAppInstalled]
  }

  private func current() -> [String: Any]? {
    lock.lock()
    defer { lock.unlock() }
    return given ? latest : nil
  }

  private func send() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled,
      let context = current()
    else { return }
    try? session.updateApplicationContext(context)
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    send()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // A watch switched for another: talk to the new one.
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    send()
  }

  /// The watch asks for the session (a new install, a session the server refused).
  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    replyHandler(current() ?? [:])
  }
}
