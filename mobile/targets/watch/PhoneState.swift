import Foundation

/// The phone's state, as mobile/src/watch/state.ts writes it. Change both
/// together. Weights are in the display unit (minutes for cardio).
struct PhoneState: Codable, Equatable {
  struct LoggedSet: Codable, Equatable {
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

  struct LibraryItem: Codable, Equatable, Identifiable {
    var id: Int
    var name: String
    var category: String
    var cardio: Bool
    var form: Form?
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

/// Something done on the watch that the phone has not saved yet, as
/// mobile/src/watch/entries.ts reads it.
struct Entry: Codable, Equatable, Identifiable {
  enum Kind: String, Codable { case set, reset, stop }

  var id: String
  var kind: Kind
  var account: String
  var at: Double
  var date: String
  /// The exercise, for a set and for the timer's label.
  var name: String
  var exerciseId: Int?
  var weight: Double?
  var unit: String?
  var reps: Int?
}

/// The day as the watch shows it: the phone's last state with the waiting
/// entries on top. Pure, so it can be checked without a watch.
struct DayView: Equatable {
  struct Row: Equatable, Identifiable {
    var id: String
    var weight: Double
    var reps: Int
    var planned: Bool
    var pr: Bool
    /// Not saved on the phone yet.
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
  }

  var date: String
  var exercises: [Exercise]
  var timer: PhoneState.RestTimer?

  var setsDone: Int { exercises.reduce(0) { $0 + $1.done } }

  /// A workout that crosses midnight keeps its day for this long after the
  /// last set (RECENT_SET_MS in mobile/src/state/dayRollover.ts).
  private static let recentSetMs = 4.0 * 60 * 60 * 1000

  init(state: PhoneState, waiting: [Entry], now: Date, today: String) {
    let nowMs = now.timeIntervalSince1970 * 1000
    let lastOnDay = waiting.filter { $0.kind == .set && $0.date == state.date }.map(\.at).max()
    let lastSetAt = max(state.lastSetAt ?? 0, lastOnDay ?? 0)
    let keepsDay = state.date == today || (lastSetAt > 0 && nowMs - lastSetAt < Self.recentSetMs)
    let day = keepsDay ? state.date : today
    date = day

    var list = (keepsDay ? state.exercises : []).map { e in
      Exercise(
        id: e.id, name: e.name, category: e.category, cardio: e.cardio,
        rows: e.sets.enumerated().map { i, s in
          Row(
            id: s.planned ? "planned-\(i)" : "at-\(Int64(s.at))-\(i)", weight: s.weight, reps: s.reps,
            planned: s.planned, pr: s.pr, waiting: false)
        },
        form: e.form)
    }

    for entry in waiting where entry.kind == .set && entry.date == day {
      guard let id = entry.exerciseId, let weight = entry.weight, let reps = entry.reps else { continue }
      let row = Row(id: entry.id, weight: weight, reps: reps, planned: false, pr: false, waiting: true)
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
      // The next set starts from the next planned one, else from this one.
      let next = list[index].rows.first(where: \.planned)
      list[index].form = .init(weight: next?.weight ?? weight, reps: next?.reps ?? reps)
    }
    exercises = list

    // The newest thing done on the watch decides, until the phone has it.
    var rest = state.timer
    if let last = waiting.filter({ $0.date == day }).max(by: { $0.at < $1.at }),
      last.at > (state.timer?.startedAt ?? 0)
    {
      rest = last.kind == .stop
        ? nil
        : .init(name: last.name, startedAt: last.at, endsAt: last.at + state.cutoffS * 1000)
    }
    if let r = rest, r.endsAt <= nowMs { rest = nil }
    timer = rest
  }
}
