import Charts
import SwiftUI

// MARK: Training History

/// `TrainingOverYears`: the year stepper and year-over-year chip, the four
/// stats, the pace line, mode and metric, the stacked bars and the legend.
struct TrainingHistoryCard: View {
    let snapshot: LiftsSnapshot
    @State private var store = LiftsStore.shared
    @State private var selectedBar: String?
    @State private var highlighted: String?

    var body: some View {
        let analytics = snapshot.analytics
        let indexes = TrainingHistory.indexes(categoryVolume: snapshot.categoryVolume, splits: snapshot.splits)
        let stats = TrainingHistory.stats(analytics, scope: store.scope)
        let bars = TrainingHistory.chart(stats, indexes: indexes, metric: store.metric, mode: store.mode)
        let legend = TrainingHistory.legend(stats, indexes: indexes, metric: store.metric)
        VStack(spacing: 16) {
            header(stats)
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 20) {
                ForEach(TrainingHistory.summary(
                    stats, scope: store.scope, mode: store.mode, firstWeek: analytics.weekly.first?.period
                )) { item in
                    summaryCell(item)
                }
            }
            if let pace = TrainingHistory.paceText(stats) {
                Text(pace).font(.caption).foregroundStyle(LiftsInk.muted)
            }
            // Two rows: side by side, "Workouts" doesn't fit a phone.
            VStack(spacing: 8) {
                Picker("Mode", selection: $store.mode) {
                    ForEach(TrainingHistory.Mode.allCases) { Text($0.label).tag($0) }
                }
                Picker("Metric", selection: $store.metric) {
                    ForEach(TrainingHistory.Metric.allCases) { Text($0.label).tag($0) }
                }
            }
            .pickerStyle(.segmented)
            tooltip(bars)
            chart(bars, keys: TrainingHistory.stackKeys(store.metric, categories: indexes.categories))
                .frame(height: 220)
            legendChips(legend, stats: stats)
            if store.metric == .workouts {
                Text(TrainingHistory.pacificNote).font(.caption2).foregroundStyle(LiftsInk.faint)
            }
        }
        .animation(.easeInOut(duration: 0.2), value: store.scope)
        .sensoryFeedback(.selection, trigger: store.scope)
        .sensoryFeedback(.selection, trigger: store.metric)
        .sensoryFeedback(.selection, trigger: store.mode)
        .onChange(of: store.metric) { highlighted = nil }
    }

    private func header(_ stats: TrainingHistory.Stats) -> some View {
        let back = TrainingHistory.step(stats.years, scope: store.scope, forward: false)
        let forward = TrainingHistory.step(stats.years, scope: store.scope, forward: true)
        return HStack {
            HStack(spacing: 4) {
                Button { if let back { store.scope = back } } label: {
                    Label("Previous year", image: Icon.bold("CaretLeft"))
                }
                .disabled(back == nil)
                Text(TrainingHistory.scopeTitle(store.scope))
                    .font(LiftsInk.rounded(.title3, .semibold))
                    .foregroundStyle(LiftsInk.text)
                    .frame(minWidth: 96)
                    .contentTransition(.numericText())
                Button { if let forward { store.scope = forward } } label: {
                    Label(TrainingHistory.forwardLabel(stats.years, scope: store.scope), image: Icon.bold("CaretRight"))
                }
                .disabled(forward == nil)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderless)
            .tint(LiftsInk.muted)
            Spacer()
            if let delta = stats.delta, let text = TrainingHistory.deltaText(stats) {
                Button(text) { store.scope = delta.prevYear }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(delta.pct >= 0 ? LiftsInk.up : LiftsInk.down)
                    .buttonStyle(.plain)
                    .accessibilityLabel("View \(delta.prevYear)")
            }
        }
    }

    private func summaryCell(_ item: TrainingHistory.SummaryItem) -> some View {
        VStack(spacing: 4) {
            HStack(spacing: 6) {
                Image(Icon.bold(Self.summaryIcon[item.metric] ?? "Hash"))
                    .resizable()
                    .frame(width: 16, height: 16)
                Text(item.label)
            }
            .font(.caption)
            .foregroundStyle(LiftsInk.muted)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(item.value)
                    .font(LiftsInk.rounded(.title, .bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                if let unit = item.unit {
                    Text(unit).font(.subheadline.weight(.medium))
                }
            }
            .foregroundStyle(LiftsInk.text)
            if let subline = item.subline {
                Text(subline).font(.caption).foregroundStyle(LiftsInk.faint)
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private static let summaryIcon = [
        "workouts": "Hash", "sets": "SquaresFour", "volume": "Barbell", "hours": "Clock",
    ]

    /// The touched bar's rows, above the chart where a finger can't hide
    /// them; a line that keeps its height when nothing is touched.
    @ViewBuilder private func tooltip(_ bars: [TrainingHistory.Bar]) -> some View {
        let metric = store.metric, mode = store.mode
        if let label = selectedBar, let bar = bars.first(where: { $0.label == label }) {
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(bar.label).fontWeight(.semibold)
                    Spacer()
                    Text("\(TrainingHistory.totalLabel(metric, mode: mode)) \(TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: bar.value))")
                        .fontWeight(.semibold)
                }
                FlowLayout(spacing: 10) {
                    ForEach(TrainingHistory.tooltipRows(bar, metric: metric), id: \.key) { row in
                        HStack(spacing: 4) {
                            Circle().fill(LiftsInk.css(TrainingHistory.stackColor(metric, row.key))).frame(width: 7, height: 7)
                            Text(row.key).foregroundStyle(LiftsInk.muted)
                            Text(TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: row.value))
                        }
                    }
                    if bar.projected > 0 {
                        Text("Projected \(TrainingHistory.formatMetric(metric.rawValue, mode: mode, value: bar.value + bar.projected))")
                            .foregroundStyle(LiftsInk.faint)
                    }
                }
            }
            .font(.caption)
            .foregroundStyle(LiftsInk.text)
            .monospacedDigit()
            .padding(8)
            .background(LiftsInk.background, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func chart(_ bars: [TrainingHistory.Bar], keys: [String]) -> some View {
        let metric = store.metric
        return Chart {
            ForEach(bars) { bar in
                ForEach(bar.segments, id: \.key) { segment in
                    if segment.value > 0 {
                        BarMark(x: .value("Period", bar.label), y: .value(metric.label, segment.value))
                            .foregroundStyle(LiftsInk.css(TrainingHistory.stackColor(metric, segment.key)))
                            .opacity(highlighted == nil || highlighted == segment.key ? 1 : 0.25)
                            .cornerRadius(bar.topKey == segment.key ? 3 : 0)
                    }
                }
                if bar.projected > 0 {
                    BarMark(x: .value("Period", bar.label), y: .value("Projected", bar.projected))
                        .foregroundStyle(LiftsInk.text.opacity(0.12))
                        .cornerRadius(3)
                }
            }
            if let selectedBar {
                RuleMark(x: .value("Period", selectedBar))
                    .foregroundStyle(LiftsInk.text.opacity(0.05))
                    .lineStyle(StrokeStyle(lineWidth: 18))
            }
        }
        .chartXSelection(value: $selectedBar)
        .chartXAxis {
            AxisMarks { value in
                AxisValueLabel {
                    if let label = value.as(String.self) {
                        Text(TrainingHistory.axisLabel(scope: store.scope, label: label)).font(.caption2)
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { value in
                AxisGridLine().foregroundStyle(LiftsInk.edge.opacity(0.6))
                AxisValueLabel {
                    if let number = value.as(Double.self) {
                        Text(TrainingHistory.axisTick(number)).font(.caption2)
                    }
                }
            }
        }
        .sensoryFeedback(.selection, trigger: selectedBar)
    }

    /// Tap a chip to light its segments and show its number, where the
    /// site's chips react to the pointer.
    private func legendChips(_ legend: (keys: [String], totals: [String: Double]), stats: TrainingHistory.Stats) -> some View {
        let metric = store.metric, mode = store.mode
        return FlowLayout(spacing: 4, alignment: .center) {
            ForEach(legend.keys, id: \.self) { key in
                let on = highlighted == key
                Button {
                    withAnimation(.easeInOut(duration: 0.15)) { highlighted = on ? nil : key }
                } label: {
                    HStack(spacing: 5) {
                        Circle().fill(LiftsInk.css(TrainingHistory.stackColor(metric, key))).frame(width: 8, height: 8)
                        Text(key)
                        if on {
                            Text(TrainingHistory.legendValue(stats, total: legend.totals[key] ?? 0, metric: metric, mode: mode))
                                .fontWeight(.medium)
                                .monospacedDigit()
                            if metric == .workouts, let range = TrainingHistory.todRanges[key] {
                                Text(range).foregroundStyle(LiftsInk.faint)
                            }
                        }
                    }
                    .font(.caption2)
                    .foregroundStyle(on ? LiftsInk.heading : LiftsInk.muted)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 3)
                    .background(on ? LiftsInk.background : .clear, in: RoundedRectangle(cornerRadius: 6))
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
        .sensoryFeedback(.selection, trigger: highlighted)
    }
}

// MARK: Strength Progression

/// `StrengthProgressionChart`: range and mode, the lifts as removable pills
/// with Add, the Aggregate stats and explainer, and the chart.
struct StrengthProgressionCard: View {
    let snapshot: LiftsSnapshot
    @State private var store = LiftsStore.shared
    @State private var pillsOpen = false
    @State private var adding = false
    @State private var selectedDate: Date?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("Range", selection: $store.range) {
                ForEach(StrengthProgression.timeRanges, id: \.months) { Text($0.label).tag($0.months) }
            }
            .pickerStyle(.segmented)
            Picker("Mode", selection: Binding(get: { store.chartMode }, set: { store.chartModeChoice = $0 })) {
                ForEach(StrengthProgression.Mode.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            HStack {
                Button {
                    withAnimation(.easeInOut(duration: 0.2)) { pillsOpen.toggle() }
                } label: {
                    HStack(spacing: 4) {
                        Text(StrengthProgression.exerciseCountLabel(store.selected.count))
                        Image(Icon.bold("CaretDown"))
                            .resizable()
                            .frame(width: 10, height: 10)
                            .rotationEffect(.degrees(pillsOpen ? 180 : 0))
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(LiftsInk.muted)
                }
                .buttonStyle(.plain)
                Spacer()
                Button { adding = true } label: {
                    HStack(spacing: 4) {
                        Image(Icon.bold("Plus")).resizable().frame(width: 11, height: 11)
                        Text(StrengthProgression.Labels.add)
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(LiftsInk.muted)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .overlay(Capsule().strokeBorder(LiftsInk.faint, style: StrokeStyle(lineWidth: 1, dash: [3, 2])))
                }
                .buttonStyle(.plain)
            }
            if pillsOpen { pills.transition(.opacity) }
            content
        }
        .sensoryFeedback(.selection, trigger: store.range)
        .sensoryFeedback(.selection, trigger: store.chartMode)
        .sensoryFeedback(.selection, trigger: store.selected)
        .sheet(isPresented: $adding) {
            AddLiftSheet(exercises: snapshot.topExercises)
        }
        .task { await store.loadProgression() }
    }

    private var pills: some View {
        FlowLayout(spacing: 6) {
            ForEach(store.selected, id: \.self) { exercise in
                Button { withAnimation { store.toggle(exercise) } } label: {
                    HStack(spacing: 5) {
                        CategoryDot(category: StrengthProgression.category(of: exercise, exercises: snapshot.topExercises), size: 8)
                        Text(StrengthProgression.shortenName(exercise))
                        Image(Icon.bold("X")).resizable().frame(width: 9, height: 9).foregroundStyle(LiftsInk.faint)
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(LiftsInk.text)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(LiftsInk.card, in: Capsule())
                    .overlay(Capsule().stroke(LiftsInk.edge))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Remove \(exercise)")
            }
        }
    }

    @ViewBuilder private var content: some View {
        if store.selected.isEmpty {
            placeholder(StrengthProgression.Labels.emptySelection)
        } else if let rows = store.progressionRows {
            let series = StrengthProgression.series(rows, selected: store.selected, range: store.range, mode: store.chartMode)
            if series.isEmpty {
                placeholder(StrengthProgression.Labels.noData)
            } else {
                if case .aggregate(_, let trendline?) = series {
                    aggregateStats(trendline)
                }
                ProgressionChart(series: series, exercises: snapshot.topExercises, selectedDate: $selectedDate)
                    .frame(height: 320)
            }
        } else if store.progressionLoad == .failed {
            LiftsErrorCard(label: LiftsDashboard.Section.progression.errorLabel) {
                Task { await store.loadProgression() }
            }
        } else {
            ProgressView().frame(maxWidth: .infinity, minHeight: 320)
        }
    }

    private func placeholder(_ text: String) -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(LiftsInk.faint)
            .frame(maxWidth: .infinity, minHeight: 320)
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(LiftsInk.edge, style: StrokeStyle(lineWidth: 1, dash: [4, 3])))
    }

    private func aggregateStats(_ trendline: StrengthProgression.Trendline) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            FlowLayout(spacing: 16) {
                ForEach(StrengthProgression.aggregateStats(trendline), id: \.label) { stat in
                    Text("\(Text("\(stat.label): ").foregroundStyle(LiftsInk.muted))\(Text(stat.value).fontWeight(.medium).foregroundStyle(LiftsInk.text))")
                        .font(.caption)
                }
            }
            Text(StrengthProgression.explainer(store.selected.count))
                .font(.caption)
                .foregroundStyle(LiftsInk.faint)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// The lines (All, PR) or the aggregate with its fit, PRs per month on a
/// scaled trailing axis, the July anchors, next July's target, the
/// asymptote and the Jan 1 lines. A drag shows a date's values above it.
private struct ProgressionChart: View {
    let series: StrengthProgression.Series
    let exercises: [TopExercise]
    @Binding var selectedDate: Date?

    private static let blue = LiftsInk.dynamic(light: 0x3B82F6, dark: 0x60A5FA)
    private static let red = LiftsInk.dynamic(light: 0xEF4444, dark: 0xF87171)
    private static let green = LiftsInk.dynamic(light: 0x22C55E, dark: 0x4ADE80)
    private static let prBars = LiftsInk.dynamic(light: 0x2A9D90, dark: 0x2EB88A)

    private func date(_ iso: String) -> Date { Date(timeIntervalSince1970: StrengthProgression.dayMs(iso) / 1000) }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            readout
            chart
        }
    }

    // MARK: Readout

    /// The point nearest the finger.
    private var nearestDate: String? {
        guard let selectedDate else { return nil }
        let target = selectedDate.timeIntervalSince1970 * 1000
        return series.dates.min { abs(StrengthProgression.dayMs($0) - target) < abs(StrengthProgression.dayMs($1) - target) }
    }

    @ViewBuilder private var readout: some View {
        if let iso = nearestDate {
            VStack(alignment: .leading, spacing: 2) {
                Text(StrengthProgression.fullDate(iso)).fontWeight(.medium)
                switch series {
                case .aggregate(let points, _):
                    if let p = points.first(where: { $0.date == iso }) {
                        if let total = p.total {
                            Text("\(StrengthProgression.Labels.total): \(ReadingStats.grouped(total, locale: .current)) lbs")
                        }
                        if p.prCount > 0 {
                            Text("\(StrengthProgression.Labels.prCount): \(p.prCount)").foregroundStyle(LiftsInk.muted)
                        }
                    }
                case .lines(let points, let keys):
                    if let p = points.first(where: { $0.date == iso }) {
                        FlowLayout(spacing: 10) {
                            ForEach(keys.filter { p.values[$0] != nil }, id: \.self) { key in
                                HStack(spacing: 4) {
                                    Circle().fill(color(key)).frame(width: 7, height: 7)
                                    Text(StrengthProgression.shortenName(key)).foregroundStyle(LiftsInk.muted)
                                    Text(ReadingStats.jsString(p.values[key]!))
                                }
                            }
                        }
                    }
                }
            }
            .font(.caption)
            .foregroundStyle(LiftsInk.text)
            .monospacedDigit()
            .padding(8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(LiftsInk.background, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func color(_ exercise: String) -> Color {
        LiftsInk.category(StrengthProgression.category(of: exercise, exercises: exercises))
    }

    // MARK: Chart

    /// Jan 1 lines inside the plotted span: the site's chart clips the rest.
    private func yearLines(through last: Date) -> [Int] {
        StrengthProgression.yearLines(series.dates).filter { date("\($0)-01-01") <= last }
    }

    @ViewBuilder private var chart: some View {
        switch series {
        case .lines(let points, let keys):
            linesChart(points, keys: keys)
        case .aggregate(let points, let trendline):
            aggregateChart(points, trendline: trendline)
            aggregateLegend(trendline != nil)
        }
    }

    /// The site's chart config names each mark: the total, the PR bars, and
    /// with a fit, the trendline and its target.
    private func aggregateLegend(_ fitted: Bool) -> some View {
        let labels = StrengthProgression.Labels.self
        var items: [(String, Color, Bool)] = [(labels.total, Self.blue, false), (labels.prCount, Self.prBars.opacity(0.5), false)]
        if fitted { items += [(labels.trendline, Self.red, true), (labels.target, Self.green, false)] }
        return FlowLayout(spacing: 12, alignment: .center) {
            ForEach(items, id: \.0) { item in
                HStack(spacing: 5) {
                    if item.2 {
                        Capsule().stroke(item.1, style: StrokeStyle(lineWidth: 2, dash: [3, 2])).frame(width: 12, height: 2)
                    } else {
                        RoundedRectangle(cornerRadius: 1.5).fill(item.1).frame(width: 12, height: 3)
                    }
                    Text(item.0)
                }
                .font(.caption2)
                .foregroundStyle(LiftsInk.muted)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func yearRules(through last: Date) -> some ChartContent {
        ForEach(yearLines(through: last), id: \.self) { year in
            RuleMark(x: .value("Year", date("\(year)-01-01")))
                .foregroundStyle(LiftsInk.faint.opacity(0.5))
                .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                .annotation(position: .top, alignment: .center, spacing: 0) {
                    Text(String(year)).font(.caption2).foregroundStyle(LiftsInk.muted)
                }
        }
    }

    private func linesChart(_ points: [StrengthProgression.LinePoint], keys: [String]) -> some View {
        let domain = Self.paddedDomain(points.flatMap { Array($0.values.values) })
        let first = points.first.map { date($0.date) } ?? Date()
        let last = points.last.map { date($0.date) } ?? Date()
        return Chart {
            yearRules(through: last)
            ForEach(keys, id: \.self) { key in
                ForEach(points.filter { $0.values[key] != nil }) { p in
                    LineMark(x: .value("Date", date(p.date)), y: .value("Est. 1RM", p.values[key]!), series: .value("Lift", key))
                        .foregroundStyle(color(key))
                        .lineStyle(StrokeStyle(lineWidth: 2))
                        .interpolationMethod(.monotone)
                }
            }
            if let iso = nearestDate {
                RuleMark(x: .value("Date", date(iso))).foregroundStyle(LiftsInk.faint.opacity(0.6))
            }
        }
        .chartXScale(domain: first...max(last, first.addingTimeInterval(86_400)))
        .chartYScale(domain: domain)
        .chartXSelection(value: $selectedDate)
        .chartXAxis { dateAxis }
        .chartYAxis { valueAxis(label: StrengthProgression.Labels.axis) }
        .chartYAxisLabel(StrengthProgression.Labels.axis, position: .leading)
    }

    private func aggregateChart(_ points: [StrengthProgression.AggregatePoint], trendline: StrengthProgression.Trendline?) -> some View {
        var values = points.compactMap(\.total) + points.compactMap(\.trendTotal)
        if let trendline {
            values.append(ReadingStats.jsRound(trendline.fit.a))
            values.append(trendline.target.total)
        }
        let domain = Self.paddedDomain(values)
        let maxPR = max(points.map(\.prCount).max() ?? 0, 1)
        // PRs per month ride on the lower third of the value axis.
        let prScale = (domain.upperBound - domain.lowerBound) * 0.35 / Double(maxPR)
        let first = points.first.map { date($0.date) } ?? Date()
        let last = points.last.map { date($0.date) } ?? Date()
        return Chart {
            yearRules(through: last)
            ForEach(points.filter { $0.prCount > 0 }) { p in
                BarMark(
                    x: .value("Date", date(p.date)),
                    yStart: .value("PRs", domain.lowerBound),
                    yEnd: .value("PRs", domain.lowerBound + Double(p.prCount) * prScale),
                    width: .fixed(5)
                )
                .foregroundStyle(Self.prBars.opacity(0.25))
            }
            if let trendline {
                ForEach(points.filter { $0.trendTotal != nil }) { p in
                    LineMark(x: .value("Date", date(p.date)), y: .value("Trend", p.trendTotal!), series: .value("Series", "trend"))
                        .foregroundStyle(Self.red)
                        .lineStyle(StrokeStyle(lineWidth: 2, dash: [6, 3]))
                        .interpolationMethod(.monotone)
                }
                RuleMark(y: .value("Asymptote", ReadingStats.jsRound(trendline.fit.a)))
                    .foregroundStyle(Self.green)
                    .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [6, 3]))
                    .annotation(position: .top, alignment: .leading, spacing: 2) {
                        Text("\(ReadingStats.grouped(ReadingStats.jsRound(trendline.fit.a), locale: .current)) lbs")
                            .font(.caption2).foregroundStyle(Self.green)
                    }
                ForEach(trendline.julyPoints, id: \.date) { anchor in
                    PointMark(x: .value("Date", date(anchor.date)), y: .value("Total", anchor.total))
                        .foregroundStyle(Self.red)
                        .symbolSize(40)
                        .annotation(position: .top, spacing: 4) {
                            Text(ReadingStats.grouped(anchor.total, locale: .current))
                                .font(.caption2).foregroundStyle(Self.red)
                        }
                }
                PointMark(x: .value("Date", date(trendline.target.date)), y: .value("Total", trendline.target.total))
                    .foregroundStyle(Self.green)
                    .symbolSize(60)
                    .annotation(position: .bottomLeading, spacing: 4) {
                        Text("\(ReadingStats.grouped(trendline.target.total, locale: .current)) lbs")
                            .font(.caption2).foregroundStyle(Self.green)
                    }
            }
            ForEach(points.filter { $0.total != nil }) { p in
                LineMark(x: .value("Date", date(p.date)), y: .value("Total 1RM", p.total!), series: .value("Series", "total"))
                    .foregroundStyle(Self.blue)
                    .lineStyle(StrokeStyle(lineWidth: 2))
                    .interpolationMethod(.monotone)
            }
            if let iso = nearestDate {
                RuleMark(x: .value("Date", date(iso))).foregroundStyle(LiftsInk.faint.opacity(0.6))
            }
        }
        .chartXScale(domain: first...max(last, first.addingTimeInterval(86_400)))
        .chartYScale(domain: domain)
        .chartXSelection(value: $selectedDate)
        .chartXAxis { dateAxis }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 5)) { value in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3])).foregroundStyle(LiftsInk.edge)
                AxisValueLabel {
                    if let number = value.as(Double.self) { Text(ReadingStats.jsString(number)).font(.caption2) }
                }
            }
            // The trailing axis reads the bars back as PR counts.
            AxisMarks(position: .trailing, values: Self.prTicks(maxPR).map { domain.lowerBound + Double($0) * prScale }) { value in
                AxisValueLabel {
                    if let number = value.as(Double.self) {
                        Text(String(Int(((number - domain.lowerBound) / prScale).rounded()))).font(.caption2)
                    }
                }
            }
        }
        .chartYAxisLabel(StrengthProgression.Labels.aggregateAxis, position: .leading)
        .chartYAxisLabel(StrengthProgression.Labels.prAxis, position: .trailing)
    }

    private var dateAxis: some AxisContent {
        AxisMarks(values: .automatic(desiredCount: 4)) { value in
            AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3])).foregroundStyle(LiftsInk.edge)
            AxisValueLabel(centered: false, anchor: .top, collisionResolution: .greedy(minimumSpacing: 8)) {
                if let day = value.as(Date.self) {
                    Text(StrengthProgression.shortDate(StrengthProgression.isoDay(day))).font(.caption2)
                }
            }
        }
    }

    private func valueAxis(label: String) -> some AxisContent {
        AxisMarks(position: .leading, values: .automatic(desiredCount: 5)) { value in
            AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3])).foregroundStyle(LiftsInk.edge)
            AxisValueLabel {
                if let number = value.as(Double.self) { Text(ReadingStats.jsString(number)).font(.caption2) }
            }
        }
    }

    private static func prTicks(_ maxPR: Int) -> [Int] {
        let step = max(1, Int((Double(maxPR) / 3).rounded(.up)))
        return Array(stride(from: 0, through: maxPR, by: step))
    }

    /// Recharts' "auto" domain, near enough: the data's range, padded.
    private static func paddedDomain(_ values: [Double]) -> ClosedRange<Double> {
        guard let lo = values.min(), let hi = values.max() else { return 0...1 }
        let pad = max((hi - lo) * 0.08, 10)
        return (lo - pad)...(hi + pad)
    }
}

/// The Add picker as a sheet: the strongest unselected lifts that match,
/// as the site's dropdown lists them.
private struct AddLiftSheet: View {
    let exercises: [TopExercise]
    @State private var store = LiftsStore.shared
    @State private var search = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            let rows = StrengthProgression.addable(exercises, selected: store.selected, search: search)
            List {
                if rows.isEmpty {
                    Text(StrengthProgression.Labels.noMatches)
                        .foregroundStyle(LiftsInk.faint)
                        .frame(maxWidth: .infinity)
                }
                ForEach(rows) { exercise in
                    let fits = StrengthProgression.toggle(
                        store.selected, exercise.displayName, exercises: store.snapshot?.topExercises ?? []
                    ).count <= LiftsStore.selectionLimit
                    Button {
                        store.toggle(exercise.displayName)
                        dismiss()
                    } label: {
                        HStack(spacing: 10) {
                            CategoryDot(category: exercise.category, size: 8)
                            Text(exercise.displayName).foregroundStyle(LiftsInk.text).lineLimit(1)
                            Spacer()
                            Text("\(ReadingStats.jsString(ReadingStats.jsRound(exercise.bestOneRM))) lbs")
                                .foregroundStyle(LiftsInk.faint)
                                .monospacedDigit()
                        }
                        .font(.subheadline)
                        .opacity(fits ? 1 : 0.4)
                    }
                    .disabled(!fits)
                }
                if store.selected.count >= LiftsStore.selectionLimit {
                    Text("Up to \(LiftsStore.selectionLimit) lifts at a time. Remove one to add another.")
                        .font(.caption)
                        .foregroundStyle(LiftsInk.faint)
                }
            }
            .searchable(
                text: $search,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: StrengthProgression.Labels.searchPlaceholder
            )
            .navigationTitle(StrengthProgression.Labels.add)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { dismiss() } label: { Label("Close", image: Icon.bold("X")) }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: Layout

/// Wraps its children onto as many lines as they need, like the site's
/// `flex-wrap` rows of pills and chips.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6
    var alignment: HorizontalAlignment = .leading

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = arrange(proposal.width ?? .infinity, subviews)
        let height = rows.reduce(0) { $0 + $1.height } + spacing * CGFloat(max(rows.count - 1, 0))
        let width = rows.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in arrange(bounds.width, subviews) {
            var x = alignment == .center ? bounds.minX + (bounds.width - row.width) / 2 : bounds.minX
            for index in row.items {
                let size = subviews[index].sizeThatFits(.unspecified)
                subviews[index].place(at: CGPoint(x: x, y: y + (row.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private struct Row {
        var items: [Int] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func arrange(_ maxWidth: CGFloat, _ subviews: Subviews) -> [Row] {
        var rows: [Row] = []
        var row = Row()
        for index in subviews.indices {
            let size = subviews[index].sizeThatFits(.unspecified)
            let needed = row.items.isEmpty ? size.width : row.width + spacing + size.width
            if needed > maxWidth, !row.items.isEmpty {
                rows.append(row)
                row = Row()
            }
            row.width = row.items.isEmpty ? size.width : row.width + spacing + size.width
            row.height = max(row.height, size.height)
            row.items.append(index)
        }
        if !row.items.isEmpty { rows.append(row) }
        return rows
    }
}
