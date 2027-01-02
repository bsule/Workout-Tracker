import SwiftUI

/// Logs sets of one exercise and lists today's. Swipe a set left to edit or
/// delete it, or tap Last Time to see the previous session and records.
struct LoggerScreen: View {
  let exerciseId: Int
  @Binding var path: [Route]
  @Binding var editing: DayView.Row?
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
      ExerciseLogger(exercise: exercise, path: $path, editing: $editing)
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
  @Binding var editing: DayView.Row?
  @EnvironmentObject private var store: WatchStore
  @Environment(\.watchSlideAnimation) private var slideAnimation

  @State private var values: SetValues
  /// The set that is fading out. It leaves the store when that has played.
  @State private var leaving: Leaving?
  @State private var position = ListPosition()
  /// How far all rows are moved down while one goes away. A List scrolled to its
  /// end drops in one frame when it gets shorter, so the rows slide there first.
  @State private var endDrop: CGFloat = 0
  /// The set just saved, fading in.
  @State private var entering: String?
  /// The set just saved over a planned one, which fades into it.
  @State private var filled: Filled?
  /// The store's timer, kept until its line has faded out.
  @State private var shownTimer = WatchStore.shared.day?.timer
  /// The timer line is hidden, with everything below moved up over its place.
  @State private var timerLineClosed = false

  init(exercise: DayView.Exercise, path: Binding<[Route]>, editing: Binding<DayView.Row?>) {
    self.exercise = exercise
    _path = path
    _editing = editing
    _values = State(initialValue: SetValues(weight: exercise.form.weight, reps: exercise.form.reps))
  }

  private struct Leaving: Equatable {
    let id: String
    /// How far the sets after it move up.
    let step: CGFloat
  }

  private struct Filled {
    let id: String
    let planned: DayView.Row
  }

  private var exerciseId: Int { exercise.id }
  private var timerLineShift: CGFloat { timerLineClosed ? -TimerLine.step : 0 }

  /// No screen on top, so the crown belongs to the form.
  private var inFront: Bool {
    editing == nil && path.last == .logger(exerciseId)
  }

  var body: some View {
    GeometryReader { geometry in
      ZStack {
        log
          .coveredPage(editing != nil, width: geometry.size.width)

        if let editing {
          EditSetScreen(exercise: exercise, row: editing, onClose: closeEditor)
            .accessibilityAction(.escape, closeEditor)
            .transition(.page(slideAnimation))
            .zIndex(1)
        }
      }
      .clipped()
    }
    .ignoresSafeArea(edges: .bottom)
    .modifier(ScreenFrame(title: editing == nil ? exercise.name : "Edit set"))
  }

  private func closeEditor() { withAnimation(slideAnimation) { editing = nil } }

  private var log: some View {
    List {
      Group {
        VStack(spacing: 0) {
          SetForm(values: $values, cardio: exercise.cardio, active: inFront, onSave: save)
            .padding(.bottom, 6)
          if let timer = shownTimer {
            TimerLine(timer: timer, isLive: inFront) { path.append(.timer) }
              .padding(.bottom, TimerLine.gap)
              .opacity(timerLineClosed ? 0 : 1)
          }
          // In this row, not its own: a List stops drawing a row pushed off screen.
          LastTimeButton { path.append(.history(exerciseId)) }
            .padding(.top, 3)
            .overlay(alignment: .bottom) { if exercise.rows.isEmpty { noteBelow } }
            .offset(y: timerLineShift)
        }
        let leavingIndex = exercise.rows.firstIndex { $0.id == leaving?.id }
        ForEach(Array(exercise.rows.enumerated()), id: \.element.id) { index, row in
          let movesUp = leavingIndex.map { index > $0 } ?? false
          SetRow(
            row: row, number: movesUp ? index : index + 1, cardio: exercise.cardio,
            isEditing: editing?.id == row.id,
            filling: filled?.id == row.id ? filled?.planned : nil,
            onEdit: { withAnimation(slideAnimation) { editing = row } },
            onDelete: { delete(row) }
          )
          .allowsHitTesting(row.id != leaving?.id)
          .opacity(row.id == leaving?.id || row.id == entering ? 0 : 1)
          .animation(slideAnimation == nil ? nil : .easeOut(duration: 0.12), value: leaving)
          // Moves as one piece, or the old number trails behind its row.
          .geometryGroup()
          .overlay(alignment: .bottom) {
            if index == exercise.rows.count - 1 {
              noteBelow.offset(y: noteShift(at: row.id))
            }
          }
          .offset(y: timerLineShift - (movesUp ? leaving?.step ?? 0 : 0))
          .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).minY } action: {
            position.rowTops[row.id] = $0
          }
          .onDisappear { position.rowTops[row.id] = nil }
        }
        // A List may leave out its last row until that has been on screen. Better
        // this one than a set.
        Color.clear.frame(height: 1)
      }
      // Every row, not the List: that would move its top edge too.
      .geometryGroup()
      .offset(y: endDrop)
      .listRowInsets(EdgeInsets(top: 2, leading: 4, bottom: 2, trailing: 4))
      .listRowBackground(Color.clear)
    }
    .listStyle(.plain)
    // Lifts the last set out of the screen's round corners.
    .safeAreaPadding(.bottom, 44 + SetRow.usualStep)
    // One row taller than the screen: a List draws no rows past its edge, so the
    // next set would pop in after a delete.
    .padding(.bottom, -SetRow.usualStep)
    .scrollIndicators(.hidden, axes: .vertical)
    .environment(\.defaultMinListRowHeight, 0)
    .modifier(RoomBelow { position.roomBelow = $0 })
    .onChange(of: store.day?.timer) { _, timer in showTimer(timer) }
  }

  /// The waiting note, in the space below the row it is laid over. Not a row of
  /// its own, which the List could leave out.
  private var noteBelow: some View {
    WaitingNote()
      .fixedSize(horizontal: false, vertical: true)
      .padding(.top, 4)
      .frame(height: 0, alignment: .top)
  }

  /// Keeps the note below the sets that stay, while the last one comes or goes.
  private func noteShift(at id: String) -> CGFloat {
    if let leaving, leaving.id == id { return -leaving.step }
    return entering == id ? -SetRow.usualStep : 0
  }

  /// A List shows a row resizing in one frame. So the line's place opens or
  /// closes unseen, and what is below slides over it.
  private func showTimer(_ timer: PhoneState.RestTimer?) {
    guard let slideAnimation else {
      shownTimer = timer
      return
    }
    if let timer {
      if shownTimer == nil { timerLineClosed = true }
      shownTimer = timer
      // Also opens a line that was still closing.
      guard timerLineClosed else { return }
      Task { @MainActor in
        await nextFrame()
        withAnimation(slideAnimation) { timerLineClosed = false }
      }
    } else if shownTimer != nil {
      Task { @MainActor in
        // A delete ends the timer in an update with animations off: wait it out.
        await nextFrame()
        guard store.day?.timer == nil else { return }
        withAnimation(slideAnimation) {
          timerLineClosed = true
          endDrop = position.drop(afterLosing: TimerLine.step)
        }
        await slideEnd()
        // A set saved meanwhile has started a new rest.
        guard store.day?.timer == nil else { return }
        withoutAnimation {
          shownTimer = nil
          timerLineClosed = false
          endDrop = 0
        }
      }
    }
  }

  /// A List drops a removed row in one frame, whatever its transition. So fade
  /// the row and slide the later ones over it first, then remove it unseen.
  private func delete(_ row: DayView.Row) {
    guard leaving == nil else { return }
    guard let slideAnimation else { return store.deleteSet(row, of: exercise) }
    withAnimation(slideAnimation) {
      let step = position.step(at: row.id, in: exercise.rows)
      leaving = Leaving(id: row.id, step: step)
      endDrop = position.drop(afterLosing: step)
    }
    Task { @MainActor in
      await slideEnd()
      withoutAnimation {
        store.deleteSet(row, of: exercise)
        leaving = nil
        endDrop = 0
      }
    }
  }

  private func save() {
    let before = Set(exercise.rows.map(\.id))
    let planned = exercise.rows.first(where: \.planned)
    store.logSet(exercise, weight: values.weight, reps: values.reps)
    guard let saved = store.day?.exercises.first(where: { $0.id == exerciseId }) else { return }

    if let new = saved.rows.first(where: { !before.contains($0.id) }) {
      fadeIn(new.id, over: planned)
    }
    // With more planned sets left, the form moves on to the next one.
    if saved.rows.contains(where: \.planned) { values.fill(saved.form) }
  }

  /// A planned set is already on screen, so its row stays and only what it
  /// says changes.
  private func fadeIn(_ id: String, over planned: DayView.Row?) {
    guard let slideAnimation else { return }
    if let planned {
      filled = Filled(id: id, planned: planned)
    } else {
      entering = id
    }
    Task { @MainActor in
      await nextFrame()
      withAnimation(slideAnimation) {
        entering = nil
        filled = nil
      }
    }
  }
}

/// Where the List and its sets are. Not observed: it changes on every scroll.
private final class ListPosition {
  /// The top of each set on screen, by its id.
  var rowTops: [String: CGFloat] = [:]
  /// How much further down the List can scroll. Nil before watchOS 11.
  var roomBelow: CGFloat?

  /// How far the List drops when it gets this much shorter.
  func drop(afterLosing height: CGFloat) -> CGFloat {
    roomBelow.map { max(0, height - max(0, $0)) } ?? 0
  }

  /// From one row to the next. The List adds its own spacing, so measure it
  /// next to the given row.
  func step(at id: String, in rows: [DayView.Row]) -> CGFloat {
    guard rows.count > 1, let index = rows.firstIndex(where: { $0.id == id }),
      case let first = min(index, rows.count - 2),
      let top = rowTops[rows[first].id], let next = rowTops[rows[first + 1].id], next > top
    else { return SetRow.usualStep }
    return next - top
  }
}

/// Reports how much further down the List can scroll.
private struct RoomBelow: ViewModifier {
  let onChange: (CGFloat) -> Void

  func body(content: Content) -> some View {
    if #available(watchOS 11, *) {
      content.onScrollGeometryChange(for: CGFloat.self) { list in
        list.contentSize.height + list.contentInsets.bottom - list.contentOffset.y
          - list.containerSize.height
      } action: { _, room in
        onChange(room)
      }
    } else {
      content
    }
  }
}

/// The time since the last set, under the form. Opens Rest.
private struct TimerLine: View {
  static let height: CGFloat = 32
  static let gap: CGFloat = 6
  /// How far what is below moves when the line opens or closes.
  static let step = height + gap
  let timer: PhoneState.RestTimer
  let isLive: Bool
  let onOpen: () -> Void
  @Environment(\.theme) private var theme

  var body: some View {
    Button(action: onOpen) {
      HStack(spacing: 5) {
        RestTime(timer: timer, size: 15, isLive: isLive)
          .multilineTextAlignment(.trailing)
          .frame(width: 44, alignment: .trailing)
        Text("since last set").font(.system(size: 12)).foregroundStyle(theme.muted)
      }
      .frame(maxWidth: .infinity)
      .frame(height: Self.height)
    }
    .buttonStyle(CardButton())
  }
}

private struct LastTimeButton: View {
  let onOpen: () -> Void
  @Environment(\.theme) private var theme

  var body: some View {
    Button(action: onOpen) {
      Label("Last Time", systemImage: "clock")
        .font(.system(size: 12))
        .foregroundStyle(theme.muted)
        .frame(maxWidth: .infinity, minHeight: 30)
    }
    .buttonStyle(CardButton())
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
    .scrollIndicators(.hidden, axes: .vertical)
  }
}

/// What to beat: the phone's "Last time" card, all of it at once.
struct HistoryScreen: View {
  let exerciseId: Int
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme

  var body: some View {
    let item = store.state?.library.first { $0.id == exerciseId }
    let cardio = item?.cardio ?? false
    let unit = store.state?.unit ?? ""
    Screen(title: item?.name ?? "") {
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
