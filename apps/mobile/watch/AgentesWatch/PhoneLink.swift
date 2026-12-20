import Foundation
import WatchConnectivity

/// The watch's side of WatchConnectivity (ADR 0279): the session the iPhone hands over (modules/watch-link), as its
/// application context, kept in the shared keychain; asked for again while the phone is reachable when the watch has
/// none or the server refused it.
final class PhoneLink: NSObject, WCSessionDelegate {
  static let shared = PhoneLink()

  /// Called on the main actor with each session handed over (nil: signed out on the iPhone).
  @MainActor var onSession: (@MainActor (WatchSession?) -> Void)?

  func start() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    if session.delegate == nil {
      session.delegate = self
      session.activate()
    }
  }

  /// Asks the iPhone for its session now (it answers only while reachable: its app running or woken).
  func ask() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isReachable else { return }
    session.sendMessage(["ask": "session"], replyHandler: { [weak self] reply in
      self?.apply(reply)
    }, errorHandler: nil)
  }

  private func apply(_ context: [String: Any]) {
    if context["signedOut"] != nil {
      deliver(nil)
      return
    }
    guard let server = context["server"] as? String, let cookie = context["cookie"] as? String,
      !server.isEmpty, !cookie.isEmpty
    else { return }
    deliver(WatchSession(server: server, cookie: cookie, locale: context["locale"] as? String))
  }

  private func deliver(_ session: WatchSession?) {
    Task { @MainActor in
      if WatchKeychain.session != session { WatchKeychain.session = session }
      PhoneLink.shared.onSession?(session)
    }
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    let context = session.receivedApplicationContext
    if context.isEmpty {
      if WatchKeychain.session == nil { ask() }
    } else {
      apply(context)
    }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    apply(applicationContext)
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    if session.isReachable, WatchKeychain.session == nil { ask() }
  }
}
