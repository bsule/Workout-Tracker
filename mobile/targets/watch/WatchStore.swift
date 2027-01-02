import Foundation
import SwiftUI
import UserNotifications
import WatchConnectivity
import WatchKit
import WidgetKit

/// Everything the screens read. The phone owns the workouts: this keeps its
/// last state and the entries it has not saved yet, both on disk, so the
/// watch works with the phone out of reach.
@MainActor
final class WatchStore: NSObject, ObservableObject {
  static let shared = WatchStore()

  @Published private(set) var state: PhoneState? {
    didSet {
      if oldValue?.library != state?.library { exerciseSearch = ExerciseSearch(state?.library ?? []) }
    }
  }
  private(set) var exerciseSearch = ExerciseSearch([])
  @Published private(set) var waiting: [Entry] = []
  @Published private(set) var day: DayView?
  /// Something has waited for the phone long enough to tell the user.
  @Published private(set) var phoneIsLate = false
  /// A set the phone could not save, to tell the user about once.
  @Published var problem: String?
  /// Seconds of rest before a buzz. 0 is off.
  @Published private(set) var goalS: Int

  private var sentAt: Double = 0
  private var outbox = Outbox()
  private let defaults = UserDefaults.standard
  /// When the buzz is set for, nil for none. `unknown` makes `schedule` set or
  /// cancel it again: an earlier launch may have left one waiting.
  private var scheduledFor: Double? = unknown
  private static let unknown = -1.0
  private var expiry: Task<Void, Never>?
  private var expiresAt: Double?
  private var lateCheck: Task<Void, Never>?
  private lazy var lastFace = FaceData.load()

  private override init() {
    goalS = UserDefaults.standard.integer(forKey: "goalS")
    super.init()
    if let data = defaults.data(forKey: "state") {
      state = try? JSONDecoder().decode(PhoneState.self, from: data)
    }
    exerciseSearch = ExerciseSearch(state?.library ?? [])
    if let data = defaults.data(forKey: "waiting") {
      waiting = (try? JSONDecoder().decode([Entry].self, from: data)) ?? []
    }
    sentAt = defaults.double(forKey: "sentAt")
    refresh()
  }

  /// The signed-in account's waiting entries. Another account's stay queued
  /// until it signs in again.
  var waitingHere: [Entry] { waiting.filter { $0.account == state?.account } }

  /// Of those, the sets and changes to sets, which the user is told about.
  var waitingSets: [Entry] { waitingHere.filter { $0.kind != .reset && $0.kind != .stop } }

  func category(_ id: String) -> PhoneState.Category? { state?.categories.first { $0.id == id } }

  func activate() {
    UNUserNotificationCenter.current().delegate = self
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// The app came to the front: the day may be new, and the phone may have
  /// news or sets to collect.
  func opened() {
    refresh()
    flush(resend: true)
    let session = WCSession.default
    if session.activationState == .activated, session.isReachable {
      session.sendMessage(["hello": true], replyHandler: { _ in }, errorHandler: { _ in })
    }
  }

  // MARK: Actions

  func logSet(_ exercise: DayView.Exercise, weight: Double, reps: Int) {
    guard let state else { return }
    add(.set, name: exercise.name) {
      $0.exerciseId = exercise.id
      $0.weight = weight
      $0.unit = state.unit
      $0.reps = reps
    }
  }

  func editSet(_ row: DayView.Row, of exercise: DayView.Exercise, weight: Double, reps: Int) {
    guard let state else { return }
    add(.edit, name: exercise.name) {
      $0.exerciseId = exercise.id
      $0.target = row.at
      $0.setId = row.setId
      $0.weight = weight
      $0.unit = state.unit
      $0.reps = reps
    }
  }

  func deleteSet(_ row: DayView.Row, of exercise: DayView.Exercise) {
    add(.delete, name: exercise.name) {
      $0.exerciseId = exercise.id
      $0.target = row.at
      $0.setId = row.setId
    }
  }

  func resetTimer() { add(.reset, name: day?.timer?.name ?? "") { _ in } }

  func stopTimer() { add(.stop, name: day?.timer?.name ?? "") { _ in } }

  func setGoal(_ seconds: Int) {
    goalS = seconds
    defaults.set(seconds, forKey: "goalS")
    if seconds > 0 {
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in
        Task { @MainActor in
          self.scheduledFor = Self.unknown
          self.refresh()
        }
      }
    }
    refresh()
  }

  private func add(_ kind: Entry.Kind, name: String, fill: (inout Entry) -> Void) {
    guard let state, let account = state.account else { return }
    let date = Date()
    let workoutDate = DayView.workoutDate(state: state, waiting: waitingHere, now: date, today: dayString(date))
    // Whole milliseconds, and never the same twice: the phone recognises a
    // set it already has by this time.
    let now = (date.timeIntervalSince1970 * 1000).rounded(.down)
    let at = max(now, (waiting.last?.at ?? 0) + 1)
    var entry = Entry(
      id: UUID().uuidString, kind: kind, account: account, at: at,
      date: workoutDate, name: name)
    fill(&entry)
    waiting.append(entry)
    saveWaiting()
    refresh()
    flush()
  }

  // MARK: The phone

  /// Sends what is new, or with `resend` also what the phone has not confirmed.
  /// Sending twice is safe: the phone drops an id it already has.
  private func flush(resend: Bool = false) {
    let session = WCSession.default
    guard session.activationState == .activated else { return }
    let queued = Set(session.outstandingUserInfoTransfers.compactMap { $0.userInfo["id"] as? String })
    // Only this account's: the phone cannot confirm another's until it signs in.
    for entry in outbox.take(waitingHere, resend: resend) {
      guard let data = try? JSONEncoder().encode(entry), let json = String(data: data, encoding: .utf8)
      else { continue }
      let message: [String: Any] = ["id": entry.id, "json": json]
      // The queued copy is the guarantee; the message is the fast path.
      if !queued.contains(entry.id) { session.transferUserInfo(message) }
      if session.isReachable {
        session.sendMessage(message, replyHandler: { _ in }, errorHandler: { _ in })
      }
    }
  }

  fileprivate func receive(_ next: PhoneState, data: Data, saved: [String], sentAt: Double) {
    // The same state can come by two routes, and an older one can come last.
    guard sentAt > self.sentAt else { return }
    self.sentAt = sentAt
    defaults.set(sentAt, forKey: "sentAt")
    defaults.set(data, forKey: "state")

    let savedIDs = Set(saved)
    let gone = waiting.filter { savedIDs.contains($0.id) }
    if let lost = gone.first(where: { next.rejected.contains($0.id) }) {
      problem = lost.kind == .edit
        ? "Your iPhone couldn't change a set of \(lost.name). It may have been deleted."
        : "Your iPhone couldn't save a set of \(lost.name). The exercise may have been deleted."
    }
    if !gone.isEmpty {
      waiting.removeAll { savedIDs.contains($0.id) }
      saveWaiting()
    }
    let stateChanged = state != next
    if stateChanged { state = next }
    if stateChanged || !gone.isEmpty { refresh() }
    // Confirmed entries make room for the next, and the account may be new.
    flush()
  }

  private func saveWaiting() {
    defaults.set(try? JSONEncoder().encode(waiting), forKey: "waiting")
  }

  // MARK: What follows from the state

  /// Rebuilds the day, then the watch face circle and the buzz if they changed.
  func refresh() {
    let now = Date()
    checkLate(now: now)
    guard let state, state.account != nil else {
      if day != nil { day = nil }
      updateFace(nil)
      schedule(nil)
      scheduleExpiry(nil, now: now)
      return
    }
    let next = DayView(state: state, waiting: waitingHere, now: now, today: dayString(now))
    if next != day { day = next }
    updateFace(next)
    schedule(next.timer)
    scheduleExpiry(next.timer?.endsAt, now: now)
  }

  /// Refreshes again when the next waiting entry becomes late.
  private func checkLate(now: Date) {
    let nowMs = now.timeIntervalSince1970 * 1000
    let sets = state?.account == nil ? [] : waitingSets
    let late = sets.contains { $0.isLate(nowMs) }
    if late != phoneIsLate { phoneIsLate = late }

    lateCheck?.cancel()
    lateCheck = nil
    guard let next = sets.filter({ !$0.isLate(nowMs) }).map(\.at).min() else { return }
    let wait = (next + Entry.lateAfterMs - nowMs) / 1000 + 0.1
    lateCheck = Task { [weak self] in
      try? await Task.sleep(for: .seconds(wait))
      guard !Task.isCancelled else { return }
      self?.refresh()
    }
  }

  private func scheduleExpiry(_ end: Double?, now: Date) {
    guard expiresAt != end else { return }
    expiresAt = end
    expiry?.cancel()
    expiry = nil
    // The timer goes away at its cutoff, also when nobody touches the app.
    if let end {
      let wait = max(0, end / 1000 - now.timeIntervalSince1970) + 0.1
      expiry = Task { [weak self] in
        try? await Task.sleep(for: .seconds(wait))
        guard !Task.isCancelled, let self else { return }
        self.expiresAt = nil
        self.refresh()
      }
    }
  }

  private func updateFace(_ day: DayView?) {
    let face = FaceData(
      startedAt: day?.timer.map { Date(timeIntervalSince1970: $0.startedAt / 1000) },
      endsAt: day?.timer.map { Date(timeIntervalSince1970: $0.endsAt / 1000) },
      goalS: goalS)
    guard face != lastFace else { return }
    face.save()
    lastFace = face
    WidgetCenter.shared.reloadTimelines(ofKind: FaceData.widgetKind)
  }

  /// A local notification, so the buzz comes with the app closed too.
  private func schedule(_ timer: PhoneState.RestTimer?) {
    let due = timer.flatMap { goalS > 0 ? $0.startedAt / 1000 + Double(goalS) : nil }
    guard due != scheduledFor else { return }
    scheduledFor = due
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: ["rest"])
    guard let due, let timer else { return }
    let delay = due - Date().timeIntervalSince1970
    guard delay > 0.5 else { return }
    let content = UNMutableNotificationContent()
    content.title = "Rest done"
    content.body = timer.name.isEmpty ? "Time for your next set." : "\(timer.name): time for your next set."
    content.sound = .default
    center.add(
      UNNotificationRequest(
        identifier: "rest", content: content,
        trigger: UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)))
  }
}

extension WatchStore: WCSessionDelegate {
  nonisolated private func take(_ payload: [String: Any]) {
    guard let json = payload["state"] as? String, let sentAt = payload["sentAt"] as? Double else { return }
    let saved = payload["saved"] as? [String] ?? []
    Task.detached(priority: .utility) { [weak self] in
      let data = Data(json.utf8)
      guard let next = try? JSONDecoder().decode(PhoneState.self, from: data) else { return }
      await self?.receive(next, data: data, saved: saved, sentAt: sentAt)
    }
  }

  nonisolated func session(
    _ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?
  ) {
    take(session.receivedApplicationContext)
    Task { @MainActor in self.opened() }
  }

  nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
    guard session.isReachable else { return }
    Task { @MainActor in self.opened() }
  }

  nonisolated func session(
    _ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?
  ) {
    guard error != nil, let id = userInfoTransfer.userInfo["id"] as? String else { return }
    Task { @MainActor in self.outbox.failed(id) }
  }

  nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    take(context)
  }

  nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    take(message)
  }

  nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    take(userInfo)
  }
}

extension WatchStore: UNUserNotificationCenterDelegate {
  /// The app is open: buzz, with no banner over the form.
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    Task { @MainActor in WKInterfaceDevice.current().play(.notification) }
    done([])
  }
}
