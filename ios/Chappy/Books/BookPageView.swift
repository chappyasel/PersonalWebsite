import SafariServices
import SwiftUI
import WebKit

/// A book's live page (or another site page opened from one) on the Books
/// stack. Links leave the page natively: a book pushes its own screen, the
/// shelf pops to the list, another section switches tabs, and anything off
/// the site opens in a Safari sheet.
struct BookPageView: View {
    let page: BooksPage

    var body: some View {
        BookWebView(url: page.url)
            .ignoresSafeArea()
            .background(Color("LaunchBackground").ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
    }

    private var title: String {
        guard case .book = BooksLink(page.url) else { return "" }
        let id = page.url.path.split(separator: "/").first.map(String.init) ?? ""
        return BooksStore.shared.book(id: id)?.title ?? ""
    }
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
/// close button would be a second one.
private enum BookChrome {
    static let script = WKUserScript(
        source: """
        (() => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync('button.sheet-control[aria-label="Close"] { display: none !important; }');
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        })();
        """,
        injectionTime: .atDocumentStart,
        forMainFrameOnly: true,
        in: .page
    )
}

private struct BookWebView: UIViewRepresentable {
    let url: URL

    func makeCoordinator() -> BookPageBrowser { BookPageBrowser.make(url: url) }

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
    /// Blank on the spare until it is given a book.
    private var url = URL(string: "about:blank")!
    /// Until the first page commits, its redirects load here.
    private var committed = false
    private var offlineCopy: URL?
    private var pendingCopy: URL?

    /// A web view started ahead of the next book, so a pushed screen skips
    /// starting WebKit's page process (the blank seconds after a push).
    private static var spare: BookPageBrowser?

    /// Starts the spare, once the shelf shows.
    static func prepareSpare() {
        guard spare == nil else { return }
        let browser = BookPageBrowser()
        browser.webView.load(URLRequest(url: browser.url))
        spare = browser
    }

    /// The browser for a new book screen: the spare when there is one, and
    /// a new spare is started behind it.
    static func make(url: URL) -> BookPageBrowser {
        let browser = spare ?? BookPageBrowser()
        spare = nil
        browser.start(url)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { prepareSpare() }
        return browser
    }

    private func start(_ url: URL) {
        self.url = url
        committed = false
        webView.load(URLRequest(url: url))
    }

    private override init() {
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
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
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
        // The spare's blank page isn't the book.
        if webView.url?.scheme != "about" { committed = true }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.scrollView.refreshControl?.endRefreshing()
        TextSize.update(webView)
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
