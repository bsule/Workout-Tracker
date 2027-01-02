import ExpoModulesCore
import UIKit
import WatchConnectivity

/// The phone's side of the watch connection. It only carries JSON: what the
/// strings mean is decided in mobile/src/watch and mobile/targets/watch.
public class WatchLinkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchLinkModule")

    Events("onReceive")

    OnCreate {
      WatchLinkSession.shared.onReceive = { [weak self] alreadySaved in
        self?.sendEvent("onReceive", ["alreadySaved": alreadySaved])
      }
    }

    OnDestroy {
      WatchLinkSession.shared.onReceive = nil
    }

    Function("isActive") { WatchLinkSession.shared.isActive }

    Function("pending") { WatchLinkSession.shared.pending() }

    Function("acknowledge") { (ids: [String]) in
      WatchLinkSession.shared.acknowledge(ids)
    }

    Function("publish") { (json: String, urgent: Bool) in
      WatchLinkSession.shared.publish(json, urgent: urgent)
    }

    Function("started") { WatchLinkSession.shared.runStarted() }

    Function("finished") { WatchLinkSession.shared.endBackgroundWork() }
  }
}

/// Starts the connection at launch. iOS can launch the app in the background
/// for a watch message, before any JavaScript runs.
public class WatchLinkAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    WatchLinkSession.shared.activate()
    return true
  }
}

final class WatchLinkSession: NSObject, WCSessionDelegate {
  static let shared = WatchLinkSession()

  var onReceive: ((Bool) -> Void)?

  private let lock = NSLock()
  private let defaults = UserDefaults.standard
  /// Entries JavaScript has not saved yet, oldest first: [[id, json]].
  private let inboxKey = "lift.watch.inbox"
  /// The last entries saved, so a late second delivery is not queued again
  /// and the watch knows which ones it can drop.
  private let savedKey = "lift.watch.saved"
  private let savedLimit = 200

  /// How often the watch was heard, and how much of that the current run
  /// covers. A run that ends must not end the time a later entry needs.
  /// Both are guarded by `lock`.
  private var heard = 0
  private var covered = 0

  /// Main thread only.
  private var background = UIBackgroundTaskIdentifier.invalid

  private var session: WCSession? { WCSession.isSupported() ? WCSession.default : nil }

  func activate() {
    session?.delegate = self
    session?.activate()
  }

  var isActive: Bool {
    guard let session, session.activationState == .activated else { return false }
    return session.isPaired && session.isWatchAppInstalled
  }

  // MARK: Entries from the watch

  func pending() -> [[String: String]] {
    lock.lock()
    defer { lock.unlock() }
    return inbox().map { ["id": $0[0], "json": $0[1]] }
  }

  func acknowledge(_ ids: [String]) {
    lock.lock()
    defer { lock.unlock() }
    defaults.set(inbox().filter { !ids.contains($0[0]) }, forKey: inboxKey)
    defaults.set(Array((saved() + ids).suffix(savedLimit)), forKey: savedKey)
  }

  private func inbox() -> [[String]] {
    (defaults.array(forKey: inboxKey) as? [[String]] ?? []).filter { $0.count == 2 }
  }

  private func saved() -> [String] { defaults.stringArray(forKey: savedKey) ?? [] }

  private func receive(_ message: [String: Any]) {
    var alreadySaved = false
    if let id = message["id"] as? String, let json = message["json"] as? String {
      lock.lock()
      var entries = inbox()
      alreadySaved = saved().contains(id)
      if !alreadySaved, !entries.contains(where: { $0[0] == id }) {
        entries.append([id, json])
        defaults.set(entries, forKey: inboxKey)
      }
      lock.unlock()
    }
    notify(alreadySaved: alreadySaved)
  }

  private func notify(alreadySaved: Bool = false) {
    // Counted before the background time begins: see endBackgroundWork.
    lock.lock()
    heard += 1
    lock.unlock()
    beginBackgroundWork()
    onReceive?(alreadySaved)
  }

  // MARK: State for the watch

  func publish(_ json: String, urgent: Bool) {
    guard let session, isActive else { return }
    lock.lock()
    let saved = self.saved()
    lock.unlock()
    let payload: [String: Any] = [
      "state": json,
      "saved": saved,
      "sentAt": Date().timeIntervalSince1970 * 1000,
    ]
    // The latest state always arrives in the end, even if the watch app is
    // closed now. The message is the fast path while it is open.
    do {
      try session.updateApplicationContext(payload)
    } catch {
      NSLog("[WatchLink] state not queued: \(error.localizedDescription)")
    }
    if session.isReachable {
      session.sendMessage(payload, replyHandler: nil, errorHandler: { _ in })
    }
    if urgent, session.isComplicationEnabled, session.remainingComplicationUserInfoTransfers > 0 {
      session.transferCurrentComplicationUserInfo(payload)
    }
  }

  // MARK: Time to save in the background

  private func beginBackgroundWork() {
    DispatchQueue.main.async {
      guard self.background == .invalid else { return }
      self.background = UIApplication.shared.beginBackgroundTask(withName: "Save watch sets") {
        self.endOnMain()
      }
    }
  }

  func runStarted() {
    lock.lock()
    covered = heard
    lock.unlock()
  }

  /// Something heard after the run started has its own run coming, which ends
  /// the time instead.
  func endBackgroundWork() {
    DispatchQueue.main.async {
      self.lock.lock()
      let done = self.covered == self.heard
      self.lock.unlock()
      if done { self.endOnMain() }
    }
  }

  private func endOnMain() {
    guard background != .invalid else { return }
    UIApplication.shared.endBackgroundTask(background)
    background = .invalid
  }

  // MARK: WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if activationState == .activated { notify() }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// The user switched to another watch.
  func sessionDidDeactivate(_ session: WCSession) { session.activate() }

  func sessionWatchStateDidChange(_ session: WCSession) { notify() }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    // On disk before the reply: the reply tells the watch it was delivered.
    receive(message)
    replyHandler([:])
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    receive(message)
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    receive(userInfo)
  }
}
