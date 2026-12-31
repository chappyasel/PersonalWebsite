import SwiftUI

/// What a list knows about the page beside it on an open iPhone Duo.
struct Beside: Equatable {
    /// The page beside the list, or nil while the list has the screen.
    var page: BooksPage?
    /// The bar's buttons and the tab bar stand along one side. A list with a
    /// page beside it doesn't reach that side to see it.
    var barOnSide = false
}

extension EnvironmentValues {
    @Entry var beside = Beside()
}

/// A tab's list and the pages opened from it. On every iPhone but the Duo
/// this is a `NavigationStack` and nothing else. A Duo pushes a page while
/// closed, and while open shows it beside the list, which has the whole
/// screen until something in it is pressed (Owner, 2026-12-29).
///
/// `NavigationSplitView` can't do that: it has no state with the list filling
/// the screen, it moves the list's buttons from the side to the top whenever
/// a page opens, and it makes its columns again in a fold.
struct BesideStack<List: View>: View {
    @Binding var path: [BooksPage]
    private let leastList: CGFloat
    private let list: () -> List

    @AppStorage private var wideList: Double
    @AppStorage private var tallList: Double
    @State private var isOpen = BesideWidth.isOpen(UIScreen.main.bounds.size)

    /// A Duo's screen is at least 466 points on its smaller side, and no
    /// other iPhone's is over 440.
    private static var isDuo: Bool {
        min(UIScreen.main.bounds.width, UIScreen.main.bounds.height) >= 460
    }

    /// `name` keeps each tab's widths apart, as each shape's are.
    init(_ name: String, path: Binding<[BooksPage]>, leastList: CGFloat = 240,
         @ViewBuilder list: @escaping () -> List) {
        _path = path
        self.leastList = leastList
        self.list = list
        // No dots: SwiftUI hears nothing from a key with one, so the edge
        // wouldn't move.
        _wideList = AppStorage(wrappedValue: 0, "beside\(name)Wide")
        _tallList = AppStorage(wrappedValue: 0, "beside\(name)Tall")
    }

    var body: some View {
        if Self.isDuo {
            NavigationStack(path: pushed) {
                GeometryReader { proxy in split(proxy) }
                    .navigationDestination(for: BooksPage.self) { BookPageView(page: $0) }
            }
            .onGeometryChange(for: Bool.self) { proxy in
                let insets = proxy.safeAreaInsets
                return BesideWidth.isOpen(CGSize(
                    width: proxy.size.width + insets.leading + insets.trailing,
                    height: proxy.size.height + insets.top + insets.bottom
                ))
            } action: { isOpen = $0 }
        } else {
            NavigationStack(path: $path) {
                list().navigationDestination(for: BooksPage.self) { BookPageView(page: $0) }
            }
        }
    }

    /// Open, nothing is pushed, and `path` still says what is beside the list.
    private var pushed: Binding<[BooksPage]> {
        Binding(get: { isOpen ? [] : path }, set: { if !isOpen { path = $0 } })
    }

    private func split(_ proxy: GeometryProxy) -> some View {
        let row = row(proxy)
        let page = isOpen ? path.last : nil
        let chosen = row.isWide ? wideList : tallList
        let split = BesideWidth.split(row, chosen: chosen > 0 ? chosen : nil)
        return HStack(spacing: 0) {
            list()
                .environment(\.beside, Beside(page: page, barOnSide: row.leading > 0 || row.trailing > 0))
                .frame(width: page == nil ? proxy.size.width : split.list)
            if let page {
                BookPageView(page: page, back: { if !path.isEmpty { path.removeLast() } })
                    .id(page.id)
                    .padding(.leading, split.gap)
                    .overlay(alignment: .leading) {
                        if split.gap == 0 {
                            BesideEdge(list: split.list) { width in
                                let width = BesideWidth.clamped(width, in: row)
                                if row.isWide { wideList = width } else { tallList = width }
                            }
                        }
                    }
                    .transition(.move(edge: .trailing).combined(with: .opacity))
            }
        }
        // A press moves the shelf over for its page. A fold only lays out again.
        .animation(.smooth(duration: 0.35), value: path.last?.id)
    }

    private func row(_ proxy: GeometryProxy) -> BesideWidth.Row {
        let insets = proxy.safeAreaInsets
        var row = BesideWidth.Row(
            window: CGSize(
                width: proxy.size.width + insets.leading + insets.trailing,
                height: proxy.size.height + insets.top + insets.bottom
            ),
            leading: insets.leading, trailing: insets.trailing, leastList: leastList
        )
        #if compiler(>=6.4.4)
        if #available(iOS 27.1, *),
           let strip = proxy.reservedRegions(kind: .division).first(where: \.isActive)?.frame,
           strip.height > strip.width {
            row.strip = (strip.minX + insets.leading)...(strip.maxX + insets.leading)
        }
        #endif
        return row
    }
}

/// The edge between a list and its page, which drags. iOS draws one only in a
/// split view (`BesideStack` says why this isn't one).
private struct BesideEdge: View {
    let list: CGFloat
    let resize: (CGFloat) -> Void
    /// The width the drag started from. SwiftUI clears it when iOS cancels the
    /// drag too, or a second drag from the same spot would jump.
    @GestureState private var start: CGFloat?
    private static let reach: CGFloat = 24

    var body: some View {
        Rectangle()
            .fill(Color(uiColor: .separator))
            .frame(width: 1)
            .overlay {
                // Seen only while it drags (Owner, 2026-12-30).
                Capsule()
                    .fill(Color(uiColor: .systemGray))
                    .frame(width: 5, height: 44)
                    .opacity(start == nil ? 0 : 1)
                    .animation(.easeOut(duration: 0.2), value: start == nil)
            }
            .frame(width: Self.reach)
            .frame(maxHeight: .infinity)
            .contentShape(Rectangle())
            .ignoresSafeArea(edges: .vertical)
            .offset(x: -Self.reach / 2)
            .gesture(
                DragGesture(minimumDistance: 2, coordinateSpace: .global)
                    .updating($start) { _, start, _ in start = start ?? list }
                    .onChanged { drag in resize((start ?? list) + drag.translation.width) }
            )
            .sensoryFeedback(.selection, trigger: start == nil)
            .accessibilityElement()
            .accessibilityIdentifier("beside-edge")
            .accessibilityLabel("List width")
            .accessibilityValue("\(Int(list)) points")
            .accessibilityAdjustableAction { resize(list + ($0 == .increment ? 40 : -40)) }
    }
}
