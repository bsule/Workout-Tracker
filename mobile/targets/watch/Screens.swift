import SwiftUI

enum Route: Hashable {
  case timer
  case picker
  case category(String)
  case logger(Int)
}

@main
struct LiftWatchApp: App {
  @StateObject private var store = WatchStore.shared
  @Environment(\.scenePhase) private var phase

  init() { WatchStore.shared.activate() }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(store)
        .environment(\.theme, store.state.map { Theme($0.theme) } ?? .fallback)
        .alert(
          "Couldn't save set",
          isPresented: Binding(get: { store.problem != nil }, set: { if !$0 { store.problem = nil } })
        ) {
          Button("OK") {}
        } message: {
          Text(store.problem ?? "")
        }
    }
    .onChange(of: phase) { _, now in
      if now == .active { store.opened() }
    }
  }
}

struct RootView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var path: [Route] = []

  var body: some View {
    NavigationStack {
      Group {
        if let day = store.day {
          pages(day)
        } else {
          ConnectScreen()
        }
      }
      .toolbar {
        if !path.isEmpty {
          ToolbarItem(placement: .topBarLeading) {
            Button(action: goBack) {
              Label("Back", systemImage: "chevron.backward").labelStyle(.iconOnly)
            }
          }
        }
      }
    }
    .onChange(of: store.state?.account) { _, _ in
      var transaction = Transaction()
      transaction.disablesAnimations = true
      withTransaction(transaction) { path = [] }
    }
  }

  private func pages(_ day: DayView) -> some View {
    GeometryReader { geometry in
      let setback = reduceMotion ? 0 : -geometry.size.width * 0.3
      ZStack {
        TodayScreen(day: day) { path.append($0) }
          .offset(x: path.isEmpty ? 0 : setback)
          .allowsHitTesting(path.isEmpty)
          .accessibilityHidden(!path.isEmpty)

        ForEach(Array(path.enumerated()), id: \.element) { index, route in
          let isTop = index == path.count - 1
          destination(route)
            .offset(x: isTop ? 0 : setback)
            .allowsHitTesting(isTop)
            .accessibilityHidden(!isTop)
            .accessibilityAction(.escape, goBack)
            .transition(reduceMotion ? .identity : .move(edge: .trailing))
            .zIndex(Double(index + 1))
        }
      }
      .clipped()
      .animation(reduceMotion ? nil : .watchSlide, value: path)
    }
    .ignoresSafeArea(edges: .bottom)
  }

  @ViewBuilder private func destination(_ route: Route) -> some View {
    switch route {
    case .timer: TimerScreen()
    case .picker: PickerScreen(path: $path)
    case .category(let id): CategoryScreen(id: id, path: $path)
    case .logger(let id): LoggerScreen(exerciseId: id, path: $path)
    }
  }

  private func goBack() {
    if !path.isEmpty { path.removeLast() }
  }
}

/// No account on the watch yet, or signed out on the phone.
struct ConnectScreen: View {
  @Environment(\.theme) private var theme

  var body: some View {
    VStack(spacing: 10) {
      LiftMark().fill(theme.foreground).frame(width: 34, height: 34)
      Text("Open LIFT on your iPhone and sign in")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(theme.foreground)
        .multilineTextAlignment(.center)
    }
    .padding(.horizontal, 8)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background { ScreenBackground() }
  }
}

private struct TodayScreen: View {
  let day: DayView
  let open: (Route) -> Void
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme

  var body: some View {
    Screen(title: "Today") {
      if let timer = day.timer {
        // Back to the exercise being rested from. Its timer line opens Rest.
        if let current = day.exercises.first(where: { $0.name == timer.name }) {
          Button { open(.logger(current.id)) } label: { TimerCard(timer: timer) }
            .buttonStyle(CardButton())
        } else {
          Button { open(.timer) } label: { TimerCard(timer: timer) }
            .buttonStyle(CardButton())
        }
      }
      if day.exercises.isEmpty {
        Note("No exercises yet")
          .frame(maxWidth: .infinity, minHeight: 54)
          .outlined(theme.line(0.15), dash: [4, 3])
      }
      ForEach(day.exercises) { exercise in
        Button { open(.logger(exercise.id)) } label: { ExerciseCard(exercise: exercise) }
          .buttonStyle(CardButton())
      }
      Button { open(.picker) } label: { Text("Add exercise") }
        .buttonStyle(OutlineButton())
      WaitingNote()
    }
  }
}

struct TimerCard: View {
  let timer: PhoneState.RestTimer
  @Environment(\.theme) private var theme

  var body: some View {
    Card {
      HStack(spacing: 6) {
        VStack(alignment: .leading, spacing: 1) {
          Text("Since last set")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(theme.muted)
          Text(timer.name)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(theme.foreground)
            .lineLimit(1)
        }
        Spacer(minLength: 0)
        RestTime(timer: timer, size: 22)
          .multilineTextAlignment(.trailing)
          .frame(maxWidth: 66, alignment: .trailing)
      }
    }
  }
}

struct ExerciseCard: View {
  let exercise: DayView.Exercise
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme

  private var count: String {
    let total = exercise.rows.count
    if exercise.done < total { return "\(exercise.done)/\(total) sets" }
    return total == 1 ? "1 set" : "\(total) sets"
  }

  private var finished: Bool { exercise.done > 0 && exercise.done == exercise.rows.count }

  var body: some View {
    Card {
      VStack(alignment: .leading, spacing: 6) {
        Text(exercise.name)
          .font(.system(size: 15, weight: .bold))
          .foregroundStyle(theme.foreground)
          .lineLimit(2)
        HStack {
          if let category = store.category(exercise.category) {
            CategoryPill(category: category)
          }
          Spacer(minLength: 4)
          Text(count)
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(finished ? theme.secondary : theme.muted)
        }
      }
    }
  }
}

/// Sets and changes of this account the phone has not confirmed.
struct WaitingNote: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    let waiting = store.waitingHere.filter { $0.kind != .reset && $0.kind != .stop }
    if !waiting.isEmpty {
      let what = waiting.allSatisfy { $0.kind == .set } ? "set" : "change"
      Note("\(waiting.count) \(what)\(waiting.count == 1 ? "" : "s") waiting for your iPhone", size: 11)
    }
  }
}

struct TimerScreen: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.theme) private var theme
  @Environment(\.dismiss) private var dismiss

  private let goals = [0, 60, 90, 120, 180, 240, 300]

  var body: some View {
    Screen(title: "Rest") {
      if let timer = store.day?.timer {
        RestTime(timer: timer, size: 44)
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
        HStack(spacing: 8) {
          Button("Reset") {
            store.resetTimer()
          }
          .buttonStyle(OutlineButton())
          Button("Stop") {
            store.stopTimer()
            dismiss()
          }
          .buttonStyle(OutlineButton(kind: .secondary))
        }
      } else {
        Note("No rest running").frame(minHeight: 44)
      }
      SectionLabel(text: "Buzz after").padding(.top, 6)
      ForEach(goals, id: \.self) { seconds in
        Button {
          store.setGoal(seconds)
        } label: {
          Card {
            HStack {
              Text(seconds == 0 ? "Off" : clockText(seconds))
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(theme.foreground)
              Spacer()
              if store.goalS == seconds {
                Image(systemName: "checkmark")
                  .font(.system(size: 13, weight: .bold))
                  .foregroundStyle(theme.secondary)
              }
            }
          }
        }
        .buttonStyle(CardButton())
      }
    }
  }
}

struct PickerScreen: View {
  @Binding var path: [Route]
  @EnvironmentObject private var store: WatchStore
  @State private var query = ""

  var body: some View {
    let library = store.state?.library ?? []
    let recent = library.filter { $0.ago != nil }.sorted { ($0.ago ?? 0) < ($1.ago ?? 0) }.prefix(12)
    let used = Set(library.map(\.category))
    Screen(title: "Exercise") {
      SearchField(query: $query)
      if !query.isEmpty {
        LibraryList(items: library.matching(query), path: $path)
      } else {
        if !recent.isEmpty {
          SectionLabel(text: "Recent")
          ForEach(recent) { item in LibraryRow(item: item, path: $path) }
        }
        SectionLabel(text: "All").padding(.top, 4)
        ForEach((store.state?.categories ?? []).filter { used.contains($0.id) }) { category in
          Button { path.append(.category(category.id)) } label: {
            Card { CategoryPill(category: category) }
          }
          .buttonStyle(CardButton())
        }
      }
    }
  }
}

/// Opens the watch's own typing page, and shows what was searched for.
struct SearchField: View {
  @Binding var query: String
  @Environment(\.theme) private var theme

  var body: some View {
    HStack(spacing: 0) {
      TextFieldLink(prompt: Text("Search exercises")) {
        HStack(spacing: 6) {
          Image(systemName: "magnifyingglass")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(theme.muted)
          Text(query.isEmpty ? "Search" : query)
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(query.isEmpty ? theme.muted : theme.foreground)
            .lineLimit(1)
          Spacer(minLength: 0)
        }
        .padding(.leading, 10)
        .frame(maxWidth: .infinity, minHeight: 38)
      } onSubmit: {
        query = $0.trimmingCharacters(in: .whitespacesAndNewlines)
      }
      .buttonStyle(CardButton())
      if !query.isEmpty {
        Button { query = "" } label: {
          Image(systemName: "xmark")
            .font(.system(size: 12, weight: .bold))
            .foregroundStyle(theme.muted)
            .frame(width: 38, height: 38)
        }
        .buttonStyle(CardButton())
        .accessibilityLabel("Clear search")
      }
    }
    .outlined(theme.line(0.12))
  }
}

struct CategoryScreen: View {
  let id: String
  @Binding var path: [Route]
  @EnvironmentObject private var store: WatchStore
  @State private var query = ""

  var body: some View {
    let label = store.category(id)?.label ?? id
    let items = (store.state?.library ?? []).filter { $0.category == id }
    Screen(title: label) {
      SearchField(query: $query)
      LibraryList(items: query.isEmpty ? items : items.matching(query), path: $path)
    }
  }
}

struct LibraryList: View {
  let items: [PhoneState.LibraryItem]
  @Binding var path: [Route]

  var body: some View {
    if items.isEmpty { Note("No exercises found").padding(.vertical, 8) }
    // A phone library can hold hundreds: build only the rows on screen.
    LazyVStack(spacing: 8) {
      ForEach(items) { item in LibraryRow(item: item, path: $path) }
    }
  }
}

struct LibraryRow: View {
  let item: PhoneState.LibraryItem
  @Binding var path: [Route]
  @Environment(\.theme) private var theme

  var body: some View {
    // Back from the logger goes to Today, as on the phone.
    Button { path = [.logger(item.id)] } label: {
      Card {
        Text(item.name)
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(theme.foreground)
          .lineLimit(2)
      }
    }
    .buttonStyle(CardButton())
  }
}
