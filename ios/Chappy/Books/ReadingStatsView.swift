import Charts
import SwiftUI

/// The site's reading stats popover (`ReadingStatsContent.tsx`) as a glass
/// card over the shelf: the year stepper heads it, then the year-over-year
/// change, three headline numbers, the pace line, a bar chart by month or
/// year, and a year's daily heatmap. The card is as tall as what it shows,
/// with no title, Done button or larger size (Owner, 2026-12-08: "you just
/// press elsewhere to dismiss"). The numbers come from `ReadingStats`, a
/// port of the site's.
struct ReadingStatsSheet: View {
    @State private var scope: String
    @State private var analytics: ReadingAnalytics?
    @State private var failed = false
    @State private var attempt = 0
    /// The card's content height, which sets its one size.
    @State private var height: CGFloat = 320
    @AppStorage("books-stats-metric") private var metric = ReadingStats.defaultMetric
    @AppStorage("books-stats-mode") private var mode = ReadingStats.defaultMode

    init(initialScope: String) {
        _scope = State(initialValue: initialScope)
    }

    var body: some View {
        ScrollView {
            Group {
                if let analytics {
                    StatsBody(analytics: analytics, scope: $scope, metric: $metric, mode: $mode)
                } else if failed {
                    VStack(spacing: 12) {
                        Text("Reading stats failed to load.")
                        Button("Try Again") { attempt += 1 }
                    }
                    .font(BooksInk.serif(.body))
                    .foregroundStyle(BooksInk.muted)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 40)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.vertical, 60)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            // The card adds the bottom safe area itself; this evens the
            // room under the content with the room over the heading.
            .padding(.bottom, 4)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        // Scrolls only when larger text makes it taller than the screen.
        .scrollBounceBehavior(.basedOnSize)
        // The card covers a closed iPhone Duo's side column, so it needs no
        // room kept for it.
        .ignoresSafeArea(.container, edges: .horizontal)
        .presentationDetents([.height(height)])
        .presentationDragIndicator(.hidden)
        .animation(.easeInOut(duration: 0.25), value: height)
        .task(id: attempt) {
            failed = false
            do {
                analytics = try await StatsCache.analytics()
            } catch {
                failed = analytics == nil
            }
        }
    }
}

/// The analytics answer, kept for the app's life as the site keeps it for
/// five minutes, so reopening the sheet draws at once.
@MainActor
private enum StatsCache {
    static var answer: (ReadingAnalytics, Date)?
    static var days: [Int: [ReadingDay]] = [:]

    static func analytics() async throws -> ReadingAnalytics {
        if let (value, at) = answer, Date().timeIntervalSince(at) < 300 { return value }
        let fresh = try await BooksAPI.readingAnalytics()
        answer = (fresh, Date())
        return fresh
    }

    static func daily(_ year: Int) async throws -> [ReadingDay] {
        if let cached = days[year] { return cached }
        let fresh = try await BooksAPI.dailyReading(year: year)
        days[year] = fresh
        return fresh
    }
}

private struct StatsBody: View {
    let analytics: ReadingAnalytics
    @Binding var scope: String
    @Binding var metric: ReadingStats.Metric
    @Binding var mode: ReadingStats.Mode

    var body: some View {
        let summary = ReadingStats.summary(analytics, scope: scope)
        VStack(spacing: 16) {
            header(summary)
            HStack {
                ForEach(ReadingStats.headlines) { item in
                    let headline = ReadingStats.headline(summary, metric: item, mode: mode)
                    VStack(spacing: 2) {
                        Text(headline.value)
                            .font(BooksInk.serif(.title, bold: true))
                            .foregroundStyle(BooksInk.foreground)
                            .contentTransition(.numericText())
                        Text(headline.label)
                            .font(BooksInk.serif(.footnote))
                            .foregroundStyle(BooksInk.muted)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            if let pace = ReadingStats.paceParts(summary) {
                Text("\(pace.0) · \(pace.1)")
                    .font(BooksInk.serif(.footnote))
                    .foregroundStyle(BooksInk.muted)
            }
            HStack {
                Picker("Mode", selection: $mode) {
                    ForEach(ReadingStats.Mode.allCases) { Text($0.label).tag($0) }
                }
                Picker("Metric", selection: $metric) {
                    ForEach(ReadingStats.Metric.allCases) { Text($0.label).tag($0) }
                }
            }
            .pickerStyle(.segmented)
            StatsChart(
                bars: ReadingStats.chart(summary, metric: metric, mode: mode),
                scope: scope, metric: metric, mode: mode
            )
            .frame(height: 140)
            if scope != "all", let year = Int(scope) {
                YearHeatmapView(year: year)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: scope)
        .sensoryFeedback(.selection, trigger: scope)
        .sensoryFeedback(.selection, trigger: metric)
        .sensoryFeedback(.selection, trigger: mode)
    }

    private func header(_ summary: ReadingStats.Summary) -> some View {
        let back = ReadingStats.step(summary.years, scope: scope, forward: false)
        let forward = ReadingStats.step(summary.years, scope: scope, forward: true)
        return VStack(spacing: 4) {
            HStack(spacing: 4) {
                Button { if let back { scope = back } } label: {
                    Label("Previous Year", image: Icon.bold("CaretLeft"))
                }
                    .disabled(back == nil)
                Text(ReadingStats.scopeTitle(scope))
                    .font(BooksInk.serif(.title3, bold: true))
                    .foregroundStyle(BooksInk.foreground)
                    .frame(minWidth: 88)
                    .contentTransition(.numericText())
                Button { if let forward { scope = forward } } label: {
                    Label(forward == "all" ? "All Time" : "Next Year", image: Icon.bold("CaretRight"))
                }
                .disabled(forward == nil)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .tint(BooksInk.foreground)
            .accessibilityAddTraits(.isHeader)
            if let delta = summary.delta, let text = ReadingStats.deltaText(summary) {
                Button(text) { scope = delta.prevYear }
                    .font(BooksInk.serif(.footnote, bold: true))
                    .foregroundStyle(delta.pct >= 0 ? Color.green : Color.red)
                    .buttonStyle(.plain)
                    .accessibilityLabel("View \(delta.prevYear)")
            }
        }
    }
}

/// Bars in the ink color, each in-progress period's projected remainder a
/// faint ghost above it, as the site's Recharts bar chart draws them (the
/// site also dashes the ghost's outline).
private struct StatsChart: View {
    let bars: [ReadingStats.Bar]
    let scope: String
    let metric: ReadingStats.Metric
    let mode: ReadingStats.Mode
    @State private var selected: String?

    var body: some View {
        Chart {
            ForEach(bars) { bar in
                BarMark(x: .value("Period", bar.label), y: .value(metric.label, bar.value))
                    .foregroundStyle(BooksInk.foreground.opacity(0.85))
                    .cornerRadius(bar.projected > 0 ? 0 : 3)
                if bar.projected > 0 {
                    BarMark(x: .value("Period", bar.label), y: .value("Projected", bar.projected))
                        .foregroundStyle(BooksInk.foreground.opacity(0.16))
                        .cornerRadius(3)
                }
            }
            if let selected, let bar = bars.first(where: { $0.label == selected }) {
                RuleMark(x: .value("Period", bar.label))
                    .foregroundStyle(.clear)
                    .annotation(position: .top, overflowResolution: .init(x: .fit, y: .disabled)) {
                        tooltip(bar)
                    }
            }
        }
        .chartXSelection(value: $selected)
        .chartXAxis {
            AxisMarks { value in
                AxisValueLabel {
                    if let label = value.as(String.self) {
                        Text(ReadingStats.axisLabel(scope: scope, label: label))
                            .font(BooksInk.serif(.caption2))
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) { value in
                AxisValueLabel {
                    if let number = value.as(Double.self) {
                        Text(ReadingStats.axisTick(number)).font(BooksInk.serif(.caption2))
                    }
                }
            }
        }
    }

    private func tooltip(_ bar: ReadingStats.Bar) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("\(metric.label)\(mode.suffix): \(ReadingStats.formatMetric(metric, mode: mode, value: bar.value))")
            if bar.projected > 0 {
                Text("Projected: \(ReadingStats.formatMetric(metric, mode: mode, value: bar.value + bar.projected))")
                    .foregroundStyle(BooksInk.muted)
            }
        }
        .font(BooksInk.serif(.caption))
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 6))
    }
}

/// A year's reading by day, Monday rows, as the site's `YearHeatmap`. A tap
/// names the day, its hours and any book finished, where the site's
/// tooltip does.
private struct YearHeatmapView: View {
    let year: Int
    @State private var days: [String: ReadingDay] = [:]
    @State private var failed = false
    @State private var picked: String?

    var body: some View {
        let grid = ReadingStats.heatmap(year: String(year))
        // Read here, not only inside the Canvas, so an answer redraws it.
        let loaded = days
        let marked = picked
        VStack(alignment: .leading, spacing: 6) {
            if failed {
                Text("Daily reading failed to load.")
                    .font(BooksInk.serif(.footnote))
                    .foregroundStyle(BooksInk.muted)
            } else {
                GeometryReader { geometry in
                    let gap = 2.0
                    let cell = (geometry.size.width - gap * Double(grid.weeks - 1)) / Double(grid.weeks)
                    ZStack(alignment: .topLeading) {
                        ForEach(grid.monthCols, id: \.label) { month in
                            Text(month.label)
                                .font(BooksInk.serif(.caption2))
                                .foregroundStyle(BooksInk.muted)
                                .offset(x: Double(month.col) / Double(grid.weeks) * geometry.size.width)
                        }
                        Canvas { context, _ in
                            for (index, date) in grid.cells.enumerated() {
                                guard let date else { continue }
                                let column = index / 7, row = index % 7
                                let rect = CGRect(
                                    x: Double(column) * (cell + gap), y: Double(row) * (cell + gap),
                                    width: cell, height: cell
                                )
                                let opacity = loaded[date].map { ReadingStats.dayOpacity($0.wallClockHours) } ?? 0.07
                                context.fill(
                                    Path(roundedRect: rect, cornerRadius: 1),
                                    with: .color(BooksInk.foreground.opacity(date == marked ? 1 : opacity))
                                )
                            }
                        }
                        .offset(y: 14)
                        .gesture(SpatialTapGesture().onEnded { tap in
                            let column = Int(tap.location.x / (cell + gap))
                            let row = Int((tap.location.y - 14) / (cell + gap))
                            let index = column * 7 + row
                            guard row >= 0, row < 7, index >= 0, index < grid.cells.count,
                                  let date = grid.cells[index] else { return }
                            picked = picked == date ? nil : date
                        })
                    }
                }
                .frame(height: 14 + 7 * 7)
                Text(pickedText ?? " ")
                    .font(BooksInk.serif(.caption))
                    .foregroundStyle(BooksInk.muted)
            }
        }
        .sensoryFeedback(.selection, trigger: picked)
        .task(id: year) {
            do {
                let list = try await StatsCache.daily(year)
                days = Dictionary(list.map { ($0.date, $0) }, uniquingKeysWith: { a, _ in a })
                failed = false
            } catch {
                failed = true
            }
        }
    }

    /// "Mar 18th '25: 1.2h · finished 1 book", as the site's tooltip.
    private var pickedText: String? {
        guard let picked else { return nil }
        var text = ReadingStats.dayLabel(picked)
        if let day = days[picked], day.wallClockHours > 0 {
            text += ": \(ReadingStats.toFixed(day.wallClockHours, 1))h"
            if day.finishes > 0 { text += " · finished \(day.finishes) book\(day.finishes > 1 ? "s" : "")" }
        }
        return text
    }
}

extension ReadingStats {
    /// A heatmap day as the site's `formatSingleReadDate` writes it, "Mar 18th '25".
    static func dayLabel(_ date: String) -> String {
        let parts = date.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return date }
        let n = parts[2]
        let suffixes = ["th", "st", "nd", "rd"]
        let v = n % 100
        let suffix = (v - 20) % 10 >= 0 && (v - 20) % 10 < 4 && v >= 20 ? suffixes[(v - 20) % 10] : v < 4 ? suffixes[v] : "th"
        return "\(monthLabels[parts[1] - 1]) \(n)\(suffix) '\(String(format: "%02d", parts[0] % 100))"
    }
}
