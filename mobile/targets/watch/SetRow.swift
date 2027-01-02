import SwiftUI

/// One of today's sets. A logged one swipes left for Edit and Delete.
struct SetRow: View {
  static let height: CGFloat = 36
  /// From one row to the next in the logger, with the insets and the List's spacing.
  static let usualStep = height + 9
  let row: DayView.Row
  let number: Int
  let cardio: Bool
  let isEditing: Bool
  /// The planned set this one was just logged over, until it has faded out.
  let filling: DayView.Row?
  let onEdit: () -> Void
  let onDelete: () -> Void
  @EnvironmentObject private var store: WatchStore
  @Environment(\.watchSlideAnimation) private var slideAnimation

  var body: some View {
    if row.planned {
      line
    } else {
      SetActionTray(isEditing: isEditing, content: { line }, onEdit: onEdit, onDelete: onDelete)
    }
  }

  private var line: some View {
    ZStack {
      setLine(row)
        .opacity(row.waiting ? 0.6 : 1)
        .animation(slideAnimation, value: row.waiting)
        .opacity(filling == nil ? 1 : 0)
      if let filling {
        setLine(filling)
          .accessibilityHidden(true)
          .transition(.opacity)
      }
    }
    .modifier(OutlinedLine())
  }

  private func setLine(_ row: DayView.Row) -> some View {
    SetLine(
      number: number, weight: row.weight, reps: row.reps, cardio: cardio,
      unit: store.state?.unit ?? "", planned: row.planned, pr: row.pr)
  }
}

/// The row's native horizontal scroll reveals the custom action buttons.
private struct SetActionTray<Content: View>: View {
  let isEditing: Bool
  @ViewBuilder let content: Content
  let onEdit: () -> Void
  let onDelete: () -> Void
  @Environment(\.theme) private var theme
  @Environment(\.watchSlideAnimation) private var slideAnimation
  @State private var offset: CGFloat = 0
  @State private var resetScroll = false

  private let buttonSize = SetRow.height
  private let spacing: CGFloat = 4
  private var trayWidth: CGFloat { 2 * buttonSize + 3 * spacing }
  private var reveal: CGFloat { min(trayWidth, max(0, offset)) }

  var body: some View {
    ScrollViewReader { scroll in
      GeometryReader { geometry in
        if #available(watchOS 11, *) {
          ScrollView(.horizontal) {
            HStack(spacing: 0) {
              row(width: geometry.size.width)
              Color.clear.frame(width: trayWidth)
            }
            .offset(x: offset - reveal)
          }
          .scrollIndicators(.hidden)
          .scrollTargetBehavior(SetActionSnap())
          .onScrollGeometryChange(for: CGFloat.self) { geometry in
            geometry.contentOffset.x + geometry.contentInsets.leading
          } action: { _, value in
            offset = value
          }
          .overlay(alignment: .trailing) {
            actions(scroll)
              .offset(x: trayWidth - reveal)
              .allowsHitTesting(reveal > spacing)
              .accessibilityHidden(reveal < trayWidth - 1)
          }
          .clipped()
        } else {
          ScrollView(.horizontal) {
            HStack(spacing: 0) {
              row(width: geometry.size.width)
              actions(scroll)
            }
          }
          .scrollIndicators(.hidden)
          .scrollTargetBehavior(SetActionSnap())
        }
      }
    }
    .id(resetScroll)
    .frame(height: buttonSize)
    .onChange(of: isEditing) { _, editing in
      guard !editing else { return }
      withoutAnimation {
        offset = 0
        resetScroll.toggle()
      }
    }
  }

  private func row(width: CGFloat) -> some View {
    content
      .frame(width: width)
      .id("set")
      .accessibilityAction(named: "Edit", onEdit)
      .accessibilityAction(named: "Delete", onDelete)
  }

  private func actions(_ scroll: ScrollViewProxy) -> some View {
    HStack(spacing: spacing) {
      action("Edit", symbol: "pencil", color: theme.primary) {
        withAnimation(slideAnimation) { scroll.scrollTo("set", anchor: .leading) }
        onEdit()
      }
      action("Delete", symbol: "trash", color: theme.destructive, onDelete)
    }
    .padding(.horizontal, spacing)
  }

  private func action(
    _ title: String, symbol: String, color: Color, _ perform: @escaping () -> Void
  ) -> some View {
    Button(action: perform) {
      Image(systemName: symbol)
        .font(.system(size: 15, weight: .medium))
        .foregroundStyle(color)
        .frame(width: buttonSize, height: buttonSize)
        .background(RoundedRectangle(cornerRadius: 10).fill(color.opacity(0.14)))
        .outlined(color.opacity(0.32), radius: 10)
    }
    .buttonStyle(CardButton())
    .accessibilityLabel(title)
  }
}

private struct SetActionSnap: ScrollTargetBehavior {
  func updateTarget(_ target: inout ScrollTarget, context: TargetContext) {
    let maxOffset = max(0, context.contentSize.width - context.containerSize.width)
    target.rect.origin.x = target.rect.minX > maxOffset / 2 ? maxOffset : 0
    target.anchor = .leading
  }
}

/// One set: its number, the weight and the reps.
struct SetLine: View {
  var number: Int?
  let weight: Double
  let reps: Int
  let cardio: Bool
  let unit: String
  var planned = false
  var pr = false
  @Environment(\.theme) private var theme
  @Environment(\.watchSlideAnimation) private var slideAnimation

  var body: some View {
    HStack(spacing: 6) {
      if let number {
        Text("\(number)")
          .font(.system(size: 13, weight: .bold))
          .foregroundStyle(pr ? theme.prText : theme.muted)
          .animation(slideAnimation, value: pr)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      value(weightText(weight, cardio: cardio), cardio ? "min" : unit)
        .frame(maxWidth: .infinity, alignment: number == nil ? .leading : .center)
      value(cardio ? "Lvl \(reps)" : "\(reps)", cardio ? "" : reps == 1 ? "rep" : "reps")
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
    .accessibilityElement(children: .combine)
  }

  private func value(_ text: String, _ unit: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 2) {
      Text(text)
        .font(.system(size: 15, weight: .bold))
        .monospacedDigit()
        .minimumScaleFactor(0.75)
        .italic(planned)
        .foregroundStyle(planned ? theme.muted : theme.foreground)
      if !unit.isEmpty { Text(unit).font(.system(size: 10)).foregroundStyle(theme.muted) }
    }
    .lineLimit(1)
  }
}

struct OutlinedLine: ViewModifier {
  @Environment(\.theme) private var theme

  func body(content: Content) -> some View {
    content
      .padding(.horizontal, 10)
      .frame(maxWidth: .infinity, minHeight: SetRow.height)
      .outlined(theme.line(0.12), radius: 10)
  }
}
