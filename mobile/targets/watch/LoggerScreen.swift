import SwiftUI

/// Logs sets of one exercise and lists today's. Swipe a set left to edit or
/// delete it, and the form left for last time and the records.
struct LoggerScreen: View {
  let exerciseId: Int
  @Binding var path: [Route]
  @EnvironmentObject private var store: WatchStore

  /// On today's workout, or a fresh one from the library.
  private var exercise: DayView.Exercise? {
    if let found = store.day?.exercises.first(where: { $0.id == exerciseId }) { return found }
    guard let state = store.state, let item = state.library.first(where: { $0.id == exerciseId })
    else { return nil }
    let form = item.form ?? (item.cardio ? state.defaults.cardio : state.defaults.lift)
    return .init(
      id: item.id, name: item.name, category: item.category, cardio: item.cardio, rows: [], form: form)
  }

  var body: some View {
    if let exercise {
      ExerciseLogger(exercise: exercise, path: $path)
    } else {
      Screen(title: "") {
        Note("Exercise not found.")
      }
    }
  }
}

private struct ExerciseLogger: View {
  let exercise: DayView.Exercise
  @Binding var path: [Route]
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  @State private var values: SetValues
  @State private var editing: DayView.Row?
  @State private var showsHistory = false
  @GestureState private var historyDrag: CGFloat = 0
  /// The set swiped open, one at a time.
  @State private var openRow: String?

  init(exercise: DayView.Exercise, path: Binding<[Route]>) {
    self.exercise = exercise
    _path = path
    _values = State(initialValue: SetValues(weight: exercise.form.weight, reps: exercise.form.reps))
  }

  private var exerciseId: Int { exercise.id }

  /// No screen on top, so the crown belongs to the form.
  private var inFront: Bool {
    editing == nil && !showsHistory && path.last == .logger(exerciseId)
  }

  private var slideAnimation: Animation? { reduceMotion ? nil : .watchSlide }

  var body: some View {
    GeometryReader { geometry in
      let width = geometry.size.width
      let historyOffset = showsHistory ? width : min(width, historyDrag)
      ZStack {
        log
          .offset(x: reduceMotion ? 0 : -max(historyOffset, editing == nil ? 0 : width) * 0.3)
          .allowsHitTesting(editing == nil && !showsHistory)
          .accessibilityHidden(editing != nil || showsHistory)

        if showsHistory || historyDrag > 0 {
          HistoryScreen(exerciseId: exerciseId, onBack: closeHistory)
            .offset(x: reduceMotion ? 0 : width - historyOffset)
            .allowsHitTesting(showsHistory)
            .accessibilityHidden(!showsHistory)
            .accessibilityAction(.escape, closeHistory)
            .transition(reduceMotion ? .identity : .move(edge: .trailing))
            .zIndex(1)
        }

        if let editing {
          EditSetScreen(exercise: exercise, row: editing, onClose: closeEditor)
            .accessibilityAction(.escape, closeEditor)
            .transition(reduceMotion ? .identity : .move(edge: .trailing))
            .zIndex(2)
        }
      }
      .animation(slideAnimation, value: showsHistory)
      .animation(historyDrag == 0 ? slideAnimation : nil, value: historyDrag == 0)
      .clipped()
    }
    .ignoresSafeArea(edges: .bottom)
    .modifier(ScreenFrame(title: editing == nil ? exercise.name : "Edit set"))
  }

  /// A List, or any scrolling view, has to see the other swipes, so this one
  /// belongs to the form and the timer line alone.
  private var openHistory: some Gesture {
    DragGesture(minimumDistance: 16, coordinateSpace: .global)
      .updating($historyDrag) { move, drag, _ in
        let x = move.translation.width
        if !reduceMotion, inFront, x < -abs(move.translation.height) { drag = -x }
      }
      .onEnded { move in
        let x = move.translation.width
        if x < -30, abs(x) > abs(move.translation.height), inFront { showHistory() }
      }
  }

  private func showHistory() { withAnimation(slideAnimation) { showsHistory = true } }

  private func closeHistory() { withAnimation(slideAnimation) { showsHistory = false } }

  private func closeEditor() { withAnimation(slideAnimation) { editing = nil } }

  private var log: some View {
    List {
      Group {
        // One row with the timer line in it: the List can miss a new set when
        // another row comes or goes in the same moment.
        VStack(spacing: 6) {
          SetForm(values: $values, cardio: exercise.cardio, active: inFront) {
            save()
          }
          if let timer = store.day?.timer {
            Button { path.append(.timer) } label: {
              HStack(spacing: 5) {
                RestTime(timer: timer, size: 15)
                  .multilineTextAlignment(.trailing)
                  .frame(width: 44, alignment: .trailing)
                Text("since last set").font(.system(size: 12)).foregroundStyle(theme.muted)
              }
              .frame(maxWidth: .infinity, minHeight: 32)
            }
            .buttonStyle(CardButton())
          }
        }
        // Ahead of the buttons, so a swipe that starts on Save saves nothing.
        .highPriorityGesture(openHistory)
        .accessibilityAction(named: "Last time", showHistory)
        ForEach(Array(exercise.rows.enumerated()), id: \.element.id) { index, row in
          let line = SetLine(
            number: index + 1, weight: row.weight, reps: row.reps, cardio: exercise.cardio,
            unit: store.state?.unit ?? "", planned: row.planned, pr: row.pr
          )
          .opacity(row.waiting ? 0.6 : 1)
          .modifier(OutlinedLine())
          if row.planned {
            line
          } else {
            SwipeRow(id: row.id, open: $openRow) {
              line
            } onEdit: {
              withAnimation(slideAnimation) { editing = row }
            } onDelete: {
              withAnimation(slideAnimation) { store.deleteSet(row, of: exercise) }
            }
          }
        }
        // Always a row, for the same reason, and room to scroll past the end.
        VStack { WaitingNote() }.frame(maxWidth: .infinity, minHeight: 30, alignment: .top)
      }
      .listRowInsets(EdgeInsets(top: 2, leading: 4, bottom: 2, trailing: 4))
      .listRowBackground(Color.clear)
    }
    .listStyle(.plain)
    .environment(\.defaultMinListRowHeight, 0)
  }

  private func save() {
    openRow = nil
    store.logSet(exercise, weight: values.weight, reps: values.reps)
    // With more planned sets left, the form moves on to the next one.
    if let next = store.day?.exercises.first(where: { $0.id == exerciseId }),
      next.rows.contains(where: \.planned)
    {
      values.fill(next.form)
    }
  }
}

/// Changes one logged set, with the same form that logs one.
private struct EditSetScreen: View {
  let exercise: DayView.Exercise
  let row: DayView.Row
  let onClose: () -> Void
  @EnvironmentObject private var store: WatchStore
  @State private var values: SetValues

  init(exercise: DayView.Exercise, row: DayView.Row, onClose: @escaping () -> Void) {
    self.exercise = exercise
    self.row = row
    self.onClose = onClose
    _values = State(initialValue: SetValues(weight: row.weight, reps: row.reps))
  }

  var body: some View {
    Screen(title: "Edit set") {
      SetForm(values: $values, cardio: exercise.cardio, active: true) {
        if values.weight != row.weight || values.reps != row.reps {
          store.editSet(row, of: exercise, weight: values.weight, reps: values.reps)
        }
        onClose()
      }
      Button("Cancel", action: onClose).buttonStyle(OutlineButton())
    }
  }
}

/// What the form holds. Its owner keeps it: a List drops the state of a row
/// that scrolls away.
struct SetValues: Equatable {
  enum Field { case weight, reps }
  var weight = 0.0
  var reps = 0
  var field = Field.weight

  mutating func fill(_ form: PhoneState.Form) {
    weight = form.weight
    reps = form.reps
  }
}

/// Two numbers, the crown, and Save.
struct SetForm: View {
  @Binding var values: SetValues
  let cardio: Bool
  /// In front, so the crown turns its numbers.
  let active: Bool
  /// Called with values that can be saved.
  let onSave: () -> Void

  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme
  @State private var error: String?
  @State private var crown = 0.0
  @State private var lastTick = 0
  @FocusState private var crownFocused: Bool

  var body: some View {
    VStack(spacing: 8) {
      VStack(spacing: 8) {
        HStack(spacing: 6) {
          value(
            .weight, label: cardio ? "Time" : "Weight", text: weightText(values.weight, cardio: cardio),
            unit: cardio ? "min" : store.state?.unit ?? "")
          value(.reps, label: cardio ? "Level" : "Reps", text: "\(values.reps)", unit: "")
        }
        HStack(spacing: 6) {
          stepButton("minus", -1)
          stepButton("plus", 1)
        }
      }
      .focusable()
      .focused($crownFocused)
      .focusEffectDisabled()
      // Counts clicks, not values, so an odd weight like 222.5 keeps its .5.
      .digitalCrownRotation(
        $crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low,
        isContinuous: false, isHapticFeedbackEnabled: false
      )
      .onChange(of: crown) { _, now in
        let tick = Int(now.rounded())
        guard tick != lastTick else { return }
        step(tick - lastTick)
        lastTick = tick
      }

      if let error {
        Text(error)
          .font(.system(size: 12))
          .foregroundStyle(theme.destructive)
          .multilineTextAlignment(.center)
      }
      Button("Save", action: save).buttonStyle(OutlineButton())
    }
    .onAppear { crownFocused = active }
    .onChange(of: active) { _, now in crownFocused = now }
  }

  private func value(_ which: SetValues.Field, label: String, text: String, unit: String) -> some View {
    Button {
      values.field = which
      crownFocused = true
    } label: {
      VStack(spacing: 0) {
        Text(label.uppercased())
          .font(.system(size: 9, weight: .heavy))
          .kerning(0.8)
          .foregroundStyle(theme.muted)
        HStack(alignment: .firstTextBaseline, spacing: 2) {
          Text(text)
            .font(.system(size: 26, weight: .bold, design: .rounded))
            .monospacedDigit()
            .foregroundStyle(theme.foreground)
          if !unit.isEmpty {
            Text(unit).font(.system(size: 11)).foregroundStyle(theme.muted)
          }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      }
      .padding(.horizontal, 4)
      .frame(maxWidth: .infinity, minHeight: 54)
      .outlined(values.field == which ? theme.foreground : theme.line(0.12))
    }
    .buttonStyle(CardButton())
    .accessibilityLabel("\(label) \(text) \(unit)")
    .accessibilityAddTraits(values.field == which ? .isSelected : [])
  }

  private func stepButton(_ symbol: String, _ direction: Int) -> some View {
    Button {
      step(direction)
      crownFocused = true
    } label: {
      Image(systemName: symbol)
        .font(.system(size: 15, weight: .bold))
        .foregroundStyle(theme.foreground)
        .frame(maxWidth: .infinity, minHeight: 34)
        .background(RoundedRectangle(cornerRadius: 10).fill(theme.tint(0.08)))
    }
    .buttonStyle(CardButton())
    .accessibilityLabel(direction > 0 ? "Increase" : "Decrease")
  }

  private func step(_ clicks: Int) {
    error = nil
    switch values.field {
    case .weight:
      let size = cardio ? 1 : store.state?.step ?? 5
      values.weight = max(0, ((values.weight + Double(clicks) * size) * 1000).rounded() / 1000)
    case .reps:
      values.reps = max(0, values.reps + clicks)
    }
  }

  private func save() {
    // The phone's messages (setFormError in @lift/core/setLogger).
    if values.reps <= 0 {
      error = cardio ? "Set a level of at least 1." : "Add at least 1 rep to log this set."
    } else if cardio, values.weight <= 0 {
      error = "Set a time of at least 1 minute."
    } else {
      error = nil
    }
    if error == nil { onSave() }
  }
}

/// What to beat: the phone's "Last time" card, all of it at once.
private struct HistoryScreen: View {
  let exerciseId: Int
  let onBack: () -> Void
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme

  var body: some View {
    let item = store.state?.library.first { $0.id == exerciseId }
    let cardio = item?.cardio ?? false
    let unit = store.state?.unit ?? ""
    Screen(title: item?.name ?? "") {
      Button("Back to sets", action: onBack).buttonStyle(OutlineButton())
      if let last = item?.history?.last {
        HStack {
          SectionLabel(text: "Last time")
          Text(agoText(last.date)).font(.system(size: 11)).foregroundStyle(theme.muted).fixedSize()
        }
        ForEach(Array(last.sets.enumerated()), id: \.offset) { index, set in
          SetLine(number: index + 1, weight: set.weight, reps: set.reps, cardio: cardio, unit: unit)
            .modifier(OutlinedLine())
        }
      } else {
        Note("No earlier session for this exercise.").padding(.vertical, 8)
      }
      if let top = item?.history?.top, !top.isEmpty {
        SectionLabel(text: cardio ? "Longest times" : "Top weights").padding(.top, 6)
        ForEach(Array(top.enumerated()), id: \.offset) { _, record in
          VStack(spacing: 1) {
            SetLine(weight: record.weight, reps: record.reps, cardio: cardio, unit: unit)
            Text(shortDate(record.date))
              .font(.system(size: 11))
              .foregroundStyle(theme.muted)
              .frame(maxWidth: .infinity, alignment: .leading)
          }
          .padding(.vertical, 5)
          .modifier(OutlinedLine())
        }
      }
    }
  }
}

/// A row that slides left to show Edit and Delete, drawn as on the phone
/// (mobile/src/components/SwipeActionTray.tsx). The system's swipe actions only
/// come as filled circles.
struct SwipeRow<Content: View>: View {
  let id: String
  @Binding var open: String?
  @ViewBuilder let content: Content
  let onEdit: () -> Void
  let onDelete: () -> Void

  @Environment(\.theme) private var theme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @GestureState private var drag: CGFloat = 0

  /// Two buttons and the gaps before them.
  private let width: CGFloat = 36 * 2 + 8 * 2

  var body: some View {
    let isOpen = open == id
    let x = min(0, max(-width, (isOpen ? -width : 0) + drag))
    content
      .offset(x: x)
      .onTapGesture { if isOpen { open = nil } }
      .overlay(alignment: .trailing) {
        HStack(spacing: 8) {
          action("pencil", "Edit", theme.primary, onEdit)
          action("trash", "Delete", theme.destructive, onDelete)
        }
        .opacity(Double(-x / width))
        .offset(x: width + x)
        .allowsHitTesting(isOpen)
        .accessibilityHidden(!isOpen)
      }
      .clipped()
      .contentShape(Rectangle())
      .highPriorityGesture(swipe)
      .animation(reduceMotion ? nil : .watchSlide, value: isOpen)
      .animation(drag == 0 && !reduceMotion ? .watchSlide : nil, value: drag == 0)
      .accessibilityAction(named: "Edit", onEdit)
      .accessibilityAction(named: "Delete", onDelete)
  }

  private var swipe: some Gesture {
    DragGesture(minimumDistance: 12)
      .updating($drag) { move, drag, _ in
        let x = move.translation.width
        if drag != 0 || abs(x) > abs(move.translation.height) { drag = x }
      }
      .onEnded { move in
        guard abs(move.translation.width) > abs(move.translation.height) else { return }
        let x = move.predictedEndTranslation.width
        if x < -width / 2 { open = id } else if x > width / 2, open == id { open = nil }
      }
  }

  private func action(
    _ symbol: String, _ label: String, _ color: Color, _ run: @escaping () -> Void
  ) -> some View {
    Button {
      open = nil
      run()
    } label: {
      Image(systemName: symbol)
        .font(.system(size: 15, weight: .medium))
        .foregroundStyle(color)
        .frame(width: 36, height: 36)
        .background(RoundedRectangle(cornerRadius: 10).fill(color.opacity(0.14)))
        .outlined(color.opacity(0.32), radius: 10)
    }
    .buttonStyle(CardButton())
    .accessibilityLabel(label)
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

  var body: some View {
    HStack(spacing: 6) {
      if let number {
        Text("\(number)")
          .font(.system(size: 13, weight: .bold))
          .foregroundStyle(pr ? theme.prText : theme.muted)
          .frame(width: 20, alignment: .leading)
      }
      value(weightText(weight, cardio: cardio), cardio ? "min" : unit)
        .frame(maxWidth: .infinity, alignment: number == nil ? .leading : .center)
      value(cardio ? "Lvl \(reps)" : "\(reps)", cardio ? "" : reps == 1 ? "rep" : "reps")
    }
    .accessibilityElement(children: .combine)
  }

  private func value(_ text: String, _ unit: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 2) {
      Text(text)
        .font(.system(size: 15, weight: .bold))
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
      .frame(maxWidth: .infinity, minHeight: 36)
      .outlined(theme.line(0.12), radius: 10)
  }
}
