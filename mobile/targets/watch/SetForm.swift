import SwiftUI

/// The logger owns the form values so they survive scrolling offscreen.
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
  /// Whether this form can receive Crown input.
  let active: Bool
  /// Called with values that can be saved.
  let onSave: () -> Void

  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme
  @Environment(\.watchSlideAnimation) private var slideAnimation
  @State private var error: String?
  @State private var crown = 0.0
  @State private var lastTick = 0
  @State private var crownRequested = false
  @FocusState private var crownFocused: Bool

  private var canFocusCrown: Bool { active && crownRequested }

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
      .focusable(canFocusCrown)
      .focused($crownFocused)
      .focusEffectDisabled()
      // Counts clicks, not values, so an odd weight like 222.5 keeps its .5.
      .digitalCrownRotation(
        $crown, from: -100_000, through: 100_000, by: 1, sensitivity: .low,
        isContinuous: false, isHapticFeedbackEnabled: false
      )
      .onChange(of: crown) { _, now in
        let tick = Int(now.rounded())
        if active && crownFocused && tick != lastTick { step(tick - lastTick) }
        lastTick = tick
      }

      // The error takes the label's place until a value changes. A line of its
      // own would move everything below it in one frame (see LoggerScreen).
      Button(action: save) {
        ZStack {
          Text("Save").opacity(error == nil ? 1 : 0)
          if let error {
            Text(error)
              .font(.system(size: 12))
              .foregroundStyle(theme.destructive)
              .multilineTextAlignment(.center)
              .lineLimit(2)
              .padding(.horizontal, 6)
              .transition(.opacity)
          }
        }
        .animation(slideAnimation, value: error)
      }
      .buttonStyle(OutlineButton())
    }
    .onChange(of: canFocusCrown) { _, enabled in crownFocused = enabled }
    .onChange(of: active) { _, visible in
      if !visible { crownRequested = false }
    }
  }

  private func value(_ which: SetValues.Field, label: String, text: String, unit: String) -> some View {
    Button {
      values.field = which
      if canFocusCrown { crownFocused = true }
      crownRequested = true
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
      .animation(slideAnimation, value: values.field)
    }
    .buttonStyle(CardButton())
    .accessibilityLabel("\(label) \(text) \(unit)")
    .accessibilityAddTraits(values.field == which ? .isSelected : [])
  }

  private func stepButton(_ symbol: String, _ direction: Int) -> some View {
    Button {
      step(direction)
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
      let next = values.weight + Double(clicks) * size
      // As stepNumericValue in @lift/core/setLogger. Cardio minutes carry
      // seconds as a long fraction, so they are not rounded.
      values.weight = max(0, cardio ? next : (next * 1000).rounded() / 1000)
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
