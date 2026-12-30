import SwiftUI
import UIKit

/// The Lifts tab: the site's weightlifting dashboard (`/weightlifting`)
/// drawn natively, in its order, with each exercise or workout page live
/// on the stack (`docs/plans/ios-native-lifts.md`).
struct LiftsView: View {
    @State private var navigation = LiftsNavigation.shared

    var body: some View {
        BesideStack("lifts", path: $navigation.path, leastList: 300) { LiftsDashboardView() }
    }
}

/// The weightlifting page's neutral inks and SF Rounded headers
/// (`WeightliftingDashboard.tsx`, Tailwind's neutral scale).
enum LiftsInk {
    /// neutral-800 / neutral-100
    static let text = dynamic(light: 0x262626, dark: 0xF5F5F5)
    /// neutral-700 / neutral-200: section titles
    static let heading = dynamic(light: 0x404040, dark: 0xE5E5E5)
    /// neutral-500 / neutral-400
    static let muted = dynamic(light: 0x737373, dark: 0xA3A3A3)
    /// neutral-400 / neutral-500
    static let faint = dynamic(light: 0xA3A3A3, dark: 0x737373)
    /// The cards: white / neutral-800, edged neutral-200 / neutral-700.
    static let card = dynamic(light: 0xFFFFFF, dark: 0x262626)
    static let edge = dynamic(light: 0xE5E5E5, dark: 0x404040)
    /// Row rules: neutral-100 / neutral-700 at half.
    static let rule = dynamic(light: 0xF5F5F5, dark: 0x404040, darkAlpha: 0.5)
    static let background = Color("LaunchBackground")
    /// Green and red for the year-over-year chip (green-600/400, red-600/400).
    static let up = dynamic(light: 0x16A34A, dark: 0x4ADE80)
    static let down = dynamic(light: 0xDC2626, dark: 0xF87171)

    static func dynamic(light: UInt32, dark: UInt32, darkAlpha: CGFloat = 1) -> Color {
        Color(UIColor { traits in
            traits.userInterfaceStyle == .dark ? uiColor(dark, alpha: darkAlpha) : uiColor(light)
        })
    }

    static func uiColor(_ hex: UInt32, alpha: CGFloat = 1) -> UIColor {
        UIColor(
            red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255, alpha: alpha
        )
    }

    /// A color as the site writes one: `#rrggbb` or `hsl(h, s%, l%)`.
    static func css(_ text: String) -> Color {
        if text.hasPrefix("#"), let hex = UInt32(text.dropFirst(), radix: 16) {
            return Color(uiColor(hex))
        }
        let numbers = text.split(whereSeparator: { !"0123456789.".contains($0) }).compactMap { Double($0) }
        guard numbers.count == 3 else { return .gray }
        return hsl(numbers[0], numbers[1] / 100, numbers[2] / 100)
    }

    private static func hsl(_ h: Double, _ s: Double, _ l: Double) -> Color {
        let c = (1 - abs(2 * l - 1)) * s
        let x = c * (1 - abs((h / 60).truncatingRemainder(dividingBy: 2) - 1))
        let m = l - c / 2
        let (r, g, b): (Double, Double, Double) = switch h {
        case ..<60: (c, x, 0)
        case ..<120: (x, c, 0)
        case ..<180: (0, c, x)
        case ..<240: (0, x, c)
        case ..<300: (x, 0, c)
        default: (c, 0, x)
        }
        return Color(red: r + m, green: g + m, blue: b + m)
    }

    static func category(_ name: String) -> Color { css(LiftsDashboard.categoryColor(name)) }

    static func rounded(_ style: Font.TextStyle, _ weight: Font.Weight = .regular) -> Font {
        .system(style, design: .rounded, weight: weight)
    }
}

private struct LiftsDashboardView: View {
    @State private var store = LiftsStore.shared
    @State private var navigation = LiftsNavigation.shared
    @State private var isVisible = false
    @Environment(\.beside) private var beside
    @Environment(\.scenePhase) private var scenePhase
    private static let top = "lifts-top"

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LiftsHeader()
                    if let snapshot = store.snapshot {
                        sections(snapshot)
                    } else if store.load == .failed {
                        LiftsErrorCard(label: "weightlifting") { Task { await store.refresh() } }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.top, 4)
                .padding(.bottom, 32)
                .id(Self.top)
            }
            .onChange(of: navigation.scrollToTopRequests) {
                withAnimation { proxy.scrollTo(Self.top, anchor: .top) }
            }
            #if DEBUG
            .task(id: store.snapshot == nil) {
                guard store.snapshot != nil, let section = navigation.debugSection else { return }
                try? await Task.sleep(for: .seconds(1))
                proxy.scrollTo(section, anchor: .top)
            }
            #endif
            // No fade under the clock (Owner, 2026-12-08); a soft one into
            // the tab bar.
            .scrollEdgeEffectHidden(true, for: .top)
            .scrollEdgeEffectStyle(.soft, for: .bottom)
            .followsTabBar()
            .clearsScreenEdge()
        }
        .background(LiftsInk.background.ignoresSafeArea())
        // The title names the screen in Back's history. The page draws its
        // own, and with no buttons the bar would only take room, so it's
        // hidden: the tab bar says where you are (Owner, 2026-12-08).
        .navigationTitle(LiftsDashboard.title)
        // Inline, though hidden: a hidden large title still holds room open
        // during a bounce, so the page hung low and then snapped up.
        .navigationBarTitleDisplayMode(.inline)
        // A page open beside the list needs it for Back (`BesideStack`).
        .toolbar(beside.page == nil ? .hidden : .visible, for: .navigationBar)
        .refreshable { await store.refresh() }
        .task { if store.load == .idle { await store.refresh() } }
        .onAppear {
            isVisible = true
            LiftsAnalytics.shown()
        }
        .onDisappear { isVisible = false }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                if isVisible { LiftsAnalytics.shown() }
            } else if phase == .background {
                LiftsAnalytics.visitEnded()
            }
        }
    }

    @ViewBuilder private func sections(_ snapshot: LiftsSnapshot) -> some View {
        LiftsSection(.history) { TrainingHistoryCard(snapshot: snapshot) }
        LiftsSection(.featured) { FeaturedLiftsCard(records: snapshot.records) }
        LiftsSection(.progression) { StrengthProgressionCard(snapshot: snapshot) }
        LiftsSection(.calendar) { WorkoutCalendarCard(earliest: snapshot.stats.earliestWorkout) }
        LiftsSection(.exercises) { AllExercisesCard(entries: snapshot.directory) }
    }
}

// MARK: Header

/// The app icon and title, the sync line under them, and the story.
private struct LiftsHeader: View {
    @State private var store = LiftsStore.shared
    @State private var showsSync = false
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            // The site links its icon and title to Home
            Button { AppNavigation.shared.show(.home) } label: {
                HStack(spacing: 8) {
                    Image("WeightliftingApp")
                        .resizable()
                        .frame(width: 28, height: 28)
                        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .accessibilityHidden(true)
                    Text(LiftsDashboard.title)
                        .font(LiftsInk.rounded(.title2, .semibold))
                        .foregroundStyle(LiftsInk.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isHeader)
            .accessibilityHint("Opens Home")
            if let snapshot = store.snapshot, let sync = LiftsDashboard.syncText(snapshot.syncStatus) {
                Button { showsSync = true } label: {
                    HStack(spacing: 6) {
                        if sync.failed { Circle().fill(Color.orange).frame(width: 6, height: 6) }
                        Text(sync.line)
                    }
                    .font(.caption)
                    .foregroundStyle(LiftsInk.faint)
                }
                .buttonStyle(.plain)
                .padding(.leading, 36)
                .popover(isPresented: $showsSync, arrowEdge: .top) {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(Array(sync.details.enumerated()), id: \.offset) { index, line in
                            Text(line)
                                .foregroundStyle(
                                    index == 0 ? LiftsInk.text
                                        : sync.failed && index == sync.details.count - 1 ? Color.orange : LiftsInk.muted
                                )
                        }
                    }
                    .font(.footnote)
                    .padding(12)
                    .presentationCompactAdaptation(.popover)
                }
            }
            storyText
                .font(.subheadline)
                .foregroundStyle(LiftsInk.muted)
                .lineSpacing(3)
                .padding(.top, 8)
                .environment(\.openURL, OpenURLAction { url in
                    openURL(url)
                    return .handled
                })
        }
    }

    private var storyText: Text {
        var link = AttributedString(LiftsDashboard.Story.link)
        link.link = LiftsDashboard.Story.href
        link.underlineStyle = .single
        link.foregroundColor = LiftsInk.muted
        return Text("\(LiftsDashboard.Story.before)\(Text(link))\(LiftsDashboard.Story.after)")
    }
}

// MARK: Sections

/// A section header that collapses its card, as the site's accordion does.
/// Every section starts open, and nothing keeps the choice.
private struct LiftsSection<Content: View>: View {
    let section: LiftsDashboard.Section
    @ViewBuilder let content: () -> Content
    @State private var open = true

    init(_ section: LiftsDashboard.Section, @ViewBuilder content: @escaping () -> Content) {
        self.section = section
        self.content = content
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Button {
                withAnimation(.easeInOut(duration: 0.2)) { open.toggle() }
            } label: {
                HStack(spacing: 8) {
                    Image(section == .exercises ? Icon.nav(section.icon) : Icon.bold(section.icon))
                        .resizable()
                        .frame(width: 20, height: 20)
                    Text(section.title)
                        .font(LiftsInk.rounded(.headline, .medium))
                    Spacer()
                    Image(Icon.bold("CaretDown"))
                        .resizable()
                        .frame(width: 14, height: 14)
                        .foregroundStyle(LiftsInk.faint)
                        .rotationEffect(.degrees(open ? 180 : 0))
                }
                .foregroundStyle(LiftsInk.heading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(.isHeader)
            .accessibilityValue(open ? "Expanded" : "Collapsed")
            if open {
                content()
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(LiftsInk.card, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(LiftsInk.edge, lineWidth: 1))
                    .transition(.opacity)
            }
        }
        .sensoryFeedback(.selection, trigger: open)
        .id(section.rawValue)
    }
}

/// `QueryErrorFallback`: what failed and Retry.
struct LiftsErrorCard: View {
    let label: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Image(Icon.bold("WarningCircle"))
                .resizable()
                .frame(width: 24, height: 24)
                .foregroundStyle(LiftsInk.faint)
            Text("Couldn\u{2019}t load \(label)")
                .font(.subheadline)
                .foregroundStyle(LiftsInk.muted)
            Button("Retry", action: retry)
                .font(.caption.weight(.medium))
                .buttonStyle(.bordered)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
    }
}

/// A category's dot, in the weightlifting app's color.
struct CategoryDot: View {
    let category: String
    var size: CGFloat = 10

    var body: some View {
        Circle().fill(LiftsInk.category(category)).frame(width: size, height: size)
    }
}

// MARK: Rows

/// A card's rows, in two columns when the card is wide, as on an iPhone Duo
/// opened: one row across it left each name far from its numbers. They read
/// across, so Show More adds rows below without moving any.
private struct RowColumns<Item: Identifiable, Row: View, Heading: View>: View {
    let items: [Item]
    @ViewBuilder let row: (Item) -> Row
    /// Stands over each column.
    @ViewBuilder let heading: () -> Heading
    @State private var width: CGFloat = 0
    private static var gap: CGFloat { 32 }
    /// The narrowest a row may get, close to an ordinary iPhone's.
    private static var minimum: CGFloat { 280 }

    var body: some View {
        let perLine = width >= Self.minimum * 2 + Self.gap ? 2 : 1
        VStack(spacing: 0) {
            HStack(spacing: Self.gap) {
                ForEach(0..<perLine, id: \.self) { _ in heading() }
            }
            ForEach(Array(stride(from: 0, to: items.count, by: perLine)), id: \.self) { start in
                HStack(alignment: .top, spacing: Self.gap) {
                    ForEach(items[start..<min(start + perLine, items.count)]) { item in
                        row(item).frame(maxWidth: .infinity)
                    }
                    if start + perLine > items.count { Color.clear.frame(maxWidth: .infinity, maxHeight: 0) }
                }
                if start + perLine < items.count { Divider().overlay(LiftsInk.rule) }
            }
        }
        .frame(maxWidth: .infinity)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

// MARK: Featured Lifts

private struct FeaturedLiftsCard: View {
    let records: [PersonalRecord]
    @State private var store = LiftsStore.shared
    @State private var navigation = LiftsNavigation.shared

    var body: some View {
        let rows = LiftsDashboard.featured(records, selected: store.selected)
        if records.isEmpty || rows.isEmpty {
            Text(LiftsDashboard.FeaturedLabels.empty)
                .font(.subheadline)
                .foregroundStyle(LiftsInk.muted)
        } else {
            RowColumns(items: rows, row: row) {
                VStack(spacing: 0) {
                    HStack {
                        Text(LiftsDashboard.FeaturedLabels.exercise)
                        Spacer()
                        Text(LiftsDashboard.FeaturedLabels.oneRM)
                    }
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(LiftsInk.muted)
                    .padding(.bottom, 8)
                    Divider().overlay(LiftsInk.edge)
                }
            }
        }
    }

    private func row(_ record: PersonalRecord) -> some View {
        let text = LiftsDashboard.featuredText(record)
        return Button {
            if let slug = record.slug { navigation.pick(navigation.exerciseURL(slug)) }
        } label: {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 8) {
                        CategoryDot(category: record.category)
                        Text(record.exerciseName)
                            .foregroundStyle(LiftsInk.text)
                            .multilineTextAlignment(.leading)
                    }
                    Text(text.instances)
                        .font(.caption)
                        .foregroundStyle(LiftsInk.faint)
                        .padding(.leading, 18)
                }
                Spacer(minLength: 12)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(text.oneRM).foregroundStyle(LiftsInk.text.opacity(0.8))
                    Text(text.set).font(.caption).foregroundStyle(LiftsInk.faint)
                }
                .monospacedDigit()
            }
            .font(.subheadline)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .modifier(OpenRow(url: record.slug.map { navigation.exerciseURL($0) }))
        .disabled(record.slug == nil)
        .liftLinkMenu(record.slug.map { navigation.exerciseURL($0) })
    }
}

// MARK: All Workouts

private struct WorkoutCalendarCard: View {
    let earliest: String?
    @State private var store = LiftsStore.shared
    @State private var navigation = LiftsNavigation.shared

    var body: some View {
        let bounds = LiftsDashboard.calendarBounds(earliest: earliest)
        VStack(spacing: 16) {
            HStack(spacing: 12) {
                Button { store.year = max(bounds.min, store.year - 1) } label: {
                    Label("Previous year", image: Icon.bold("CaretLeft"))
                }
                .disabled(store.year <= bounds.min)
                Text(String(store.year))
                    .font(LiftsInk.rounded(.title3, .semibold))
                    .foregroundStyle(LiftsInk.text)
                    .frame(minWidth: 48)
                    .contentTransition(.numericText())
                Button { store.year = min(bounds.max, store.year + 1) } label: {
                    Label("Next year", image: Icon.bold("CaretRight"))
                }
                .disabled(store.year >= bounds.max)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .tint(LiftsInk.muted)
            .frame(maxWidth: .infinity)
            .sensoryFeedback(.selection, trigger: store.year)

            if let days = store.calendarDays {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 16, alignment: .top), GridItem(.flexible(), spacing: 16, alignment: .top)], spacing: 16) {
                    ForEach(0..<12, id: \.self) { month in
                        MonthGrid(year: store.year, month: month, days: days) { date in
                            navigation.pick(navigation.workoutURL(date))
                        }
                    }
                }
            } else if store.calendarLoad == .failed {
                LiftsErrorCard(label: LiftsDashboard.Section.calendar.errorLabel) {
                    Task { await store.loadCalendar() }
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, minHeight: 200)
            }
        }
        .task(id: store.year) { await store.loadCalendar() }
    }
}

/// One month, Monday first: a workout day is bold over a bar split by
/// category, today is circled. A tap opens the day's workout page; a long
/// press lists its categories, as the site's tooltip does.
private struct MonthGrid: View {
    let year: Int
    let month: Int
    let days: [String: [String: Int]]
    let open: (String) -> Void

    var body: some View {
        let cells = LiftsDashboard.monthCells(year: year, month: month)
        let today = Self.todayString
        VStack(alignment: .leading, spacing: 4) {
            Text(ReadingStats.monthLabels[month])
                .font(.caption.weight(.semibold))
                .foregroundStyle(LiftsInk.heading)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 7), spacing: 2) {
                ForEach(LiftsDashboard.calendarDayHeaders, id: \.self) { day in
                    Text(day.prefix(1))
                        .font(.caption2)
                        .foregroundStyle(LiftsInk.faint)
                }
                ForEach(Array(cells.enumerated()), id: \.offset) { _, cell in
                    DayView(cell: cell, categories: days[cell.date], isToday: cell.date == today, open: open)
                }
            }
        }
    }

    private static var todayString: String {
        let p = StrengthProgression.local.dateComponents([.year, .month, .day], from: Date())
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }
}

private struct DayView: View {
    let cell: LiftsDashboard.DayCell
    let categories: [String: Int]?
    let isToday: Bool
    let open: (String) -> Void

    var body: some View {
        let rows = LiftsDashboard.breakdown(categories)
        let total = rows.reduce(0) { $0 + $1.count }
        VStack(spacing: 1) {
            if cell.day > 0 {
                Text(String(cell.day))
                    .font(.caption2.weight(rows.isEmpty ? .regular : .semibold))
                    .foregroundStyle(isToday ? LiftsInk.card : rows.isEmpty ? LiftsInk.faint : LiftsInk.text)
                    .padding(.horizontal, isToday ? 3 : 0)
                    .background(isToday ? Capsule().fill(LiftsInk.text) : nil)
                GeometryReader { geometry in
                    HStack(spacing: 0) {
                        ForEach(rows, id: \.category) { row in
                            Rectangle()
                                .fill(LiftsInk.category(row.category))
                                .frame(width: geometry.size.width * CGFloat(row.count) / CGFloat(max(total, 1)))
                        }
                    }
                    .clipShape(Capsule())
                }
                .frame(height: 3)
                .opacity(rows.isEmpty ? 0 : 1)
            } else {
                Text(" ").font(.caption2)
                Color.clear.frame(height: 3)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 2)
        .modifier(OpenRow(url: rows.isEmpty ? nil : LiftsNavigation.shared.workoutURL(cell.date), reach: 0))
        .contentShape(Rectangle())
        .onTapGesture { if !rows.isEmpty { open(cell.date) } }
        .modifier(DayMenu(date: cell.date, categories: categories, rows: rows, open: open))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(LiftsDashboard.dayLabel(cell.date, categories) ?? (cell.day > 0 ? String(cell.day) : ""))
        .accessibilityAddTraits(rows.isEmpty ? [] : .isButton)
    }
}

/// A day's long press: the site's tooltip (the date, then each category's
/// count) as the lifted preview, with Open and Share below it.
private struct DayMenu: ViewModifier {
    let date: String
    let categories: [String: Int]?
    let rows: [(category: String, count: Int)]
    let open: (String) -> Void

    func body(content: Content) -> some View {
        if rows.isEmpty {
            content
        } else {
            content.contextMenu {
                Button { open(date) } label: { Label("Open", image: Icon.bold("ArrowUpRight")) }
                ShareLink(item: LiftsNavigation.shared.workoutURL(date)) {
                    Label("Share\u{2026}", image: Icon.bold("Export"))
                }
            } preview: {
                preview
            }
        }
    }

    private var preview: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(LiftsDashboard.dayLabel(date, categories)?.components(separatedBy: ":").first ?? date)
                .font(.headline)
                .fontDesign(.rounded)
                .foregroundStyle(LiftsInk.heading)
            ForEach(rows, id: \.category) { row in
                HStack(spacing: 8) {
                    CategoryDot(category: row.category)
                    Text(row.category)
                        .foregroundStyle(LiftsInk.text)
                    Spacer(minLength: 16)
                    Text(String(row.count))
                        .monospacedDigit()
                        .foregroundStyle(LiftsInk.muted)
                }
                .font(.subheadline)
            }
        }
        .padding(16)
        .frame(width: 220, alignment: .leading)
        .background(LiftsInk.card)
    }
}

// MARK: All Exercises

private struct AllExercisesCard: View {
    let entries: [DirectoryEntry]
    @State private var store = LiftsStore.shared
    @State private var navigation = LiftsNavigation.shared

    var body: some View {
        if entries.isEmpty {
            Text(LiftsDashboard.DirectoryLabels.empty).font(.subheadline).foregroundStyle(LiftsInk.muted)
        } else {
            let filtered = LiftsDashboard.filterDirectory(
                entries, query: store.directoryQuery, category: store.directoryCategory, sort: store.directorySort
            )
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 8) {
                    Image(Icon.bold("MagnifyingGlass"))
                        .resizable()
                        .frame(width: 14, height: 14)
                        .foregroundStyle(LiftsInk.faint)
                    TextField(LiftsDashboard.DirectoryLabels.search, text: $store.directoryQuery)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.search)
                        .font(.subheadline)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(LiftsInk.background, in: RoundedRectangle(cornerRadius: 8))
                .onChange(of: store.directoryQuery) { store.directoryVisible = LiftsDashboard.directoryPageSize }

                HStack(spacing: 8) {
                    categoryMenu
                    sortMenu
                }

                Text(LiftsDashboard.countLabel(filtered.count))
                    .font(.caption)
                    .foregroundStyle(LiftsInk.muted)

                if filtered.isEmpty {
                    Text(LiftsDashboard.DirectoryLabels.noMatches)
                        .font(.subheadline)
                        .foregroundStyle(LiftsInk.muted)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 24)
                } else {
                    RowColumns(items: Array(filtered.prefix(store.directoryVisible)), row: row) { EmptyView() }
                }
                if store.directoryVisible < filtered.count {
                    Button(LiftsDashboard.DirectoryLabels.showMore) {
                        store.directoryVisible += LiftsDashboard.directoryPageSize
                    }
                    .font(.subheadline)
                    .buttonStyle(.bordered)
                    .frame(maxWidth: .infinity)
                }
            }
        }
    }

    private var categoryMenu: some View {
        Menu {
            Picker(LiftsDashboard.DirectoryLabels.category, selection: $store.directoryCategory) {
                Text(LiftsDashboard.DirectoryLabels.allCategories).tag("all")
                ForEach(LiftsDashboard.directoryCategories(entries), id: \.self) { category in
                    Label {
                        Text(category)
                    } icon: {
                        Image(uiImage: Self.dot(category))
                    }
                    .tag(category)
                }
            }
        } label: {
            menuLabel(store.directoryCategory == "all" ? LiftsDashboard.DirectoryLabels.allCategories : store.directoryCategory)
        }
        .accessibilityLabel(LiftsDashboard.DirectoryLabels.category)
        .onChange(of: store.directoryCategory) { store.directoryVisible = LiftsDashboard.directoryPageSize }
    }

    private var sortMenu: some View {
        Menu {
            Picker(LiftsDashboard.DirectoryLabels.sort, selection: $store.directorySort) {
                ForEach(LiftsDashboard.DirectorySort.allCases) { Text($0.label).tag($0) }
            }
        } label: {
            menuLabel(store.directorySort.label)
        }
        .accessibilityLabel(LiftsDashboard.DirectoryLabels.sort)
        .onChange(of: store.directorySort) { store.directoryVisible = LiftsDashboard.directoryPageSize }
    }

    private func menuLabel(_ text: String) -> some View {
        HStack(spacing: 4) {
            Text(text).lineLimit(1)
            Image(Icon.bold("CaretDown")).resizable().frame(width: 10, height: 10)
        }
        .font(.subheadline)
        .foregroundStyle(LiftsInk.text)
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .frame(maxWidth: .infinity)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(LiftsInk.edge))
    }

    /// Menus draw only images, so the category's dot is drawn as one.
    private static func dot(_ category: String) -> UIImage {
        let color = UIColor(LiftsInk.category(category))
        return UIGraphicsImageRenderer(size: CGSize(width: 10, height: 10)).image { _ in
            color.setFill()
            UIBezierPath(ovalIn: CGRect(x: 0, y: 0, width: 10, height: 10)).fill()
        }.withRenderingMode(.alwaysOriginal)
    }

    private func row(_ entry: DirectoryEntry) -> some View {
        let url = navigation.exerciseURL(entry.slug)
        return Button { navigation.pick(url) } label: {
            HStack(spacing: 10) {
                CategoryDot(category: entry.category)
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.displayName)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(LiftsInk.text)
                        .multilineTextAlignment(.leading)
                    Text(entry.category)
                        .font(.caption)
                        .foregroundStyle(LiftsInk.muted)
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    Text(LiftsDashboard.instancesLabel(entry.instanceCount))
                        .foregroundStyle(LiftsInk.text.opacity(0.8))
                    Text("Last \(LiftsDashboard.lastUsed(entry.lastPerformed))")
                        .foregroundStyle(LiftsInk.faint)
                }
                .font(.caption)
                .monospacedDigit()
                Image(Icon.bold("CaretRight"))
                    .resizable()
                    .frame(width: 12, height: 12)
                    .foregroundStyle(LiftsInk.faint)
            }
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .modifier(OpenRow(url: url))
        .liftLinkMenu(url)
    }
}

/// Marks the row or day whose page is open beside the list.
private struct OpenRow: ViewModifier {
    let url: URL?
    /// How far past its own sides a row's mark goes.
    var reach: CGFloat = 8
    @Environment(\.beside) private var beside

    func body(content: Content) -> some View {
        let isOpen = url != nil && beside.page?.url == url
        content
            .background {
                if isOpen {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(LiftsInk.text.opacity(0.08))
                        .padding(.horizontal, -reach)
                }
            }
            .accessibilityAddTraits(isOpen ? .isSelected : [])
    }
}

extension View {
    /// A long press on a row that opens a page: Open, Share and Copy Link,
    /// as the web tabs offer on a link.
    func liftLinkMenu(_ url: URL?) -> some View {
        contextMenu {
            if let url {
                Button { LiftsNavigation.shared.pick(url) } label: {
                    Label("Open", image: Icon.bold("ArrowUpRight"))
                }
                ShareLink(item: url) { Label("Share\u{2026}", image: Icon.bold("Export")) }
                Button { UIPasteboard.general.url = url } label: {
                    Label("Copy Link", image: Icon.bold("Link"))
                }
            }
        }
    }
}
