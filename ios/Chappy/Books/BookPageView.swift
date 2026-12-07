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
    @State private var holder = BookPageHolder()

    var body: some View {
        let browser = holder.browser(for: page.url)
        BookWebView(browser: browser)
            .ignoresSafeArea()
            .background(Color("LaunchBackground").ignoresSafeArea())
            // The title names the screen in Back's history; the bar doesn't
            // draw it, since the page folds its own title and cover into a
            // header as it scrolls.
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1) }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    BookPageToolbar(browser: browser, state: browser.state)
                }
            }
    }

    private var title: String {
        guard case .book = BooksLink(page.url) else { return "" }
        let id = page.url.path.split(separator: "/").first.map(String.init) ?? ""
        return BooksStore.shared.book(id: id)?.title ?? ""
    }
}

/// Makes the screen's browser once, however often SwiftUI rebuilds the view.
@MainActor
private final class BookPageHolder {
    private var made: BookPageBrowser?

    func browser(for url: URL) -> BookPageBrowser {
        if let made { return made }
        let browser = BookPageBrowser(url: url)
        made = browser
        return browser
    }
}

/// The page's row of controls under its title, in the navigation bar: the
/// reading settings (font, theme) under Aa, the book's links under the
/// ellipsis, as the site groups them.
private struct BookPageToolbar: View {
    let browser: BookPageBrowser
    let state: BookPageState

    var body: some View {
        Menu {
            Section("Font") {
                ForEach(BookPageState.fonts, id: \.value) { font in
                    Toggle(font.label, isOn: Binding(
                        get: { state.font == font.value },
                        set: { if $0 { browser.setFont(font.value) } }
                    ))
                }
            }
            Section("Theme") {
                ForEach(SiteAppearance.choices, id: \.value) { choice in
                    Toggle(isOn: Binding(
                        get: { state.theme == choice.value },
                        set: { if $0 { browser.setTheme(choice.value) } }
                    )) {
                        Label(choice.label, systemImage: choice.symbol)
                    }
                }
            }
        } label: {
            Label("Reading settings", systemImage: "textformat.size")
        }
        if state.loaded {
            Menu {
                if !state.reads.isEmpty {
                    Section {
                        ForEach(state.reads, id: \.url) { read in
                            Button(read.label, systemImage: read.previous
                                   ? "arrow.counterclockwise" : "arrow.clockwise") {
                                browser.openRead(read.url)
                            }
                        }
                    }
                }
                Section {
                    Button("Copy Link", systemImage: "link") { browser.copyLink() }
                    Button("Share…", systemImage: "square.and.arrow.up") { browser.sharePage() }
                }
                Section {
                    if state.audible != nil {
                        Button("Listen on Audible", systemImage: "headphones") { browser.openAudible() }
                    }
                    if state.notion != nil {
                        Button("View in Notion", systemImage: "doc.text") { browser.openNotion() }
                    }
                }
            } label: {
                Label("Book actions", systemImage: "ellipsis")
            }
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
/// close button would be a second one; and the row of controls under the
/// title moves to the bar's right (`BookPageToolbar`). The row stays in the
/// page, hidden, so its links still record the site's analytics events.
private enum BookChrome {
    static let script = WKUserScript(
        source: """
        (() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`
            button.sheet-control[aria-label="Close"],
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
}

private struct BookWebView: UIViewRepresentable {
    let browser: BookPageBrowser

    func makeCoordinator() -> BookPageBrowser { browser }

    func makeUIView(context: Context) -> WKWebView {
        context.coordinator.webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: BookPageBrowser) {
        coordinator.close()
    }
}

/// One book screen's web view and its delegates. Built as SiteBrowser builds
/// a tab's: the app's look and haptics scripts, clear until the page paints,
/// the phone's text size, and the last copy for offline.
@MainActor
final class BookPageBrowser: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let webView: WKWebView
    let state = BookPageState()
    private let url: URL
    /// Until the first page commits, its redirects load here.
    private var committed = false
    private var offlineCopy: URL?
    private var pendingCopy: URL?

    init(url: URL) {
        self.url = url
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
        content.addUserScript(TextSize.script)
        content.add(self, contentWorld: .defaultClient, name: SiteHaptics.handler)
        content.add(self, contentWorld: .defaultClient, name: BookLinks.handler)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isInspectable = true
        SiteAppearance.track(webView)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        // The page pins its folded header under the bar, so a hard edge
        // backs the bar instead of letting the notes fade through above it.
        webView.scrollView.topEdgeEffect.style = .hard
        NotificationCenter.default.addObserver(
            self, selector: #selector(appearanceChanged), name: SiteAppearance.changed, object: nil
        )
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
              current.path != url.path, let link = BooksLink(current) else { return }
        switch link {
        case .shelf:
            BooksNavigation.shared.open(current)
        case .book(let book):
            if webView.canGoBack { webView.goBack() }
            BooksNavigation.shared.push(book)
        }
    }

    /// The hard edge samples the page under the bar and keeps the colors
    /// it last saw, so after the page re-themes it is set again to look anew.
    @objc private func appearanceChanged() {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(400))
            let edge = webView.scrollView.topEdgeEffect
            edge.style = .soft
            try? await Task.sleep(for: .milliseconds(50))
            edge.style = .hard
        }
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
        // What the site's FontProvider does: the page's CSS reads the
        // attribute, and the next page reads the stored choice.
        webView.evaluateJavaScript("""
        (() => { try {
          document.documentElement.dataset.bookFont = "\(font)";
          localStorage.setItem("font-preference", "\(font)");
        } catch (_) {} })(); null
        """)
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
        let navigation = BooksNavigation.shared
        if navigation.open(link) { return }
        guard let host = link.host?.lowercased(), SiteTab.isSiteHost(host) else {
            present(link)
            return
        }
        // Another section switches to its tab; a page with none (the
        // manual, the routine) opens on this stack.
        if !SiteBrowser.show(link) { navigation.push(link) }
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
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.scrollView.refreshControl?.endRefreshing()
        TextSize.update(webView)
        readControls()
        if offlineCopy == nil, let current = webView.url, current.scheme == "https" {
            OfflinePages.save(webView, for: current)
        }
    }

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
              let failed = (error as NSError).userInfo[NSURLErrorFailingURLErrorKey] as? URL,
              let data = OfflinePages.copy(of: failed) else { return }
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
                UIAction(title: "Open", image: UIImage(systemName: "arrow.up.forward.app")) { [weak self] _ in
                    self?.follow(link)
                },
                UIAction(title: "Share…", image: UIImage(systemName: "square.and.arrow.up")) { [weak self] _ in
                    self?.share(link)
                },
                UIAction(title: "Copy Link", image: UIImage(systemName: "link")) { _ in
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
