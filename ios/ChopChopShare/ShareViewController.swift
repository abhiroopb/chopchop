import ChopChopKit
import UIKit
import UniformTypeIdentifiers

/// "Share" a recipe link from Safari or any app to Chop Chop. Like Android's share target, it only fills Chop Chop's
/// import box; the person checks the link and taps Import in the app.
///
/// iOS gives share extensions no supported way to open their app, so this tries the app's own `chopchop://` link
/// through the extension context, then through the responder chain. If neither opens Chop Chop, it copies the link
/// and says to paste it into Chop Chop.
final class ShareViewController: UIViewController {
    private let label = UILabel()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 1, green: 0.992, blue: 0.961, alpha: 1)
        label.text = "Opening Chop Chop…"
        label.font = .preferredFont(forTextStyle: .headline)
        label.textAlignment = .center
        label.numberOfLines = 0
        label.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(label)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            label.leadingAnchor.constraint(greaterThanOrEqualTo: view.layoutMarginsGuide.leadingAnchor),
            label.trailingAnchor.constraint(lessThanOrEqualTo: view.layoutMarginsGuide.trailingAnchor),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        Task { await handOff() }
    }

    private func handOff() async {
        let (urls, texts) = await sharedItems()
        guard let text = SharedRecipe.text(urls: urls, texts: texts), let url = SharedRecipe.appURL(text: text) else {
            finish(after: "Nothing to share with Chop Chop. Share a recipe link.")
            return
        }
        if await open(url) {
            extensionContext?.completeRequest(returningItems: nil)
            return
        }
        UIPasteboard.general.string = SharedRecipe.link(in: text) ?? text
        finish(after: "Link copied. Open Chop Chop and paste it into the recipe link box.")
    }

    private func finish(after message: String) {
        label.text = message
        Task {
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            extensionContext?.completeRequest(returningItems: nil)
        }
    }

    /// The URLs and texts in the share, in the order given.
    private func sharedItems() async -> ([URL], [String]) {
        var urls: [URL] = []
        var texts: [String] = []
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        for provider in providers {
            if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
               let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                urls.append(url)
            } else if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
                      let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                texts.append(text)
            }
        }
        return (urls, texts)
    }

    private func open(_ url: URL) async -> Bool {
        if let context = extensionContext, await context.open(url) { return true }
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                return await app.open(url, options: [:])
            }
            responder = r.next
        }
        return false
    }
}
