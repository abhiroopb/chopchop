import ChopChopKit
import SwiftUI

/// Chop Chop for iPhone and iPad: the web app in a full-screen web view, plus what a browser tab cannot do well in a
/// kitchen: keep the screen on for the whole cook, and tap when a timer ends.
@main
struct ChopChopApp: App {
    private let policy = ShellPolicy(host: Bundle.main.object(forInfoDictionaryKey: "ChopChopHost") as? String ?? "")
    @State private var opened: URL?

    var body: some Scene {
        WindowGroup {
            Group {
                if policy.isConfigured {
                    WebShell(policy: policy, start: startPage, opened: $opened)
                        .ignoresSafeArea(.container, edges: .bottom)
                } else {
                    NotConfigured()
                }
            }
            .background(Color(red: 1, green: 0.992, blue: 0.961).ignoresSafeArea())
            .onOpenURL { url in opened = url }
        }
    }

    /// The first page: a `-startPath` launch argument (README screenshots use it), else the app's home page.
    private var startPage: URL {
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-startPath"), i + 1 < args.count, let url = policy.page(forStartPath: args[i + 1]) {
            return url
        }
        return policy.base
    }
}

/// Shown by a build that still has the placeholder Worker host.
private struct NotConfigured: View {
    var body: some View {
        ContentUnavailableView {
            Label("Set your Worker", systemImage: "server.rack")
        } description: {
            Text("Deploy the Chop Chop Worker, then set CHOPCHOP_HOST to its host in the ChopChop target's Build Settings and build again.")
        }
    }
}
