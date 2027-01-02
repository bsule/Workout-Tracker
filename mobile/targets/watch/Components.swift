import SwiftUI

private let slideDuration = 0.23

extension EnvironmentValues {
  var watchSlideAnimation: Animation? {
    accessibilityReduceMotion ? nil : .easeInOut(duration: slideDuration)
  }
}

/// Changes state in one frame, also inside an animated update.
func withoutAnimation(_ change: () -> Void) {
  var transaction = Transaction()
  transaction.disablesAnimations = true
  withTransaction(transaction, change)
}

/// Waits until what was just changed is on screen, so an animation can start
/// from it.
func nextFrame() async { try? await Task.sleep(for: .seconds(0.03)) }

/// Waits for a slide that just started. Not withAnimation's completion: in a
/// List that can come before the slide ends.
func slideEnd() async { try? await Task.sleep(for: .seconds(slideDuration + 0.02)) }

extension AnyTransition {
  /// A page comes in from the right and leaves the same way.
  static func page(_ slide: Animation?) -> AnyTransition {
    slide == nil ? .identity : .move(edge: .trailing)
  }
}

extension View {
  /// A page under the one on top: set back to the left, and out of reach.
  func coveredPage(_ covered: Bool, width: CGFloat) -> some View {
    modifier(CoveredPage(covered: covered, width: width))
  }
}

private struct CoveredPage: ViewModifier {
  let covered: Bool
  let width: CGFloat
  @Environment(\.watchSlideAnimation) private var slideAnimation

  func body(content: Content) -> some View {
    content
      .offset(x: covered && slideAnimation != nil ? -width * 0.3 : 0)
      .allowsHitTesting(!covered)
      .accessibilityHidden(covered)
  }
}

/// The app's button: outlined, never filled.
struct OutlineButton: ButtonStyle {
  enum Kind { case primary, secondary, destructive }
  var kind: Kind = .primary
  @Environment(\.theme) private var theme

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 15, weight: .semibold))
      .foregroundStyle(text)
      .lineLimit(1)
      .minimumScaleFactor(0.8)
      .frame(maxWidth: .infinity, minHeight: 40)
      .outlined(border, radius: 10)
      .contentShape(Rectangle())
      .opacity(configuration.isPressed ? 0.6 : 1)
  }

  private var text: Color {
    switch kind {
    case .primary: return theme.foreground
    case .secondary: return theme.muted
    case .destructive: return theme.destructive
    }
  }

  private var border: Color { kind == .secondary ? theme.line(0.15) : text }
}

/// A row or card that dims while pressed.
struct CardButton: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.contentShape(Rectangle()).opacity(configuration.isPressed ? 0.6 : 1)
  }
}

extension View {
  /// The app's outlined box: a hairline border and no fill.
  func outlined(_ color: Color, radius: CGFloat = Theme.radius, dash: [CGFloat] = []) -> some View {
    overlay(
      RoundedRectangle(cornerRadius: radius)
        .strokeBorder(color, style: StrokeStyle(lineWidth: 1, dash: dash)))
  }
}

/// Small grey text: an empty state or a side note.
struct Note: View {
  let text: String
  let size: CGFloat
  @Environment(\.theme) private var theme

  init(_ text: String, size: CGFloat = 13) {
    self.text = text
    self.size = size
  }

  var body: some View {
    Text(text)
      .font(.system(size: size))
      .foregroundStyle(theme.muted)
      .multilineTextAlignment(.center)
  }
}

struct Card<Content: View>: View {
  var padding: CGFloat = 10
  @ViewBuilder var content: Content
  @Environment(\.theme) private var theme

  var body: some View {
    content
      .padding(padding)
      .frame(maxWidth: .infinity, alignment: .leading)
      .outlined(theme.line(0.12))
  }
}

/// The small heavy caps label above a group.
struct SectionLabel: View {
  let text: String
  @Environment(\.theme) private var theme

  var body: some View {
    Text(text.uppercased())
      .font(.system(size: 10, weight: .heavy))
      .kerning(1)
      .foregroundStyle(theme.muted)
      .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct CategoryPill: View {
  let category: PhoneState.Category

  var body: some View {
    let color = Color(hex: category.color)
    Text(category.label)
      .font(.system(size: 11, weight: .heavy))
      .kerning(-0.3)
      .foregroundStyle(color.opacity(0.85))
      .lineLimit(1)
      .padding(.horizontal, 8)
      .padding(.vertical, 2)
      .overlay(Capsule().strokeBorder(color.opacity(0.55), lineWidth: 1))
  }
}

/// A count-up the system ticks by itself, in the Live Activity's type.
struct RestTime: View {
  let timer: PhoneState.RestTimer
  let size: CGFloat
  var isLive = true
  @Environment(\.theme) private var theme

  var body: some View {
    let start = Date(timeIntervalSince1970: timer.startedAt / 1000)
    let end = Date(timeIntervalSince1970: timer.endsAt / 1000)
    let elapsed = max(0, Int(min(Date(), end).timeIntervalSince(start)))
    let label = isLive
      ? Text(timerInterval: start...max(start, end), countsDown: false, showsHours: false)
      : Text(clockText(elapsed))
    label
      .font(.system(size: size, weight: .bold, design: .rounded))
      .monospacedDigit()
      .foregroundStyle(theme.foreground)
      // Or a page sliding back in shows the old time fading over the new one.
      .contentTransition(.identity)
      .animation(nil, value: isLive)
  }
}

/// A screen with the app's background and one scrolling column.
struct Screen<Content: View>: View {
  let title: String
  @ViewBuilder var content: Content

  var body: some View {
    ScrollView {
      VStack(spacing: 8) { content }
        .padding(.horizontal, 4)
        // Lifts the last line out of the screen's round corners.
        .padding(.bottom, 28)
    }
    .modifier(ScreenFrame(title: title))
  }
}

/// The title of the page on top. All pages are in one navigation page, which
/// would otherwise keep the title of the first.
struct PageTitle: PreferenceKey {
  static let defaultValue = ""
  static func reduce(value: inout String, nextValue: () -> String) {
    let next = nextValue()
    if !next.isEmpty { value = next }
  }
}

struct ScreenFrame: ViewModifier {
  let title: String
  @Environment(\.theme) private var theme

  func body(content: Content) -> some View {
    content
      .preference(key: PageTitle.self, value: title)
      .background(alignment: .center) { ScreenBackground() }
      // watchOS always draws the clock in white. In light mode the bar stays
      // dark, or the time could not be read.
      .toolbarBackground(theme.light ? ScreenBackground.bar : theme.background, for: .navigationBar)
      .toolbarBackground(theme.light ? .visible : .automatic, for: .navigationBar)
  }
}

struct ScreenBackground: View {
  static let bar = Color(hex: "#0a0a0a")
  @Environment(\.theme) private var theme

  var body: some View {
    ZStack {
      (theme.light ? Self.bar : theme.background).ignoresSafeArea()
      theme.background.ignoresSafeArea(edges: [.horizontal, .bottom])
    }
  }
}

/// "2026-12-28" as "4 days ago" (agoLabel in @lift/core/format).
func agoText(_ day: String) -> String {
  guard let date = dayDate(day) else { return "" }
  let calendar = Calendar.current
  let days = calendar.dateComponents([.day], from: date, to: calendar.startOfDay(for: Date())).day ?? 0
  func ago(_ n: Int, _ unit: String) -> String { "\(n) \(unit)\(n == 1 ? "" : "s") ago" }
  if days <= 0 { return "Today" }
  if days == 1 { return "Yesterday" }
  if days < 7 { return ago(days, "day") }
  if days < 30 { return ago(days / 7, "week") }
  return days < 365 ? ago(days / 30, "month") : ago(days / 365, "year")
}

/// "2026-12-28" as "Dec 28", with the year if it is not this one (recordDate
/// in @lift/core/format).
func shortDate(_ day: String) -> String {
  guard let date = dayDate(day) else { return "" }
  let format = DateFormatter()
  format.locale = Locale(identifier: "en_US")
  let thisYear = Calendar.current.isDate(date, equalTo: Date(), toGranularity: .year)
  format.dateFormat = thisYear ? "MMM d" : "MMM d, yyyy"
  return format.string(from: date)
}

private func dayDate(_ day: String) -> Date? {
  let p = day.split(separator: "-").compactMap { Int($0) }
  guard p.count == 3 else { return nil }
  return Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2]))
}

/// 90 as "1:30".
func clockText(_ seconds: Int) -> String {
  "\(seconds / 60):" + String(format: "%02d", seconds % 60)
}

/// A weight with two decimals at most and no trailing zeros, minutes as a
/// clock. The phone has already rounded the weights it sends.
func weightText(_ value: Double, cardio: Bool) -> String {
  if cardio { return clockText(Int((value * 60).rounded())) }
  var text = String(format: "%.2f", value)
  while text.hasSuffix("0") { text.removeLast() }
  if text.hasSuffix(".") { text.removeLast() }
  return text
}
