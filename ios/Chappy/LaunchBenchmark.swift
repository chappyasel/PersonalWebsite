import Darwin
import Foundation
import WebKit

/// Times one launch for `pnpm ios:launch-benchmark`
/// (`scripts/ios/launch-benchmark.mjs`), from the process starting to Home's
/// room going live. Only an `OWNER` build (the Owner's phone) launched with
/// `-ChappyLaunchBenchmark <run id>` does anything.
///
/// Home's web view then uses a WebKit data store of its own, named by
/// `-ChappyBenchmarkStore <uuid>`, so the app's real cache, local storage and
/// cookies are never touched. A cold run (`-ChappyColdStart YES`) gets a new
/// store, as empty as a fresh install's, and removes the earlier benchmark
/// stores; the warm run after it reuses the same store. A benchmark run also
/// shows the shipped first-launch cover on a cold run, and saves no cover.
///
/// When the room says `live` or `fallback`, the run reads the page's timing,
/// waits `lateWindow` and reads it again, since requests still in flight at
/// `live` have no entry yet. It then appends one JSON line to
/// `Documents/launch-benchmark.jsonl`: the app's own marks in ms after the
/// process started, and both reads of the page's timing.
@MainActor
enum LaunchBenchmark {
    private static let arguments = UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)
    static let run: String? = {
        #if OWNER
        arguments["ChappyLaunchBenchmark"] as? String
        #else
        nil
        #endif
    }()
    static var enabled: Bool { run != nil }
    static var cold: Bool { enabled && (arguments["ChappyColdStart"] as? String) == "YES" }
    private static let storeID = (arguments["ChappyBenchmarkStore"] as? String).flatMap(UUID.init(uuidString:))
    private static let lateWindow: Duration = .seconds(5)

    private static var marks: [String: Double] = [:]
    private static var written = false

    /// Home's data store for this run, or nil to use the app's own.
    static var dataStore: WKWebsiteDataStore? {
        guard enabled, let storeID else { return nil }
        if cold { removeEarlierStores(keeping: storeID) }
        return WKWebsiteDataStore(forIdentifier: storeID)
    }

    /// The stores benchmark runs made, so a cold run removes only those.
    private static let storesKey = "launchBenchmarkStores"

    private static func removeEarlierStores(keeping current: UUID) {
        let earlier = (UserDefaults.standard.stringArray(forKey: storesKey) ?? [])
            .compactMap(UUID.init(uuidString:))
            .filter { $0 != current }
        UserDefaults.standard.set([current.uuidString], forKey: storesKey)
        Task {
            for id in earlier { try? await WKWebsiteDataStore.remove(forIdentifier: id) }
        }
    }

    /// The page's resource timing keeps 250 entries by default, and the room
    /// boot makes about that many requests.
    static var script: WKUserScript? {
        guard enabled else { return nil }
        return WKUserScript(
            source: "try{performance.setResourceTimingBufferSize(4000)}catch(e){}",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true,
            in: .page
        )
    }

    /// Records the first time `name` happens in this launch.
    static func mark(_ name: String) {
        guard enabled, marks[name] == nil else { return }
        marks[name] = epochMs() - processStart
    }

    /// Home's room settled. Reads the page's timing now and `lateWindow`
    /// later, then writes the run's line.
    static func roomSettled(_ boot: String, failure: String?, in webView: WKWebView) {
        guard enabled, !written else { return }
        written = true
        mark(boot)
        webView.evaluateJavaScript(pageTiming) { [weak webView] atSettle, _ in
            let first = atSettle as? String
            Task { @MainActor [weak webView] in
                try? await Task.sleep(for: lateWindow)
                guard let webView else { return write(boot: boot, failure: failure, page: first, later: nil) }
                webView.evaluateJavaScript(pageTiming) { later, _ in
                    let second = later as? String
                    Task { @MainActor in write(boot: boot, failure: failure, page: first, later: second) }
                }
            }
        }
    }

    private static func write(boot: String, failure: String?, page: String?, later: String?) {
        var line: [String: Any] = [
            "run": run ?? "",
            "cold": cold,
            "boot": boot,
            "build": Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "",
            "processStart": processStart,
            "marks": marks,
        ]
        if let failure { line["failure"] = failure }
        let parse = { (text: String?) -> Any? in
            text.flatMap { $0.data(using: .utf8) }.flatMap { try? JSONSerialization.jsonObject(with: $0) }
        }
        if let page = parse(page) { line["page"] = page }
        if let later = parse(later) { line["later"] = later }
        guard var data = try? JSONSerialization.data(withJSONObject: line, options: [.sortedKeys]) else { return }
        data.append(0x0A)
        let file = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appending(path: "launch-benchmark.jsonl")
        if let handle = try? FileHandle(forWritingTo: file) {
            defer { try? handle.close() }
            _ = try? handle.seekToEnd()
            try? handle.write(contentsOf: data)
        } else {
            try? data.write(to: file, options: .atomic)
        }
    }

    private static func epochMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    /// When the kernel started this process, in ms since 1970.
    private static let processStart: Double = {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&mib, u_int(mib.count), &info, &size, nil, 0) == 0 else { return epochMs() }
        let start = info.kp_proc.p_un.__p_starttime
        return Double(start.tv_sec) * 1000 + Double(start.tv_usec) / 1000
    }()

    /// The page's completed requests as JSON, in ms after its own
    /// `timeOrigin` (also returned, in ms since 1970, so the script can line
    /// it up with the app's marks). A request with no transfer but a body
    /// came from cache.
    private static let pageTiming = """
    (() => {
      const nav = performance.getEntriesByType("navigation")[0] || {};
      const kind = (e) => {
        const path = e.name.split("?")[0];
        if (/\\.(glb|gltf|ktx2|bin|hdr)$/.test(path)) return "model";
        if (/\\.(png|jpe?g|webp|avif|svg|ktx)$/.test(path) || e.initiatorType === "img") return "image";
        if (/\\.js$/.test(path) || e.initiatorType === "script") return "script";
        if (/\\.(woff2?|ttf|otf)$/.test(path)) return "font";
        return "other";
      };
      const kinds = {};
      let lastEnd = 0;
      for (const e of performance.getEntriesByType("resource")) {
        const k = kinds[kind(e)] ||= { count: 0, kb: 0, cached: 0, end: 0 };
        k.count += 1;
        k.kb += (e.transferSize || 0) / 1024;
        if (e.transferSize === 0 && e.decodedBodySize > 0) k.cached += 1;
        k.end = Math.max(k.end, e.responseEnd);
        lastEnd = Math.max(lastEnd, e.responseEnd);
      }
      for (const k of Object.values(kinds)) { k.kb = Math.round(k.kb); k.end = Math.round(k.end); }
      return JSON.stringify({
        timeOrigin: performance.timeOrigin,
        now: performance.now(),
        ttfb: nav.responseStart,
        html: nav.responseEnd,
        domContentLoaded: nav.domContentLoadedEventEnd,
        load: nav.loadEventEnd,
        lastResponseEnd: Math.round(lastEnd),
        resources: kinds,
      });
    })()
    """
}
