import SwiftUI
import WatchKit

/// Log a set: two numbers, the crown, and Save.
struct LoggerScreen: View {
  let exerciseId: Int
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme

  private enum Field { case weight, reps }
  @State private var field = Field.weight
  @State private var weight = 0.0
  @State private var reps = 0
  @State private var seeded = false
  @State private var error: String?
  @State private var crown = 0.0
  @State private var lastTick = 0
  @FocusState private var crownFocused: Bool

  /// On today's workout, or a fresh one from the library.
  private var exercise: DayView.Exercise? {
    if let found = store.day?.exercises.first(where: { $0.id == exerciseId }) { return found }
    guard let item = store.state?.library.first(where: { $0.id == exerciseId }) else { return nil }
    // The defaults are core's setLogger: 0 x 8, or 20 minutes at level 5.
    let form = item.form ?? (item.cardio ? .init(weight: 20, reps: 5) : .init(weight: 0, reps: 8))
    return .init(
      id: item.id, name: item.name, category: item.category, cardio: item.cardio, rows: [], form: form)
  }

  var body: some View {
    if let exercise {
      form(exercise)
    } else {
      Screen(title: "") {
        Text("Exercise not found.").font(.system(size: 13)).foregroundStyle(theme.muted)
      }
    }
  }

  private func form(_ exercise: DayView.Exercise) -> some View {
    Screen(title: exercise.name) {
      VStack(spacing: 8) {
        HStack(spacing: 6) {
          value(
            .weight, label: exercise.cardio ? "Time" : "Weight",
            text: weightText(weight, cardio: exercise.cardio),
            unit: exercise.cardio ? "min" : store.state?.unit ?? "")
          value(.reps, label: exercise.cardio ? "Level" : "Reps", text: "\(reps)", unit: "")
        }
        HStack(spacing: 6) {
          stepButton("minus", -1, exercise.cardio)
          stepButton("plus", 1, exercise.cardio)
        }
      }
      .focusable()
      .focused($crownFocused)
      .focusEffectDisabled()
      // Counts clicks, not values, so an odd weight like 222.5 keeps its .5.
      .digitalCrownRotation(
        $crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low,
        isContinuous: false, isHapticFeedbackEnabled: true
      )
      .onChange(of: crown) { _, now in
        let tick = Int(now.rounded())
        guard tick != lastTick else { return }
        step(tick - lastTick, exercise.cardio)
        lastTick = tick
      }

      if let error {
        Text(error)
          .font(.system(size: 12))
          .foregroundStyle(theme.destructive)
          .multilineTextAlignment(.center)
      }
      Button("Save") { save(exercise) }.buttonStyle(OutlineButton())

      if let timer = store.day?.timer {
        NavigationLink(value: Route.timer) {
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
      if !exercise.rows.isEmpty { SetRows(exercise: exercise, unit: store.state?.unit ?? "") }
      WaitingNote()
    }
    .onAppear {
      crownFocused = true
      guard !seeded else { return }
      seeded = true
      weight = exercise.form.weight
      reps = exercise.form.reps
    }
  }

  private func value(_ which: Field, label: String, text: String, unit: String) -> some View {
    Button {
      field = which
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
      .overlay(
        RoundedRectangle(cornerRadius: Theme.radius)
          .strokeBorder(field == which ? theme.foreground : theme.line(0.12), lineWidth: 1))
    }
    .buttonStyle(CardButton())
    .accessibilityLabel("\(label) \(text) \(unit)")
    .accessibilityAddTraits(field == which ? .isSelected : [])
  }

  private func stepButton(_ symbol: String, _ direction: Int, _ cardio: Bool) -> some View {
    Button {
      WKInterfaceDevice.current().play(.click)
      step(direction, cardio)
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

  private func step(_ clicks: Int, _ cardio: Bool) {
    error = nil
    switch field {
    case .weight:
      let size = cardio ? 1 : store.state?.step ?? 5
      weight = max(0, ((weight + Double(clicks) * size) * 1000).rounded() / 1000)
    case .reps:
      reps = max(0, reps + clicks)
    }
  }

  private func save(_ exercise: DayView.Exercise) {
    // The phone's messages (setFormError in @lift/core/setLogger).
    if reps <= 0 {
      error = exercise.cardio ? "Set a level of at least 1." : "Add at least 1 rep to log this set."
    } else if exercise.cardio, weight <= 0 {
      error = "Set a time of at least 1 minute."
    } else {
      error = nil
    }
    guard error == nil else {
      WKInterfaceDevice.current().play(.failure)
      return
    }
    store.logSet(exercise, weight: weight, reps: reps)
    WKInterfaceDevice.current().play(.success)
    // With more planned sets left, the form moves on to the next one.
    if let next = store.day?.exercises.first(where: { $0.id == exerciseId }),
      next.rows.contains(where: \.planned)
    {
      weight = next.form.weight
      reps = next.form.reps
    }
  }
}

/// The phone's set list, one line per set.
struct SetRows: View {
  let exercise: DayView.Exercise
  let unit: String
  @Environment(\.theme) private var theme

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(exercise.rows.enumerated()), id: \.element.id) { index, row in
        if index > 0 { Rectangle().fill(theme.line(0.06)).frame(height: 1) }
        HStack(spacing: 6) {
          Text("\(index + 1)")
            .font(.system(size: 13, weight: .bold))
            .foregroundStyle(row.pr ? theme.prText : theme.muted)
            .frame(width: 20, alignment: .leading)
          number(weightText(row.weight, cardio: exercise.cardio), exercise.cardio ? "min" : unit, row)
            .frame(maxWidth: .infinity)
          number(
            exercise.cardio ? "Lvl \(row.reps)" : "\(row.reps)", exercise.cardio ? "" : "reps", row)
        }
        .padding(.horizontal, 10)
        .frame(minHeight: 34)
        .opacity(row.waiting ? 0.6 : 1)
        .background(row.planned ? theme.tint(0.015) : .clear)
      }
    }
    .overlay(RoundedRectangle(cornerRadius: Theme.radius).strokeBorder(theme.line(0.12), lineWidth: 1))
  }

  private func number(_ value: String, _ unit: String, _ row: DayView.Row) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 2) {
      Text(value)
        .font(.system(size: 15, weight: .bold))
        .italic(row.planned)
        .foregroundStyle(row.planned ? theme.muted : theme.foreground)
      if !unit.isEmpty { Text(unit).font(.system(size: 10)).foregroundStyle(theme.muted) }
    }
    .lineLimit(1)
  }
}
