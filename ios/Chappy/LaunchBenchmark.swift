import Darwin
import Foundation
import WebKit

/// Times one launch for `pnpm ios:launch-benchmark`
/// (`scripts/ios/launch-benchmark.mjs`), from the process starting to Home's
/// room going live. Only an `OWNER` build (the Owner's phone) launched with
/// `-ChappyLaunchBenchmark <run id>` does anything.
///
/// `-ChappyColdStart YES` first clears what a fresh install wouldn't have:
/// every kind of website data except cookies (the HTTP cache, local storage
/// with the room's learned quality, service workers) and the saved room
/// covers. Cookies stay, since the site theme and sign-ins live there.
///
/// When the room says `live` or `fallback`, the run appends one JSON line to
/// `Documents/launch-benchmark.jsonl`: the app's own marks in ms after the
/// process started, and the page's navigation and resource timing.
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
    private static let cold = (arguments["ChappyColdStart"] as? String) == "YES"

    private static var marks: [String: Double] = [:]
    private static var preparing: Task<Void, Never>?
    private static var written = false
    private static var cachesBefore: [String]?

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

    /// Clears the caches for a cold run, once, before the first page loads.
    static func prepare() async {
        guard enabled else { return }
        if preparing == nil { preparing = Task { await clear() } }
        await preparing?.value
    }

    private static func clear() async {
        mark("prepare")
        guard cold else { return }
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        cachesBefore = (try? FileManager.default.contentsOfDirectory(atPath: caches.path))?.sorted()
        var types = WKWebsiteDataStore.allWebsiteDataTypes()
        types.remove(WKWebsiteDataTypeCookies)
        await WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast)
        try? FileManager.default.removeItem(at: caches.appending(path: "room-cover", directoryHint: .isDirectory))
        mark("cleared")
    }

    /// Home's room settled. Reads the page's timing and writes the run's line.
    static func roomSettled(_ boot: String, failure: String?, in webView: WKWebView) {
        guard enabled, !written else { return }
        written = true
        mark(boot)
        webView.evaluateJavaScript(pageTiming) { result, _ in
            let page = result as? String
            Task { @MainActor in write(boot: boot, failure: failure, page: page) }
        }
    }

    private static func write(boot: String, failure: String?, page: String?) {
        var line: [String: Any] = [
            "run": run ?? "",
            "cold": cold,
            "boot": boot,
            "build": Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "",
            "processStart": processStart,
            "marks": marks,
        ]
        if let failure { line["failure"] = failure }
        if let cachesBefore { line["cachesBefore"] = cachesBefore }
        if let page, let data = page.data(using: .utf8),
           let json = try? JSONSerialization.jsonObject(with: data) {
            line["page"] = json
        }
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

    /// The page's timing as JSON, in ms after its own `timeOrigin` (also
    /// returned, in ms since 1970, so the script can line it up with the
    /// app's marks). A resource with no transfer but a body came from cache.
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
      let quiet = 0;
      for (const e of performance.getEntriesByType("resource")) {
        const k = kinds[kind(e)] ||= { count: 0, kb: 0, cached: 0, end: 0 };
        k.count += 1;
        k.kb += (e.transferSize || 0) / 1024;
        if (e.transferSize === 0 && e.decodedBodySize > 0) k.cached += 1;
        k.end = Math.max(k.end, e.responseEnd);
        quiet = Math.max(quiet, e.responseEnd);
      }
      for (const k of Object.values(kinds)) { k.kb = Math.round(k.kb); k.end = Math.round(k.end); }
      return JSON.stringify({
        timeOrigin: performance.timeOrigin,
        now: performance.now(),
        ttfb: nav.responseStart,
        html: nav.responseEnd,
        domContentLoaded: nav.domContentLoadedEventEnd,
        load: nav.loadEventEnd,
        networkQuiet: Math.round(quiet),
        resources: kinds,
      });
    })()
    """
}
