import ChopChopKit
import SwiftUI
import UIKit
import WebKit

/// The web view. Only pages on the app's own host load inside it, and only they get the native bridge. Every other
/// link (the recipe creator's page) opens in the browser.
struct WebShell: UIViewRepresentable {
    let policy: ShellPolicy
    let start: URL
    @Binding var opened: URL?

    func makeCoordinator() -> Coordinator { Coordinator(policy: policy) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.mediaTypesRequiringUserActionForPlayback = [] // the timer chime plays without a fresh tap
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "ChopChopiOS/\(Coordinator.version)"
        // The web app looks for window.ChopChopAndroid, the name its Android wrapper uses, so the iOS bridge takes the
        // same name and shape. The script runs only in the main frame, and the app checks the page again on each call.
        let bridge = """
        (function () {
          if (location.protocol !== "https:" || location.hostname.toLowerCase() !== \(jsString(policy.host))) return;
          var post = function (m) { window.webkit.messageHandlers.chopchop.postMessage(m); };
          window.ChopChopAndroid = {
            keepScreenOn: function (on) { post({ keepScreenOn: !!on }); },
            vibrate: function (pattern) { post({ vibrate: String(pattern) }); },
            version: function () { return \(jsString(Coordinator.version)); }
          };
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        config.userContentController.add(context.coordinator, name: "chopchop")

        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 1, green: 0.992, blue: 0.961, alpha: 1)
        web.underPageBackgroundColor = web.backgroundColor
        web.allowsBackForwardNavigationGestures = true
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        context.coordinator.web = web
        web.load(URLRequest(url: start))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        guard let url = opened else { return }
        DispatchQueue.main.async { opened = nil }
        if let page = policy.page(forOpened: url) { web.load(URLRequest(url: page)) }
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "chopchop")
        UIApplication.shared.isIdleTimerDisabled = false
    }

    private func jsString(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let array = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(array.dropFirst().dropLast())
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let policy: ShellPolicy
        weak var web: WKWebView?
        private let impact = UIImpactFeedbackGenerator(style: .heavy)

        init(policy: ShellPolicy) { self.policy = policy }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            if policy.isOurs(url) || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
                // Subframes and media stay within the page; a top-level page must be ours.
                if action.targetFrame?.isMainFrame == false || policy.isOurs(url) { return .allow }
                return .cancel
            }
            if action.targetFrame?.isMainFrame != false || action.navigationType == .linkActivated {
                if policy.opensOutside(url) { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
                return .cancel
            }
            return .allow
        }

        /// Links with target=_blank open in the browser, never in a second web view.
        func webView(
            _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
            for action: WKNavigationAction, windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = action.request.url {
                if policy.isOurs(url) { webView.load(URLRequest(url: url)) } else if policy.opensOutside(url) { UIApplication.shared.open(url, options: [:], completionHandler: nil) }
            }
            return nil
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "https",
                  message.frameInfo.securityOrigin.host.lowercased() == policy.host,
                  let body = message.body as? [String: Any]
            else { return }
            if let on = body["keepScreenOn"] as? Bool {
                UIApplication.shared.isIdleTimerDisabled = on
            }
            if let pattern = body["vibrate"] as? String {
                impact.prepare()
                for ms in Haptics.taps(Haptics.spans(pattern)) {
                    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms)) { [impact] in impact.impactOccurred() }
                }
            }
        }

        /// The web app's alerts and confirms (delete a recipe, unpair) as native dialogs.
        func webView(
            _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
        ) async {
            _ = await present(message, cancel: nil)
        }

        func webView(
            _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
        ) async -> Bool {
            await present(message, cancel: "Cancel")
        }

        private func present(_ message: String, cancel: String?) async -> Bool {
            guard let root = web?.window?.rootViewController else { return false }
            let top = root.presentedViewController ?? root
            return await withCheckedContinuation { (done: CheckedContinuation<Bool, Never>) in
                let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
                if let cancel { alert.addAction(UIAlertAction(title: cancel, style: .cancel) { _ in done.resume(returning: false) }) }
                alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in done.resume(returning: true) })
                top.present(alert, animated: true)
            }
        }

        /// The web content process can be ended by iOS while in the background; reload instead of showing a blank page.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }
    }
}
