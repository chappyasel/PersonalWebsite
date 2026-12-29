import SafariServices
import SwiftUI
import WebKit

/// Settings, from Search's list: what the site keeps in its own corners and
/// header rows (`data-app-chrome`), which the app hides. Theme and font, as
/// the site's theme toggle and Command palette set them, and the room's
/// scene sound, which clicks Home's hidden button.
struct SettingsView: View {
    @State private var theme = SiteAppearance.theme
    @State private var font = "georgia"
    /// The room's `data-sound-state`: locked, muted or playing; nil until
    /// the room shows its button (once it's live).
    @State private var soundState: String?
    @State private var tiltToLook = DeviceTilt.shared.isEnabled
    @State private var shareAnalytics = AnalyticsSetting.isEnabled
    @State private var reduceMotion = UIAccessibility.isReduceMotionEnabled
    @Bindable private var offline = OfflineBooks.shared

    private var home: WKWebView { SiteBrowser.of(.home).webView }

    var body: some View {
        List {
            Section {
                Picker(selection: Binding(get: { theme }, set: setTheme)) {
                    ForEach(SiteAppearance.choices, id: \.value) { choice in
                        Label(choice.label, image: choice.icon).tag(choice.value)
                    }
                } label: {
                    SettingLabel(title: "Theme", icon: Icon.bold("CircleHalf"))
                } currentValueLabel: {
                    // The closed menu draws a Label's icon flush against its
                    // title, ignores a stack's spacing and drops an image
                    // inside text, so the gap is a space leading the title.
                    if let choice = SiteAppearance.choices.first(where: { $0.value == theme }) {
                        Label(" " + choice.label, image: choice.icon)
                    }
                }
                Picker(selection: Binding(get: { font }, set: setFont)) {
                    ForEach(BookPageState.fonts, id: \.value) { Text($0.label).tag($0.value) }
                } label: {
                    SettingLabel(title: "Font", icon: Icon.bold("TextAa"))
                }
            }
            Section {
                Toggle(isOn: Binding(get: { tiltToLook }, set: setTiltToLook)) {
                    SettingLabel(title: "Tilt to Look", icon: Icon.bold("DeviceRotate"))
                }
            } footer: {
                Text(reduceMotion
                    ? "Off while Reduce Motion is on."
                    : "Tilt the phone to look around the room on Home, and the sky at the top of Systems, Musings and the manual.")
            }
            .disabled(reduceMotion)
            if let soundState {
                Section {
                    Toggle(isOn: Binding(get: { soundState == "playing" }, set: { _ in toggleSound() })) {
                        SettingLabel(title: "Scene Sound",
                                     icon: Icon.bold(soundState == "playing" ? "SpeakerHigh" : "SpeakerSlash"))
                    }
                } footer: {
                    Text("The room's sound on Home.")
                }
            }
            Section {
                Toggle(isOn: $offline.isEnabled) {
                    SettingLabel(title: "Offline Reading", icon: Icon.bold("CloudCheck"))
                }
            } footer: {
                Text(offline.isEnabled
                    ? "Every book's notes stay on this phone, so a book opens without a connection. \(offline.savedCount) books saved."
                    : "Book notes aren't saved on this phone.")
            }
            Section {
                Toggle(isOn: Binding(get: { shareAnalytics }, set: setShareAnalytics)) {
                    SettingLabel(title: "Share Analytics", icon: Icon.bold("ChartBar"))
                }
            } footer: {
                Text("Counts which pages are visited, with no name or account. Off, the app and its pages send nothing.")
            }
            // App Review asks for the privacy policy inside the app (5.1.1).
            Section {
                Button(action: openPrivacyPolicy) {
                    SettingLabel(title: "Privacy Policy", icon: Icon.bold("ShieldCheck"))
                }
                // A button tints its label with the accent; the icon keeps
                // the muted ink the other rows draw.
                .tint(.primary)
                Button(action: openWebsite) {
                    SettingLabel(title: "Open chappyasel.com", icon: Icon.bold("GlobeHemisphereWest"))
                }
                .tint(.primary)
            }
        }
        .opensTabBarAtTop()
        .navigationTitle("Settings")
        .task { await read() }
        .onReceive(NotificationCenter.default.publisher(for: SiteAppearance.changed)) { _ in
            theme = SiteAppearance.theme
        }
        .onReceive(NotificationCenter.default.publisher(
            for: UIAccessibility.reduceMotionStatusDidChangeNotification
        )) { _ in
            reduceMotion = UIAccessibility.isReduceMotionEnabled
        }
    }

    private func read() async {
        let result = try? await home.evaluateJavaScript("""
        (() => {
          let font = null;
          try { font = localStorage.getItem("font-preference"); } catch (_) {}
          const sound = document.querySelector("[data-sound-toggle]");
          return JSON.stringify({
            font: font || document.documentElement.dataset.bookFont || "georgia",
            sound: sound ? sound.dataset.soundState : null,
          });
        })()
        """)
        guard let json = result as? String,
              let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any]
        else { return }
        font = object["font"] as? String ?? "georgia"
        soundState = object["sound"] as? String
        theme = SiteAppearance.theme
    }

    private func setShareAnalytics(_ value: Bool) {
        shareAnalytics = value
        AnalyticsSetting.set(value)
    }

    private func setTiltToLook(_ value: Bool) {
        tiltToLook = value
        DeviceTilt.shared.isEnabled = value
    }

    private func setFont(_ value: String) {
        font = value
        SiteFont.choose(value)
    }

    private func setTheme(_ value: String) {
        theme = value
        SiteAppearance.choose(value, on: home)
    }

    private func openPrivacyPolicy() {
        guard let scene = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive })
                as? UIWindowScene,
              var top = scene.keyWindow?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        top.present(SFSafariViewController(url: Self.privacyPolicy), animated: true)
    }

    static let privacyPolicy = URL(string: "https://www.chappyasel.com/privacy")!

    /// The site in Safari. Every www page is a universal link back to this
    /// app, and so is the bare domain through its redirect to www (seen on
    /// the simulator, 2026-12-10). `?web=1` is the one query the universal
    /// links file excludes, so Safari keeps this link.
    private func openWebsite() {
        UIApplication.shared.open(Self.website)
    }

    static let website = URL(string: "https://www.chappyasel.com/?web=1")!

    /// A click on the room's own button: the gesture its audio needs.
    private func toggleSound() {
        home.evaluateJavaScript("document.querySelector('[data-sound-toggle]')?.click(); null")
        Task {
            try? await Task.sleep(for: .milliseconds(300))
            await read()
        }
    }
}

/// A row's name with its icon in the site's muted ink, as Search's rows
/// draw theirs, not the app's accent.
private struct SettingLabel: View {
    let title: String
    let icon: String

    var body: some View {
        Label {
            Text(title).foregroundStyle(BooksInk.foreground)
        } icon: {
            Image(icon).foregroundStyle(.secondary)
        }
    }
}

/// The site's reading font (`FontProvider`): the page's CSS reads the
/// attribute, and the next page reads the stored choice. The choice lives
/// in each origin's own storage, and book pages are on books.chappyasel.com,
/// so the app keeps it too and hands it to every page as it starts.
@MainActor
enum SiteFont {
    private static let key = "siteFont"

    /// The app's choice, once one was made in the app.
    static var current: String? { UserDefaults.standard.string(forKey: key) }

    /// A choice made in the app: every open page now, every new one later.
    static func choose(_ font: String) {
        UserDefaults.standard.set(font, forKey: key)
        for page in SiteAppearance.openPages { apply(font, on: page) }
    }

    /// Writes the choice into a page that has started, on its own origin.
    static func apply(_ font: String, on webView: WKWebView) {
        webView.evaluateJavaScript("(\(source(font)))(); null")
    }

    /// Writes the app's choice into each page before the site reads it.
    static var script: WKUserScript? {
        guard let font = current else { return nil }
        return WKUserScript(
            source: "(\(source(font)))();",
            injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page
        )
    }

    private static func source(_ font: String) -> String {
        """
        () => { try {
          document.documentElement.dataset.bookFont = "\(font)";
          localStorage.setItem("font-preference", "\(font)");
        } catch (_) {} }
        """
    }
}
