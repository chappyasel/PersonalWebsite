import SwiftUI

/// What a routine section draws under its header: a timeline arm, or the
/// supplement stacks under the supp-stacks essay's prose.
struct RoutineSectionBody: View {
    let content: RoutineContent
    let prose: [NotionBlock]

    var body: some View {
        switch content {
        case .timeline(let arc, let entries):
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(entries.enumerated()), id: \.offset) { _, entry in
                    TimelineEntryView(entry: entry, arc: arc)
                }
            }
        case .supplements(let am, let pm):
            VStack(alignment: .leading, spacing: 24) {
                if !prose.isEmpty { BlockList(blocks: prose).padding(.top, 8) }
                VStack(alignment: .leading, spacing: 32) {
                    let stacks = SystemsManifest.shared.routine.suppStacks.stacks
                    ForEach(stacks, id: \.label) { stack in
                        StackView(stack: stack, supplements: stack.arc == "am" ? am : pm)
                    }
                }
            }
            .padding(.bottom, 16)
        }
    }
}

/// The arm's inks (`.dl-tl[data-arc]` in daylight.css).
enum RoutineInk {
    static func time(_ arc: String) -> Color { DaylightInk.accent(arc) ?? DaylightInk.muted }
    static func line(_ arc: String) -> Color { DaylightInk.token("dl-\(arc)-line", alpha: 0.8) }
    static func chip(_ arc: String, alpha: Double = 1) -> Color { DaylightInk.token("dl-\(arc)-chip", alpha: alpha) }
}

// MARK: - Timeline

/// One entry (`TimelineEntry`): the time, the arm's dot on its spine, a
/// caret and the title; a tap opens its Notion body under it. At phone
/// width the spine is a segment per row, so an open body breaks it.
private struct TimelineEntryView: View {
    let entry: RoutineData.Entry
    let arc: String
    @State private var open = false
    @ScaledMetric(relativeTo: .footnote) private var timeColumn: CGFloat = 63
    @ScaledMetric(relativeTo: .body) private var rowPadding: CGFloat = 9

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Text(entry.time)
                    .font(.system(.caption, design: .monospaced))
                    .monospacedDigit()
                    .foregroundStyle(RoutineInk.time(arc))
                    .lineLimit(1)
                    .frame(width: timeColumn, alignment: .trailing)
                ZStack {
                    Circle().fill(RoutineInk.chip(arc, alpha: 0.25)).frame(width: 15, height: 15)
                    Circle().fill(RoutineInk.chip(arc)).frame(width: 9, height: 9)
                }
                .frame(width: 20)
                Caret(open: open, lineHeight: 24)
                    .frame(width: 15)
                Text(entry.title)
                    .font(DaylightInk.serif(.body, bold: true))
                    .foregroundStyle(DaylightInk.foreground)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, rowPadding)
            // The spine's segment, through the dot's centre.
            .background(alignment: .leading) {
                RoutineInk.line(arc)
                    .frame(width: 2)
                    .clipShape(Capsule())
                    .padding(.leading, timeColumn + 9)
            }
            .contentShape(Rectangle())
            .onTapGesture {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.24)) { open.toggle() }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isButton)
            .accessibilityHint(open ? "Folds" : "Opens")

            if open {
                BlockList(blocks: entry.blocks)
                    .padding(.leading, 20)
                    .padding(.top, 4)
                    .padding(.bottom, 16)
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .clipped()
    }
}

// MARK: - Supplements

/// One stack (`SupplementSubSection`): its label and daily total over a
/// two-column grid of cards.
private struct StackView: View {
    let stack: SystemsManifest.Routine.Stack
    let supplements: [RoutineData.Supplement]

    var body: some View {
        if !supplements.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Image(Icon.bold(stack.glyph))
                        .resizable()
                        .frame(width: 15, height: 15)
                        .foregroundStyle(RoutineInk.time(stack.arc))
                    Text(stack.label.uppercased())
                        .font(DaylightInk.serif(.caption, bold: true))
                        .tracking(1.2)
                        .foregroundStyle(DaylightInk.muted)
                    Spacer(minLength: 8)
                    Text(RoutineData.costLabel(supplements))
                        .font(.system(.caption2, design: .monospaced))
                        .monospacedDigit()
                        .foregroundStyle(DaylightInk.muted.opacity(0.8))
                }
                LazyVGrid(
                    columns: [GridItem(.flexible(), spacing: 10, alignment: .top),
                              GridItem(.flexible(), spacing: 10, alignment: .top)],
                    spacing: 10
                ) {
                    ForEach(Array(supplements.enumerated()), id: \.offset) { _, supplement in
                        SupplementCard(supplement: supplement, arc: stack.arc)
                    }
                }
            }
        }
    }
}

/// One supplement (`SupplementCard`): name, dose in the arm's ink, cost a
/// day, and what it's for; a linked one opens its page in Safari.
private struct SupplementCard: View {
    let supplement: RoutineData.Supplement
    let arc: String

    var body: some View {
        let card = VStack(alignment: .leading, spacing: 4) {
            Text(supplement.name)
                .font(DaylightInk.serif(.subheadline, bold: true))
                .foregroundStyle(DaylightInk.foreground)
                .multilineTextAlignment(.leading)
            HStack(spacing: 10) {
                if !supplement.dosage.isEmpty {
                    Text(supplement.dosage)
                        .font(.system(.caption2, design: .monospaced).weight(.semibold))
                        .foregroundStyle(RoutineInk.time(arc))
                }
                if !supplement.costPerDay.isEmpty {
                    Text("\(supplement.costPerDay)/day")
                        .font(.system(.caption2, design: .monospaced))
                        .foregroundStyle(DaylightInk.muted.opacity(0.7))
                }
            }
            .monospacedDigit()
            if !supplement.benefits.isEmpty {
                Text(supplement.benefits)
                    .font(DaylightInk.serif(.caption))
                    .foregroundStyle(DaylightInk.muted.opacity(0.85))
                    .multilineTextAlignment(.leading)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(DaylightInk.border))

        if let link = supplement.link, let url = URL(string: link) {
            Button { SystemsLinks.presentSafari(url) } label: { card }
                .buttonStyle(.plain)
                .accessibilityHint("Opens its page")
        } else {
            card
        }
    }
}
