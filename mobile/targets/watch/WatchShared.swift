// KEEP IN SYNC: targets/watch/WatchShared.swift and
// targets/watch-widget/WatchShared.swift are byte-for-byte copies. The app
// writes FaceData and the watch face circle reads it, so any drift leaves the
// circle blank. tests/watchTargets.test.ts checks it.

import Foundation
import SwiftUI

/// What the watch face circle needs, in the App Group both targets share.
struct FaceData: Codable, Equatable {
  /// Nil when no rest is running.
  var startedAt: Date?
  var endsAt: Date?
  /// Seconds of rest the user wants a buzz after, or 0 for none.
  var goalS: Int
  /// Sets logged on `date` (YYYY-MM-DD).
  var sets: Int
  var date: String

  static let empty = FaceData(startedAt: nil, endsAt: nil, goalS: 0, sets: 0, date: "")

  private static let key = "face"

  static func load() -> FaceData {
    guard let data = AppGroup.defaults.data(forKey: key),
      let face = try? JSONDecoder().decode(FaceData.self, from: data)
    else { return .empty }
    return face
  }

  func save() {
    AppGroup.defaults.set(try? JSONEncoder().encode(self), forKey: Self.key)
  }
}

enum AppGroup {
  /// "group.<iPhone app>.watch", from this target's own bundle identifier, so
  /// it follows a changed identifier in app.json.
  static let defaults: UserDefaults = {
    let id = Bundle.main.bundleIdentifier ?? ""
    let phone = id.components(separatedBy: ".watchkitapp").first ?? id
    return UserDefaults(suiteName: "group.\(phone).watch") ?? .standard
  }()
}

/// The workout day of a moment, as the app stores it.
func dayString(_ date: Date = Date()) -> String {
  let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: date)
  return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
}

/// The LIFT mark: the tally strokes from mobile/assets/icon-source.svg. The
/// same path as the Live Activity's (targets/rest-timer).
struct LiftMark: Shape {
  func path(in rect: CGRect) -> Path {
    let box = CGRect(x: 216, y: 224, width: 592, height: 576)
    let s = min(rect.width / box.width, rect.height / box.height)
    let ox = rect.midX - box.width * s / 2
    let oy = rect.midY - box.height * s / 2
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: ox + (x - box.minX) * s, y: oy + (y - box.minY) * s)
    }
    var lines = Path()
    for x in [320, 448, 576, 704] as [CGFloat] {
      lines.move(to: p(x, 280))
      lines.addLine(to: p(x, 744))
    }
    lines.move(to: p(256, 760))
    lines.addLine(to: p(768, 264))
    return lines.strokedPath(StrokeStyle(lineWidth: 80 * s, lineCap: .round))
  }
}
