import SwiftUI
import WidgetKit

@main
struct LiftWatchWidgets: WidgetBundle {
  var body: some Widget { LiftCircle() }
}

struct FaceEntry: TimelineEntry {
  let date: Date
  let face: FaceData
  /// Whether rest is running at `date`.
  let resting: Bool
}

struct FaceProvider: TimelineProvider {
  func placeholder(in context: Context) -> FaceEntry {
    FaceEntry(date: Date(), face: .empty, resting: false)
  }

  func getSnapshot(in context: Context, completion: @escaping (FaceEntry) -> Void) {
    completion(entry(FaceData.load(), at: Date()))
  }

  /// The system ticks the time by itself, so this only marks the moments the
  /// circle changes: now, and the end of the rest.
  func getTimeline(in context: Context, completion: @escaping (Timeline<FaceEntry>) -> Void) {
    let face = FaceData.load()
    let now = Date()
    var entries = [entry(face, at: now)]
    if let end = face.endsAt, end > now { entries.append(entry(face, at: end)) }
    // The app reloads it when a rest starts, changes or stops.
    completion(Timeline(entries: entries, policy: .never))
  }

  private func entry(_ face: FaceData, at date: Date) -> FaceEntry {
    let resting = face.startedAt != nil && (face.endsAt ?? .distantPast) > date
    return FaceEntry(date: date, face: face, resting: resting)
  }
}

struct LiftCircle: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: FaceData.widgetKind, provider: FaceProvider()) { entry in
      CircleView(entry: entry)
        .containerBackground(.clear, for: .widget)
    }
    .configurationDisplayName("LIFT")
    .description("Time since your last set.")
    .supportedFamilies([.accessoryCircular])
  }
}

/// The watch face tints this itself, so it uses no theme colors.
struct CircleView: View {
  let entry: FaceEntry

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      if entry.resting, let start = entry.face.startedAt, let end = entry.face.endsAt {
        if entry.face.goalS > 0 {
          ProgressView(
            timerInterval: start...start.addingTimeInterval(Double(entry.face.goalS)),
            countsDown: false,
            label: { EmptyView() },
            currentValueLabel: { EmptyView() }
          )
          .progressViewStyle(.circular)
          .widgetAccentable()
        }
        Text(timerInterval: start...max(start, end), countsDown: false, showsHours: false)
          .font(.system(size: 15, weight: .bold, design: .rounded))
          .monospacedDigit()
          .multilineTextAlignment(.center)
          .minimumScaleFactor(0.6)
          .padding(.horizontal, 5)
      } else {
        LiftMark()
          .frame(width: 22, height: 22)
          .widgetAccentable()
      }
    }
  }
}
