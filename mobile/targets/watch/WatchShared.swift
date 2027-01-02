// The app writes FaceData and the watch face circle reads it. The only copy:
// targets/watch-widget links to this file.

import Foundation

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
