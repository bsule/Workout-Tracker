import SwiftUI

/// The palette the user picked in the iPhone app's settings, sent with the
/// phone's state. Same rules as mobile/src/theme/theme.ts.
struct Theme: Equatable {
  let light: Bool
  let background: Color
  let foreground: Color
  let muted: Color
  let primary: Color
  let secondary: Color
  let destructive: Color
  let prText: Color
  private let overlay: Color

  init(_ t: PhoneState.Theme) {
    light = t.light
    background = Color(hex: t.background)
    foreground = Color(hex: t.foreground)
    muted = Color(hex: t.muted)
    primary = Color(hex: t.primary ?? "#0077bc")
    secondary = Color(hex: t.secondary)
    destructive = Color(hex: t.destructive)
    prText = Color(hex: t.prText)
    let rgb = t.overlay.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
    overlay = rgb.count == 3
      ? Color(.sRGB, red: rgb[0] / 255, green: rgb[1] / 255, blue: rgb[2] / 255) : .white
  }

  /// A translucent fill.
  func tint(_ alpha: Double) -> Color { overlay.opacity(alpha) }

  /// A hairline. Light mode needs a stronger one, as on the phone.
  func line(_ alpha: Double) -> Color {
    overlay.opacity(light ? max(0.1, min(1, alpha * 1.4)) : alpha)
  }

  /// Before the first state arrives: the app's default, dark.
  static let fallback = Theme(
    .init(
      light: false, background: "#0a0a0a", foreground: "#f5f5f5", muted: "#9a9a9a",
      secondary: "#3ee6c0", destructive: "#ef4444", prText: "#e0c050", overlay: "255,255,255"))

  static let radius: CGFloat = 12
}

extension Color {
  init(hex: String) {
    let n = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "# ")), radix: 16) ?? 0x9a9a9a
    self.init(
      .sRGB, red: Double((n >> 16) & 255) / 255, green: Double((n >> 8) & 255) / 255,
      blue: Double(n & 255) / 255)
  }
}

private struct ThemeKey: EnvironmentKey { static let defaultValue = Theme.fallback }

extension EnvironmentValues {
  var theme: Theme {
    get { self[ThemeKey.self] }
    set { self[ThemeKey.self] = newValue }
  }
}
