import SwiftUI
import WebKit

/// The app's one control at the top of a site page: what the site keeps in
/// its own corners and header rows (`data-app-chrome`), which the app hides.
/// Theme and font, as the site's theme toggle and Command palette set them,
/// and on Home the room's scene sound.
struct SiteMenu: View {
    let webView: WKWebView
    /// Home's room plays sound; its button stays in the page, hidden.
    var sound = false
    /// Floating over a page with no bar, it wears its own glass.
    var floating = true

    @State private var theme = SiteAppearance.theme
    @State private var font = "georgia"
    /// The room's `data-sound-state`: locked, muted or playing.
    @State private var soundState: String?

    var body: some View {
        Menu {
            if sound, let soundState {
                Section {
                    Button { toggleSound() } label: {
                        Label(
                            soundState == "playing" ? "Mute Scene Sound" : "Turn Scene Sound On",
                            image: Icon.bold(soundState == "playing" ? "SpeakerSlash" : "SpeakerHigh")
                        )
                    }
                }
            }
            Section {
                Picker(selection: Binding(get: { font }, set: setFont)) {
                    ForEach(BookPageState.fonts, id: \.value) { Text($0.label).tag($0.value) }
                } label: {
                    Label("Font", image: Icon.bold("TextAa"))
                }
                .pickerStyle(.menu)
                Picker(selection: Binding(get: { theme }, set: setTheme)) {
                    ForEach(SiteAppearance.choices, id: \.value) { choice in
                        Label(choice.label, image: choice.icon).tag(choice.value)
                    }
                } label: {
                    Label("Theme", image: Icon.bold("CircleHalf"))
                }
                .pickerStyle(.menu)
            }
        } label: {
            if floating {
                Image(Icon.bold("DotsThree"))
                    .frame(width: 44, height: 44)
                    .glassEffect(.regular.interactive(), in: .circle)
                    .accessibilityLabel("Settings")
            } else {
                Label("Settings", image: Icon.bold("DotsThree"))
            }
        }
        .tint(.primary)
        .task { await read() }
        // The page can change these itself (a reload, another page's theme).
        .task(id: sound) {
            while sound, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2))
                await read()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: SiteAppearance.changed)) { _ in
            theme = SiteAppearance.theme
        }
    }

    private func read() async {
        let result = try? await webView.evaluateJavaScript("""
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

    private func setFont(_ value: String) {
        font = value
        SiteFont.set(value, on: webView)
    }

    private func setTheme(_ value: String) {
        theme = value
        SiteAppearance.choose(value, on: webView)
    }

    /// Clicks the room's own hidden button: a tap is the gesture the page's
    /// audio needs to start.
    private func toggleSound() {
        webView.evaluateJavaScript("document.querySelector('[data-sound-toggle]')?.click(); null")
        Task {
            try? await Task.sleep(for: .milliseconds(300))
            await read()
        }
    }
}

/// The site's reading font (`FontProvider`): the page's CSS reads the
/// attribute, and the next page reads the stored choice.
enum SiteFont {
    static func set(_ font: String, on webView: WKWebView) {
        webView.evaluateJavaScript("""
        (() => { try {
          document.documentElement.dataset.bookFont = "\(font)";
          localStorage.setItem("font-preference", "\(font)");
        } catch (_) {} })(); null
        """)
    }
}
