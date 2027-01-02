import Foundation

/// The phone's state, as mobile/src/watch/state.ts writes it. Change both
/// together. Weights are in the display unit (minutes for cardio).
struct PhoneState: Codable, Equatable {
  struct LoggedSet: Codable, Equatable {
    var id: Int?
    var weight: Double
    var reps: Int
    var planned: Bool
    var pr: Bool
    /// The tap time in epoch milliseconds, or 0 for a planned set.
    var at: Double
  }

  struct Form: Codable, Equatable {
    var weight: Double
    var reps: Int
  }

  struct Defaults: Codable, Equatable {
    var lift: Form
    var cardio: Form
  }

  struct Exercise: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var category: String
    var cardio: Bool
    var form: Form
    var sets: [LoggedSet]
  }

  /// The phone's "Last time" card.
  struct History: Codable, Equatable {
    struct Session: Codable, Equatable {
      var date: String
      var sets: [Form]
    }

    struct Record: Codable, Equatable {
      var weight: Double
      var reps: Int
      var date: String
    }

    var last: Session?
    var top: [Record]
  }

  struct LibraryItem: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var category: String
    var cardio: Bool
    var form: Form?
    var history: History?
    var ago: Int?
  }

  struct Category: Codable, Equatable, Identifiable {
    var id: String
    var label: String
    var color: String
  }

  struct Theme: Codable, Equatable {
    var light: Bool
    var background: String
    var foreground: String
    var muted: String
    var primary: String?
    var secondary: String
    var destructive: String
    var prText: String
    var overlay: String
  }

  struct RestTimer: Codable, Equatable {
    var name: String
    var startedAt: Double
    var endsAt: Double
  }

  var version: Int
  var account: String?
  var date: String
  var unit: String
  var step: Double
  /// Where the form starts for an exercise with no history.
  var defaults: Defaults
  var cutoffS: Double
  var lastSetAt: Double?
  var timer: RestTimer?
  var theme: Theme
  var categories: [Category]
  var exercises: [Exercise]
  var library: [LibraryItem]
  var rejected: [String]
}

/// Normalized and ordered once per library update, including dictation-friendly matches.
struct ExerciseSearch {
  private struct Row {
    let item: PhoneState.LibraryItem
    let name: String
    let compactName: String
  }

  private let rows: [Row]

  init(_ library: [PhoneState.LibraryItem]) {
    rows = library
      .sorted { ($0.ago ?? .max, $0.name) < ($1.ago ?? .max, $1.name) }
      .map { item in
        let words = Self.words(item.name)
        return Row(item: item, name: words.joined(separator: " "), compactName: words.joined())
      }
  }

  func matching(_ query: String, category: String? = nil) -> [PhoneState.LibraryItem] {
    let wanted = Self.words(query)
    guard !wanted.isEmpty else { return [] }
    let compact = wanted.joined()
    return rows.compactMap { row in
      guard category == nil || row.item.category == category else { return nil }
      return wanted.allSatisfy { row.name.contains($0) } || row.compactName.contains(compact)
        ? row.item : nil
    }
  }

  private static func words(_ text: String) -> [String] {
    text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
      .split { !$0.isLetter && !$0.isNumber }.map(String.init)
  }
}

/// Something done on the watch that the phone has not saved yet, as
/// mobile/src/watch/entries.ts reads it.
struct Entry: Codable, Equatable, Identifiable {
  enum Kind: String, Codable { case set, edit, delete, reset, stop }

  var id: String
  var kind: Kind
  var account: String
  var at: Double
  var date: String
  /// The exercise, for a set, a change to one, and for the timer's label.
  var name: String
  var exerciseId: Int?
  /// The set an edit or a delete is about: its tap time, and its id on the
  /// phone unless the phone had not confirmed it yet.
  var target: Double?
  var setId: Int?
  var weight: Double?
  var unit: String?
  var reps: Int?

  /// The phone often confirms in a moment, so the watch only shows an entry as
  /// waiting after this long.
  static let lateAfterMs = 10_000.0

  func isLate(_ nowMs: Double) -> Bool { nowMs - at >= Self.lateAfterMs }
}

/// Picks which waiting entries to send. Pure, so it can be checked without a
/// watch.
struct Outbox {
  /// The phone names only the last entries it saved (savedLimit in
  /// WatchLinkModule.swift). With more than that unconfirmed, the watch would
  /// never hear about the oldest, and would send a set again after its delete.
  static let limit = 100

  /// Handed over since the app started, and not confirmed yet.
  private var sent = Set<String>()

  /// The oldest entries, without those already handed over unless `resend`.
  mutating func take(_ waiting: [Entry], resend: Bool) -> [Entry] {
    let open = waiting.prefix(Self.limit)
    let next = open.filter { resend || !sent.contains($0.id) }
    sent = Set(open.map(\.id))
    return next
  }

  /// The system gave up on this one, so the next send includes it again.
  mutating func failed(_ id: String) { sent.remove(id) }
}

/// The day as the watch shows it: the phone's last state with the waiting
/// entries on top. Pure, so it can be checked without a watch.
struct DayView: Equatable {
  struct Row: Equatable, Identifiable {
    var id: String
    /// The tap time, or 0 for a planned set.
    var at: Double
    var setId: Int?
    var weight: Double
    var reps: Int
    var planned: Bool
    var pr: Bool
    /// Not saved on the phone yet, for long enough to show it.
    var waiting: Bool
  }

  struct Exercise: Equatable, Identifiable {
    var id: Int
    var name: String
    var category: String
    var cardio: Bool
    var rows: [Row]
    var form: PhoneState.Form

    var done: Int { rows.filter { !$0.planned }.count }

    /// The next set starts from the next planned one, else from the last one.
    mutating func seedForm() {
      guard let from = rows.first(where: \.planned) ?? rows.last else { return }
      form = .init(weight: from.weight, reps: from.reps)
    }
  }

  var date: String
  var exercises: [Exercise]
  var timer: PhoneState.RestTimer?

  /// A workout that crosses midnight keeps its day for this long after the
  /// last set (RECENT_SET_MS in mobile/src/state/dayRollover.ts).
  private static let recentSetMs = 4.0 * 60 * 60 * 1000

  private static func rowId(_ at: Double) -> String { "at-\(Int64(at))" }

  static func workoutDate(state: PhoneState, waiting: [Entry], now: Date, today: String) -> String {
    if state.date == today { return today }
    var lastSetAt = state.lastSetAt ?? 0
    for entry in waiting where entry.kind == .set && entry.date == state.date {
      lastSetAt = max(lastSetAt, entry.at)
    }
    return lastSetAt > 0 && now.timeIntervalSince1970 * 1000 - lastSetAt < recentSetMs
      ? state.date : today
  }

  init(state: PhoneState, waiting: [Entry], now: Date, today: String) {
    let nowMs = now.timeIntervalSince1970 * 1000
    let day = Self.workoutDate(state: state, waiting: waiting, now: now, today: today)
    date = day

    var list = (day == state.date ? state.exercises : []).map { e in
      var seenTimes = Set<Double>()
      return Exercise(
        id: e.id, name: e.name, category: e.category, cardio: e.cardio,
        rows: e.sets.enumerated().map { i, s in
          // The same name before and after the phone confirms a set, so its
          // row stays put. Imported sets can share a time.
          let shared = !s.planned && !seenTimes.insert(s.at).inserted
          let id = s.planned ? "planned-\(i)" : Self.rowId(s.at) + (shared ? "-\(i)" : "")
          return Row(
            id: id, at: s.at, setId: s.id, weight: s.weight, reps: s.reps, planned: s.planned,
            pr: s.pr, waiting: false)
        },
        form: e.form)
    }

    var deleted = Set<Double>()
    for entry in waiting where entry.date == day {
      if entry.kind == .edit || entry.kind == .delete {
        guard let e = list.firstIndex(where: { $0.id == entry.exerciseId }),
          let r = list[e].rows.firstIndex(where: {
            !$0.planned && $0.at == entry.target
              && (entry.setId == nil || $0.setId == nil || $0.setId == entry.setId)
          })
        else { continue }
        if entry.kind == .delete {
          deleted.insert(list[e].rows[r].at)
          list[e].rows.remove(at: r)
          // The phone hides an exercise with nothing in it.
          if list[e].rows.isEmpty { list.remove(at: e) } else { list[e].seedForm() }
        } else if let weight = entry.weight, let reps = entry.reps {
          list[e].rows[r].weight = weight
          list[e].rows[r].reps = reps
          list[e].rows[r].pr = false
          list[e].rows[r].waiting = entry.isLate(nowMs)
          list[e].seedForm()
        }
        continue
      }
      guard entry.kind == .set, let id = entry.exerciseId, let weight = entry.weight,
        let reps = entry.reps
      else { continue }
      let row = Row(
        id: Self.rowId(entry.at), at: entry.at, setId: nil, weight: weight, reps: reps,
        planned: false, pr: false, waiting: entry.isLate(nowMs))
      let index: Int
      if let found = list.firstIndex(where: { $0.id == id }) {
        index = found
      } else {
        let item = state.library.first { $0.id == id }
        list.append(
          Exercise(
            id: id, name: item?.name ?? entry.name, category: item?.category ?? "",
            cardio: item?.cardio ?? false, rows: [], form: .init(weight: weight, reps: reps)))
        index = list.count - 1
      }
      // The next planned set is logged in place, as on the phone.
      if let planned = list[index].rows.firstIndex(where: \.planned) {
        list[index].rows[planned] = row
      } else {
        list[index].rows.append(row)
      }
      list[index].seedForm()
    }
    exercises = list

    // The newest thing done on the watch decides, until the phone has it.
    var rest = state.timer
    if let start = rest?.startedAt, deleted.contains(start) {
      // Its set is gone: count from the newest one left, as the phone will.
      rest = nil
      for e in list {
        for row in e.rows where row.at > (rest?.startedAt ?? 0) {
          rest = .init(name: e.name, startedAt: row.at, endsAt: row.at + state.cutoffS * 1000)
        }
      }
    }
    let marks = waiting.filter {
      $0.date == day && $0.kind != .edit && $0.kind != .delete && !deleted.contains($0.at)
    }
    if let last = marks.max(by: { $0.at < $1.at }), last.at > (rest?.startedAt ?? 0) {
      rest = last.kind == .stop
        ? nil
        : .init(name: last.name, startedAt: last.at, endsAt: last.at + state.cutoffS * 1000)
    }
    if let r = rest, r.endsAt <= nowMs { rest = nil }
    timer = rest
  }
}
