import Observation
import SafariServices
import SwiftUI
import WebKit

/// A book's live page (or another site page opened from one) on the Books
/// stack. Links leave the page natively: a book pushes its own screen, the
/// shelf pops to the list, another section switches tabs, and anything off
/// the site opens in a Safari sheet.
struct BookPageView: View {
    let page: BooksPage
    /// Closes the page when it stands beside its list, where no stack draws
    /// a Back button (`BesideStack`).
    var back: (() -> Void)?
    @State private var holder = BookPageHolder()

    var body: some View {
        let browser = holder.browser(for: page)
        // The saved notes cover the web view rather than replace it:
        // taking the web view away would close the browser, and a retry
        // would load a page whose links no longer reach the app.
        ZStack {
            BookWebView(browser: browser, isCovered: browser.state.savedNotes != nil, isBeside: back != nil)
                .ignoresSafeArea()
            if let saved = browser.state.savedNotes {
                OfflineBookView(book: saved, retry: browser.retryOnline)
            }
        }
            .background(Color("LaunchBackground").ignoresSafeArea())
            // The title names the screen in Back's history; the bar doesn't
            // draw it, since the page folds its own title and cover into a
            // header as it scrolls.
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if let back {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(action: back) { Label("Back", image: Icon.bold("CaretLeft")) }
                    }
                }
                ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    BookPageToolbar(browser: browser, state: browser.state)
                }
            }
    }

    private var title: String {
        if page.stack == .lifts {
            return LiftsLink.slug(page.url).flatMap { LiftsStore.shared.displayName(slug: $0) } ?? ""
        }
        guard case .book = BooksLink(page.url) else { return "" }
        let id = page.url.path.split(separator: "/").first.map(String.init) ?? ""
        return BooksStore.shared.book(id: id)?.title ?? ""
    }
}

/// Gets the screen's browser once, however often SwiftUI rebuilds the view.
@MainActor
private final class BookPageHolder {
    private var made: BookPageBrowser?

    func browser(for page: BooksPage) -> BookPageBrowser {
        if let made { return made }
        let browser = OpenPages.keeper.page(page.id) { BookPageBrowser(url: page.url, stack: page.stack) }
        made = browser
        return browser
    }
}

/// The page's row of controls under its title, as one menu at the bar's
/// right, so the folded header has the bar's width: the book's other reads
/// and links first, then the reading settings (font, theme).
private struct BookPageToolbar: View {
    let browser: BookPageBrowser
    let state: BookPageState

    var body: some View {
        Menu {
            if state.loaded {
                if !state.reads.isEmpty {
                    Section {
                        ForEach(state.reads, id: \.url) { read in
                            Button { browser.openRead(read.url) } label: {
                                Label(read.label, image: Icon.bold(read.previous
                                      ? "ArrowCounterClockwise" : "ArrowClockwise"))
                            }
                        }
                    }
                }
                Section {
                    Button { browser.copyLink() } label: { Label("Copy Link", image: Icon.bold("Link")) }
                    Button { browser.sharePage() } label: { Label("Share…", image: Icon.bold("Export")) }
                }
                Section {
                    if state.audible != nil {
                        Button { browser.openAudible() } label: {
                            Label("Listen on Audible", image: Icon.brand("audible"))
                        }
                    }
                    if state.notion != nil {
                        Button { browser.openNotion() } label: {
                            Label("View in Notion", image: Icon.brand("notion"))
                        }
                    }
                }
            }
            Section {
                Picker(selection: Binding(get: { state.font }, set: { browser.setFont($0) })) {
                    ForEach(BookPageState.fonts, id: \.value) { font in
                        Text(font.label).tag(font.value)
                    }
                } label: {
                    Label("Font", image: Icon.bold("TextAa"))
                }
                .pickerStyle(.menu)
                Picker(selection: Binding(get: { state.theme }, set: { browser.setTheme($0) })) {
                    ForEach(SiteAppearance.choices, id: \.value) { choice in
                        Label(choice.label, image: choice.icon).tag(choice.value)
                    }
                } label: {
                    Label("Theme", image: Icon.bold("CircleHalf"))
                }
                .pickerStyle(.menu)
            }
        } label: {
            Label("Book actions", image: Icon.bold("DotsThree"))
        }
    }
}

/// What the page's own row shows, read from it after each load.
@MainActor
@Observable
final class BookPageState {
    struct Read { let label: String; let url: URL; let previous: Bool }

    /// The site's order and labels (`font-toggle.tsx`).
    static let fonts: [(value: String, label: String)] = [
        ("georgia", "Georgia"), ("system", "System"), ("literata", "Literata"),
    ]

    var loaded = false
    var font = "georgia"
    var theme = SiteAppearance.theme
    var audible: URL?
    var notion: URL?
    var reads: [Read] = []
    /// The book's saved notes, shown natively while the page can't load
    /// and the phone has no saved copy of it (`OfflineBooks`).
    var savedNotes: OfflineBook?
}

/// Posts each tap on a link to the app, which opens it natively, so Next's
/// router never moves this view off its book. Links within the page (a
/// chapter's `#anchor`) are left alone.
private enum BookLinks {
    static let handler = "chappyBookLink"

    static let script = WKUserScript(
        source: """
        window.addEventListener("click", (event) => {
          if (!event.isTrusted || event.defaultPrevented || event.button !== 0) return;
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          if (!(event.target instanceof Element)) return;
          const link = event.target.closest("a[href]");
          if (!link || link.hasAttribute("download")) return;
          const url = new URL(link.href, location.href);
          if (url.protocol !== "https:" && url.protocol !== "http:") return;
          if (url.origin === location.origin && url.pathname === location.pathname
              && url.search === location.search) return;
          event.preventDefault();
          event.stopImmediatePropagation();
          window.webkit.messageHandlers.chappyBookLink.postMessage(url.href);
        }, { capture: true });
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .defaultClient
    )
}

/// The navigation bar's back button closes a book here, so the page's own
/// close button would be a second one, and so would the crumb over the
/// title (Chappy's Book Notes, back to the shelf). The row of controls
/// under the title moves to the bar's menu (`BookPageToolbar`); it stays in
/// the page, hidden, so its links still record the site's analytics events.
enum BookChrome {
    static let script = WKUserScript(
        source: """
        (() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`
            button.sheet-control[aria-label="Close"],
            [data-mobile-book-segment="identity"] > nav,
            [data-book-header-row] nav[aria-label="Breadcrumb"],
            [data-mobile-book-segment="actions"],
            div:has(> [role="group"][aria-label="Reading settings"]) { display: none !important; }
          `);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        })();
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )

    /// A book's page reaches up under the bar (`BookPageContainer`), padded
    /// by the bar's height so it rests below it. Its header pins under the
    /// bar while it folds and its title passes under; then it keeps
    /// scrolling up with the notes until it sits in the bar's line between
    /// Back and the menu, and pins there, its sides drawing in as it rises
    /// to clear the two buttons. Where the bar's line isn't the header's to
    /// rise into, the bar counts as covered instead, its height here is 0,
    /// and the header pins below it (`BookPageContainer.layoutSubviews`). With
    /// the bar's buttons along a side, its line is empty: the page rests below
    /// it and the header scrolls up into it with nothing to clear. The site's close button reserves room beside the title; with that button
    /// hidden, the room goes back to the title.
    static let rise = WKUserScript(
        source: """
        (() => {
          // The site's tags, or the same nodes by shape on a deploy without them.
          const header = "[data-book-header], [data-book-font-scope] > div.sticky";
          const row = "[data-book-header-row], [data-book-font-scope] > div.sticky > div.relative > div.flex-row";
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`
            body { padding-top: calc(var(--chappy-bar, 54) * 1px) !important; }
            :is(${header}) { top: calc((var(--chappy-bar, 54) - var(--chappy-rise, 0)) * 1px) !important; }
            @media (max-width: 499px) {
              :is(${row}) {
                padding-left: calc(24px + var(--chappy-risen, 0) * 44px) !important;
                padding-right: calc(24px + var(--chappy-risen, 0) * 44px) !important;
              }
            }
            :is(${row}) > :last-child { padding-right: 0 !important; }
          `);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

          let bar = 54, beside = false;
          const narrow = matchMedia("(max-width: 499px)");
          const place = () => {
            const root = document.documentElement;
            root.style.setProperty("--chappy-bar", String(bar));
            if (beside) {
              root.style.setProperty("--chappy-rise", String(bar));
              root.style.removeProperty("--chappy-risen");
              return;
            }
            const box = document.querySelector(header);
            const spacer = document.querySelector("[data-book-header-spacer]");
            if (!box || !spacer || !narrow.matches || !bar) {
              root.style.removeProperty("--chappy-rise");
              root.style.removeProperty("--chappy-risen");
              return;
            }
            // It rises once folded and once the title is far enough under
            // it that the compact title beside the cover is fully shown
            // (BookDetailContent fades it in from 0.5 to 0.8 under). It
            // rises until its center meets the buttons', which are 44pt
            // tall at the top of the bar.
            const title = document.querySelector('[data-mobile-book-segment="identity"]');
            const shown = title ? title.getBoundingClientRect() : null;
            const passed = shown ? shown.top + 0.8 * shown.height + scrollY - bar - box.offsetHeight : 0;
            const start = Math.max(spacer.offsetHeight, passed);
            const distance = box.offsetHeight / 2 + bar - 22;
            const rise = Math.min(Math.max(scrollY - start, 0), distance);
            root.style.setProperty("--chappy-rise", rise.toFixed(2));
            // The sides are in by halfway, so the cover clears Back before
            // it reaches the button's height.
            root.style.setProperty("--chappy-risen", Math.min(2 * rise / distance, 1).toFixed(4));
          };
          window.chappyBookBar = (height, onSide) => { bar = height; beside = onSide; place(); };
          addEventListener("scroll", place, { passive: true });
          addEventListener("resize", place);
          addEventListener("load", place);
        })();
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )

    /// The bar as the page sees it.
    struct Bar: Equatable {
        var height: CGFloat
        /// Its buttons stand along a side, clear of the page.
        var onSide: Bool
    }

    static func setBar(_ bar: Bar, on webView: WKWebView) {
        webView.evaluateJavaScript(
            "window.chappyBookBar?.(\(bar.height), \(bar.onSide)); null", in: nil, in: .page, completionHandler: nil
        )
    }
}

/// Keeps the line being read when the page's width changes, as an iPhone Duo
/// folds. The text wraps again at the new width, and the same offset would
/// show another part of it. After each scroll this notes the block under the
/// header and how far down that block the screen starts, and after a change of
/// width it scrolls back there. Other iPhones never change a page's width.
private enum PagePlace {
    static let script = WKUserScript(
        source: """
        (() => {
          const blocks = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, summary, figure, img";
          let width = innerWidth, place = null, noting = 0, settling = 0;
          // Where a fold left the page. Until it moves from there, the next
          // fold goes back to the same block, or each would drift a little.
          let rested = null;
          // Whether a finger set the page moving. It then notes every frame,
          // since a fold can come before the page is still.
          let moving = false;
          // The site's pinned header (`BookChrome.rise`) covers the top.
          const top = () => {
            const header = document.querySelector("[data-book-header], [data-book-font-scope] > div.sticky");
            return Math.max(header ? header.getBoundingClientRect().bottom : 0, 0) + 8;
          };
          const note = () => {
            if (innerWidth !== width || settling) return;
            // A bar that comes or goes in a fold moves the page a little too.
            if (rested !== null && Math.abs(scrollY - rested) < (moving ? 2 : 100)) return;
            rested = null;
            place = null;
            if (scrollY < 8) return;
            const line = top();
            for (let y = line; y < innerHeight; y += 24) {
              const block = document.elementFromPoint(innerWidth / 2, y)?.closest(blocks);
              if (!block) continue;
              const box = block.getBoundingClientRect();
              place = { block, part: Math.min((line - box.top) / box.height, 1) };
              return;
            }
          };
          const restore = () => {
            if (!place?.block.isConnected) return;
            const box = place.block.getBoundingClientRect();
            if (!box.height) return;
            // A block that started under the line keeps its distance.
            const into = place.part > 0 ? place.part * box.height : 0;
            scrollBy({ top: box.top + into - top(), behavior: "instant" });
          };
          // The bar's height and the side insets can arrive after the width,
          // so the page goes back twice.
          const settle = (last) => {
            restore();
            if (!last) {
              settling = setTimeout(settle, 700, true);
              return;
            }
            settling = 0;
            width = innerWidth;
            if (place) rested = scrollY;
          };
          addEventListener("scroll", () => {
            if (moving) note();
            clearTimeout(noting);
            noting = setTimeout(() => {
              note();
              moving = false;
            }, 120);
          }, { passive: true });
          addEventListener("touchmove", () => { moving = true; }, { passive: true });
          addEventListener("resize", () => {
            if (innerWidth === width && !settling) return;
            clearTimeout(settling);
            settling = setTimeout(settle, 300, false);
            requestAnimationFrame(restore);
          });
          // A finger on the page has a place of its own in mind.
          addEventListener("touchstart", () => {
            width = innerWidth;
            if (!settling) return;
            clearTimeout(settling);
            settling = 0;
            rested = null;
          }, { passive: true });
          // A link to a chapter can move the page less than a bar does.
          addEventListener("click", (event) => {
            if (event.target instanceof Element && event.target.closest("a[href]")) rested = null;
          }, { capture: true, passive: true });
          // Until the page's viewport tag is read, `innerWidth` is 980, and no
          // resize event says that it changed.
          addEventListener("DOMContentLoaded", () => {
            if (!settling) width = innerWidth;
          });
        })();
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .defaultClient
    )
}

/// A book's web view, reaching up under the bar. Only the status bar counts
/// as covered (its inset), so the page's header can pin in the bar's line;
/// the page pads itself by the bar's height to rest below it. A band of the
/// page's own color backs the clock, so the notes that pass the header go on
/// under it unseen. Other site pages keep the usual insets.
///
/// An iPhone Duo has no such line. Closed or open wide, its buttons, clock
/// and tab bar stand along one side, and the page keeps clear of them. iOS
/// still keeps the bar's height free at the top until it sees the page scroll,
/// which it misses after a fold, so the page pins its header there itself.
/// Open tall, the clock shares the bar's line and the page is too wide to fold
/// as a phone's does, so the whole top inset counts as covered.
final class BookPageContainer: UIView {
    let webView: WKWebView
    private let band = UIView()
    private let banded: Bool
    private var bar: BookChrome.Bar?
    /// The empty line iOS keeps at the top while the buttons are at the side.
    private static let emptyBar: CGFloat = 54
    /// Where the site's page leaves its narrow layout, whose header rises
    /// (`BookChrome.rise`).
    private static let wide: CGFloat = 500
    private var tabBarEdge: TabBarEdge?
    private var pageColor: NSKeyValueObservation?
    var barChanged: ((BookChrome.Bar) -> Void)?
    /// Beside its list the page is as narrow as a phone's, but the bar's line
    /// runs over both.
    var isBeside = false {
        didSet { if isBeside != oldValue { setNeedsLayout() } }
    }
    var isCovered = false {
        didSet {
            guard isCovered != oldValue else { return }
            tabBarEdge?.isCovered = isCovered
            setNeedsLayout()
        }
    }

    init(webView: WKWebView, banded: Bool) {
        self.webView = webView
        self.banded = banded
        super.init(frame: .zero)
        addSubview(webView)
        band.backgroundColor = UIColor(named: "LaunchBackground")
        band.isUserInteractionEnabled = false
        band.isHidden = !banded
        addSubview(band)
        tabBarEdge = TabBarEdge(scrollView: webView.scrollView, in: self)
        // The column beside the page takes the page's color, so no edge shows
        // between them. The site keeps `theme-color` on its background
        // (`THEME_COLOR`); a see-through web view has no
        // `underPageBackgroundColor` to read.
        pageColor = webView.observe(\.themeColor) { [weak self] webView, _ in
            Task { @MainActor in self?.backgroundColor = webView.themeColor }
        }
    }

    required init?(coder: NSCoder) { fatalError() }

    /// A daylight page pushed here (the manual, the routine) tilts its sky.
    override func didMoveToWindow() {
        super.didMoveToWindow()
        DeviceTilt.shared.refresh()
    }

    func takeWebView() {
        insertSubview(webView, at: 0)
        // The page still has the other view's bar.
        bar = nil
        setNeedsLayout()
    }

    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        // In a fold the page passes to another container (`PageKeeper`).
        guard webView.superview === self else { return }
        // Beside the buttons that stand along a side, not under them.
        webView.frame = CGRect(
            x: safeAreaInsets.left, y: 0,
            width: bounds.width - safeAreaInsets.left - safeAreaInsets.right, height: bounds.height
        )
        tabBarEdge?.layout(in: self)
        guard banded else { return }
        // A view off screen has no insets to read.
        guard let window else { return }
        let insets = safeAreaInsets
        // The side the buttons stand on can be the list's.
        let onSide = insets.left > 0 || insets.right > 0
            || (isBeside && window.bounds.width > window.bounds.height)
        let rises = !isBeside && bounds.width < Self.wide && !onSide
        let top = if onSide {
            max(window.safeAreaInsets.top, ScreenEdge.margin)
        } else {
            rises ? window.safeAreaInsets.top : insets.top
        }
        band.frame = CGRect(x: 0, y: 0, width: bounds.width, height: top)
        let scroll = webView.scrollView
        let content = UIEdgeInsets(top: top, left: 0, bottom: insets.bottom, right: 0)
        if scroll.contentInset != content {
            let atTop = scroll.contentOffset.y <= -scroll.contentInset.top + 1
            scroll.contentInset = content
            webView.obscuredContentInsets = content
            scroll.verticalScrollIndicatorInsets = UIEdgeInsets(
                top: onSide ? top : insets.top, left: 0, bottom: insets.bottom, right: 0
            )
            if atTop { scroll.contentOffset.y = -top }
        }
        let now = BookChrome.Bar(height: onSide ? Self.emptyBar : insets.top - top, onSide: onSide)
        // On its way in the page has the status bar's inset alone.
        if now.height > 0 || !rises, now != bar {
            bar = now
            barChanged?(now)
        }
    }
}

private struct BookWebView: UIViewRepresentable {
    let browser: BookPageBrowser
    /// The saved notes are over the web view.
    let isCovered: Bool
    let isBeside: Bool

    func makeCoordinator() -> BookPageBrowser { browser }

    func makeUIView(context: Context) -> BookPageContainer {
        let browser = context.coordinator
        let container = BookPageContainer(webView: browser.webView, banded: browser.isBook)
        container.barChanged = { [weak browser] in browser?.barChanged($0) }
        browser.containers.add(container)
        return container
    }

    func updateUIView(_ container: BookPageContainer, context: Context) {
        container.isCovered = isCovered
        container.isBeside = isBeside
    }

    static func dismantleUIView(_ container: BookPageContainer, coordinator: BookPageBrowser) {
        coordinator.containers.remove(container)
        if container.webView.superview === container {
            container.webView.removeFromSuperview()
            // Opened by a link at launch on an open Duo, a page is made beside
            // its list, then pushed, and the pushed view goes at once. The one
            // beside the list isn't in a window yet.
            coordinator.containers.allObjects.first?.takeWebView()
        }
        OpenPages.keeper.released(coordinator)
    }
}

/// One book screen's web view and its delegates. Built as SiteBrowser builds
/// a tab's: the app's look and haptics scripts, clear until the page paints,
/// the phone's text size, and the last copy for offline.
@MainActor
final class BookPageBrowser: NSObject, KeptPage, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let webView: WKWebView
    var isHeld: Bool { webView.superview != nil }
    /// The views made for this page. One at a time holds the web view.
    let containers = NSHashTable<BookPageContainer>.weakObjects()
    let state = BookPageState()
    private let url: URL
    /// The native stack this page is on, where a page with no tab pushes.
    private let stack: BooksPage.Stack
    /// Until the first page commits, its redirects load here.
    private var committed = false
    private var offlineCopy: URL?
    private var pendingCopy: URL?

    /// A book's page, whose header rises into the bar; other site pages
    /// opened from one keep the bar's usual edge.
    var isBook: Bool {
        if case .book = BooksLink(url) { return true }
        return false
    }

    init(url: URL, stack: BooksPage.Stack = .books) {
        self.url = url
        self.stack = stack
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "ChappyApp/1"
        webView = WKWebView(frame: .zero, configuration: config)
        super.init()
        let content = config.userContentController
        content.addUserScript(NativeLook.script)
        content.addUserScript(SiteHaptics.script)
        content.addUserScript(BookLinks.script)
        content.addUserScript(BookChrome.script)
        if isBook { content.addUserScript(BookChrome.rise) }
        content.addUserScript(PagePlace.script)
        content.addUserScript(TextSize.script)
        if let font = SiteFont.script { content.addUserScript(font) }
        content.addUserScript(AnalyticsSetting.script)
        content.add(self, contentWorld: .defaultClient, name: SiteHaptics.handler)
        content.add(self, contentWorld: .defaultClient, name: BookLinks.handler)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isInspectable = true
        SiteAppearance.track(webView)
        DeviceTilt.shared.track(webView)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        // No page fades at the top (Owner, 2026-12-08). A book's folded
        // header pins in the bar's line, and the container's band backs the
        // clock and sets the insets itself.
        webView.scrollView.topEdgeEffect.isHidden = true
        if isBook {
            webView.scrollView.contentInsetAdjustmentBehavior = .never
        }
        NotificationCenter.default.addObserver(
            self, selector: #selector(textSizeChanged),
            name: UIContentSizeCategory.didChangeNotification, object: nil
        )
        let refresh = UIRefreshControl()
        refresh.addTarget(self, action: #selector(pullToRefresh), for: .valueChanged)
        webView.scrollView.refreshControl = refresh
        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in self?.addressChanged() }
        }
        if Self.forcedOffline, let saved = savedBook() {
            state.savedNotes = saved
        } else {
            webView.load(URLRequest(url: url))
        }
    }

    #if DEBUG
    /// Debug builds launched with `-ChappyOffline YES` open books from their
    /// saved notes without trying the page, for simulator checks of the
    /// offline reader.
    private static let forcedOffline = UserDefaults.standard
        .volatileDomain(forName: UserDefaults.argumentDomain)["ChappyOffline"] != nil
    #else
    private static let forcedOffline = false
    #endif

    /// This book's saved notes, when the page is a book's. A book with no
    /// notes shows its title and says so, from the saved shelf.
    private func savedBook() -> OfflineBook? {
        guard isBook, let id = url.path.split(separator: "/").first.map(String.init) else { return nil }
        if let saved = OfflineBooks.shared.book(id: id) { return saved }
        return BooksStore.shared.book(id: id).map {
            OfflineBook(id: $0.id, title: $0.title, author: $0.author, notes: nil, coverUrl: $0.coverUrl,
                        notesNotSaved: $0.hasNotes)
        }
    }

    /// Pulled down on the saved notes: try the live page again. Another
    /// offline failure shows the notes again.
    /// The notes stay up until the page has loaded (`didFinish`), so a slow
    /// or failed retry never leaves the screen blank.
    func retryOnline() {
        webView.load(URLRequest(url: url))
    }

    private var urlObservation: NSKeyValueObservation?

    /// The content controller holds its handlers strongly; drop them when
    /// the screen goes so this browser and its web view are freed.
    func close() {
        urlObservation = nil
        webView.configuration.userContentController.removeAllScriptMessageHandlers()
        webView.stopLoading()
    }

    /// Next's router can still move the page without a link tap: the page's
    /// close button pushes the shelf. The shelf pops to the native list, and
    /// another book goes back here and opens on its own screen.
    private func addressChanged() {
        guard committed, offlineCopy == nil, let current = webView.url,
              current.path != url.path else { return }
        // Next's router reached a private page without a navigation action.
        if OwnerBuild.sendsToSafari(current) {
            if webView.canGoBack { webView.goBack() } else { webView.load(URLRequest(url: url)) }
            return
        }
        if stack == .lifts, LiftsLink(current) != nil {
            if webView.canGoBack { webView.goBack() }
            LiftsNavigation.shared.open(current)
            return
        }
        guard let link = BooksLink(current) else { return }
        switch link {
        case .shelf:
            BooksNavigation.shared.open(current)
        case .book(let book):
            if webView.canGoBack { webView.goBack() }
            BooksNavigation.shared.push(book)
        }
    }

    private var bar: BookChrome.Bar?

    func barChanged(_ new: BookChrome.Bar) {
        bar = new
        BookChrome.setBar(new, on: webView)
    }

    @objc private func textSizeChanged() {
        TextSize.update(webView)
    }

    @objc private func pullToRefresh() {
        if let copy = offlineCopy {
            offlineCopy = nil
            webView.load(URLRequest(url: copy))
        } else {
            webView.reload()
        }
    }

    // MARK: Controls

    /// Reads the page's hidden row into `state` for the toolbar.
    private func readControls() {
        webView.evaluateJavaScript("""
        (() => {
          const link = (label) => document.querySelector(`a[aria-label="${label}"]`)?.href ?? null;
          const reads = [...document.querySelectorAll('nav[aria-label="Other reads"] a')].map((a) => ({
            label: a.getAttribute("aria-label"), href: a.href,
          }));
          let font = null, theme = null;
          try { font = localStorage.getItem("font-preference"); theme = localStorage.getItem("theme"); } catch (_) {}
          return JSON.stringify({
            audible: link("Listen on Audible"), notion: link("View in Notion"), reads,
            font: font || document.documentElement.dataset.bookFont || "georgia",
            theme: theme || "system",
          });
        })()
        """) { [weak self] result, _ in
            guard let self, let json = result as? String,
                  let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
            else { return }
            state.audible = (object["audible"] as? String).flatMap(URL.init(string:))
            state.notion = (object["notion"] as? String).flatMap(URL.init(string:))
            state.reads = (object["reads"] as? [[String: String]] ?? []).compactMap { read in
                guard let label = read["label"], let href = read["href"], let url = URL(string: href)
                else { return nil }
                // "Previous read: 1st read" (ReadNavigation.tsx).
                let previous = label.hasPrefix("Previous")
                let title = label
                return BookPageState.Read(label: title, url: url, previous: previous)
            }
            state.font = object["font"] as? String ?? "georgia"
            state.theme = object["theme"] as? String ?? SiteAppearance.theme
            state.loaded = true
        }
    }

    /// Clicks the page's own hidden control, with its default action held
    /// back: the site's handler runs (its analytics event), and the app does
    /// the rest natively.
    private func press(_ selector: String) {
        let quoted = String(data: try! JSONSerialization.data(withJSONObject: [selector]), encoding: .utf8)!
        webView.evaluateJavaScript("""
        (() => {
          const control = document.querySelector(\(quoted)[0]);
          if (!control) return;
          control.addEventListener("click", (event) => event.preventDefault(), { once: true });
          control.click();
        })(); null
        """)
    }

    func setFont(_ font: String) {
        state.font = font
        SiteFont.choose(font)
    }

    func setTheme(_ theme: String) {
        state.theme = theme
        SiteAppearance.choose(theme, on: webView)
    }

    func copyLink() {
        press(#"[aria-label="Copy link"], [aria-label="Link copied"]"#)
        UIPasteboard.general.url = pageURL
    }

    func sharePage() {
        share(pageURL)
    }

    func openAudible() {
        press(#"a[aria-label="Listen on Audible"]"#)
        if let link = state.audible { present(link) }
    }

    func openNotion() {
        press(#"a[aria-label="View in Notion"]"#)
        if let link = state.notion { present(link) }
    }

    /// Another reading of the book opens on its own screen; the site
    /// replaces the page, the app keeps Back to this one.
    func openRead(_ link: URL) {
        follow(link)
    }

    /// The book's address without the passage a search opened it at.
    private var pageURL: URL {
        let current = offlineCopy ?? webView.url ?? url
        guard var parts = URLComponents(url: current, resolvingAgainstBaseURL: false) else { return current }
        let kept = (parts.queryItems ?? []).filter { $0.name != "hl" }
        parts.queryItems = kept.isEmpty ? nil : kept
        parts.fragment = nil
        return parts.url ?? current
    }

    // MARK: Links

    /// Opens a link as a tap on it would.
    private func follow(_ link: URL) {
        // The tap's haptic already played (SiteHaptics).
        if OwnerBuild.sendsToSafari(link) { return }
        let navigation = BooksNavigation.shared
        // A book opens on the Books tab, whichever stack this page is on.
        if navigation.open(link) {
            AppNavigation.shared.show(.books)
            return
        }
        guard let host = link.host?.lowercased(), SiteTab.isSiteHost(host) else {
            present(link)
            return
        }
        // Another section switches to its tab (an exercise or workout pushes
        // on Lifts); a page with none (the manual, the routine) opens on
        // this stack.
        if SiteBrowser.show(link) { return }
        switch stack {
        case .books: navigation.push(link)
        case .lifts: LiftsNavigation.shared.push(link)
        case .systems: SystemsNavigation.shared.push(link)
        }
    }

    private func present(_ link: URL) {
        guard link.scheme == "https" || link.scheme == "http",
              var top = webView.window?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(SFSafariViewController(url: link), animated: true)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == SiteHaptics.handler {
            SiteHaptics.play()
        } else if message.name == BookLinks.handler,
                  let href = message.body as? String, let link = URL(string: href) {
            follow(link)
        }
    }

    // MARK: Navigation

    func webView(
        _ webView: WKWebView,
        decidePolicyFor action: WKNavigationAction,
        preferences: WKWebpagePreferences
    ) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
        guard action.targetFrame?.isMainFrame != false, let target = action.request.url else {
            return (.allow, preferences)
        }
        if pendingCopy != nil {
            pendingCopy = nil
            preferences.allowsContentJavaScript = false
            return (.allow, preferences)
        }
        let scheme = target.scheme?.lowercased()
        if scheme == "mailto" || scheme == "tel" || scheme == "sms" {
            await UIApplication.shared.open(target)
            return (.cancel, preferences)
        }
        if OwnerBuild.sendsToSafari(target) { return (.cancel, preferences) }
        // The first page and its redirects, a reload, and moves within the page.
        if !committed || action.navigationType == .reload || action.navigationType == .backForward
            || isSameDocument(target) {
            return (.allow, preferences)
        }
        // A full page load the site starts itself (a book opened from its
        // notes on a phone) opens natively too.
        follow(target)
        return (.cancel, preferences)
    }

    private func isSameDocument(_ target: URL) -> Bool {
        guard let current = webView.url else { return false }
        return current.host == target.host && current.path == target.path && current.query == target.query
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        committed = true
        // Before it draws: a page rests a bar lower until it's told.
        if let bar { BookChrome.setBar(bar, on: webView) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.scrollView.refreshControl?.endRefreshing()
        TextSize.update(webView)
        if let bar { BookChrome.setBar(bar, on: webView) }
        readControls()
        if offlineCopy == nil, let current = webView.url, current.scheme == "https" {
            state.savedNotes = nil
            OfflinePages.save(webView, for: current)
        }
        #if DEBUG
        runLaunchScript()
        #endif
    }

    #if DEBUG
    private static var launchScriptRan = false

    /// Debug builds launched with `-ChappyPageScript <js>` run it once, two
    /// seconds after the first pushed page loads, so a simulator check can
    /// open the page in a given state (/meet's card open) without taps.
    private func runLaunchScript() {
        let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
        guard !Self.launchScriptRan, let script = arguments["ChappyPageScript"] as? String else { return }
        Self.launchScriptRan = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(2))
            self?.webView.evaluateJavaScript("\(script); null", completionHandler: nil)
        }
    }
    #endif

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        webView.scrollView.refreshControl?.endRefreshing()
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        webView.scrollView.refreshControl?.endRefreshing()
        guard OfflinePages.isOffline(error),
              let failed = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL else { return }
        guard let data = OfflinePages.copy(of: failed) else {
            // No saved page: the book's saved notes, if this is its page.
            if !committed || isSameDocument(url) { state.savedNotes = savedBook() }
            return
        }
        pendingCopy = failed
        offlineCopy = failed
        webView.load(data, mimeType: "application/x-webarchive", characterEncodingName: "utf-8", baseURL: failed)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView.url == nil {
            webView.load(URLRequest(url: url))
        } else {
            webView.reload()
        }
    }

    /// target=_blank links.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let link = action.request.url { follow(link) }
        return nil
    }

    /// A long press on a link: Open, Share and Copy Link, as in the tabs.
    func webView(
        _ webView: WKWebView,
        contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
        completionHandler: @escaping (UIContextMenuConfiguration?) -> Void
    ) {
        guard let link = elementInfo.linkURL, link.scheme == "https" || link.scheme == "http" else {
            completionHandler(nil)
            return
        }
        completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            UIMenu(children: [
                UIAction(title: "Open", image: Icon.image(Icon.bold("ArrowUpRight"))) { [weak self] _ in
                    self?.follow(link)
                },
                UIAction(title: "Share…", image: Icon.image(Icon.bold("Export"))) { [weak self] _ in
                    self?.share(link)
                },
                UIAction(title: "Copy Link", image: Icon.image(Icon.bold("Link"))) { _ in
                    UIPasteboard.general.url = link
                },
            ])
        })
    }

    func webView(
        _ webView: WKWebView,
        contextMenuForElement elementInfo: WKContextMenuElementInfo,
        willCommitWithAnimator animator: UIContextMenuInteractionCommitAnimating
    ) {
        guard let link = elementInfo.linkURL else { return }
        animator.addCompletion { [weak self] in self?.follow(link) }
    }

    private func share(_ link: URL) {
        guard var top = webView.window?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        let sheet = UIActivityViewController(activityItems: [link], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = webView
        top.present(sheet, animated: true)
    }
}
