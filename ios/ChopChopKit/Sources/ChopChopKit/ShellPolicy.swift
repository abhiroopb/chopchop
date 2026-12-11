import Foundation

/// Which pages the shell loads, and where a link it was opened with goes. Only https pages on the app's own host load
/// inside the shell, and only they get the native bridge. Everything else opens in the browser, or nowhere.
public struct ShellPolicy: Sendable, Equatable {
    /// The Worker host this build talks to, such as `chopchop.example.workers.dev`.
    public let host: String

    public init(host: String) {
        self.host = host.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    /// False until a builder sets their own Worker host (see the README).
    public var isConfigured: Bool {
        !host.isEmpty && !host.contains("$(") && !host.contains("your-subdomain") && URL(string: "https://\(host)/")?.host != nil
    }

    public var base: URL { URL(string: "https://\(host)/")! }

    public func isOurs(_ url: URL?) -> Bool {
        guard let url, url.scheme?.lowercased() == "https", let h = url.host?.lowercased() else { return false }
        return h == host && (url.port == nil || url.port == 443)
    }

    /// Links that may open outside the shell. Anything else (a custom scheme, `javascript:`, a file) is dropped.
    public func opensOutside(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        return scheme == "https" || scheme == "http" || scheme == "mailto"
    }

    /// The page to load for a link the app was opened with, or nil to stay where it is.
    ///
    /// - `https://<host>/...` loads as is.
    /// - `chopchop://#pair=CODE` (or any `chopchop:` link) loads the same path, query and fragment on the host, so a
    ///   pairing link works by swapping its `https://<host>/` for `chopchop://`.
    public func page(forOpened url: URL) -> URL? {
        if isOurs(url) { return url }
        guard url.scheme?.lowercased() == Self.scheme, var c = URLComponents(string: base.absoluteString) else { return nil }
        let given = URLComponents(url: url, resolvingAgainstBaseURL: false)
        var path = given?.path ?? ""
        // chopchop://share?text=... reads "share" as a host; treat it as the first path part.
        if let h = given?.host, !h.isEmpty { path = "/" + h + (path.hasPrefix("/") ? path : (path.isEmpty ? "" : "/" + path)) }
        if path.isEmpty { path = "/" }
        guard !path.contains("..") else { return nil }
        c.path = path
        c.percentEncodedQuery = given?.percentEncodedQuery
        c.percentEncodedFragment = given?.percentEncodedFragment
        return c.url
    }

    /// The web app's share page, which only fills the import box with the shared text.
    public func sharePage(text: String) -> URL? {
        let trimmed = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !trimmed.isEmpty, var c = URLComponents(string: base.absoluteString) else { return nil }
        c.path = "/share"
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&=+?#")
        c.percentEncodedQuery = "text=" + (trimmed.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")
        return c.url
    }

    /// A start path from a launch argument, such as `#/cook/demo-pasta/2`, kept on the app's own host.
    public func page(forStartPath path: String) -> URL? {
        let p = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !p.isEmpty, !p.hasPrefix("//"), !p.contains("://"), !p.contains("..") else { return nil }
        let rel = p.hasPrefix("/") ? String(p.dropFirst()) : p
        guard let url = URL(string: rel, relativeTo: base)?.absoluteURL, isOurs(url) else { return nil }
        return url
    }

    public static let scheme = "chopchop"
}

/// The web app asks for vibration with a JSON array of milliseconds, on and off in turn, as `navigator.vibrate` takes.
/// iOS has no free-form vibration, so each "on" span becomes haptic taps: one at its start, then one every 100 ms.
public enum Haptics {

    /// Parses at most 20 spans, each clamped to 0...2000 ms. A bad pattern gives no spans.
    public static func spans(_ json: String) -> [Int] {
        guard let data = json.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: data) as? [Any]
        else { return [] }
        return raw.prefix(20).compactMap { v -> Int? in
            switch v {
            case let i as Int: return max(0, min(2000, i))
            case let d as Double: return d.isFinite ? max(0, min(2000, Int(d))) : nil
            default: return nil
            }
        }
    }

    /// When to tap, in ms from now, for a pattern of spans.
    public static func taps(_ spans: [Int]) -> [Int] {
        var at = 0
        var out: [Int] = []
        for (i, span) in spans.enumerated() {
            if i % 2 == 0 && span > 0 {
                var t = 0
                repeat {
                    out.append(at + t)
                    t += 100
                } while t < span
            }
            at += span
        }
        return out
    }
}
