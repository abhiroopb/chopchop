import Foundation

/// What the Share Extension takes from a share: the recipe link, as Android takes it from EXTRA_TEXT. It hands the text
/// to the app through `chopchop://share?text=…`, which loads the web app's /share page. That page only fills the
/// import box; nothing is imported until the person taps Import.
public enum SharedRecipe {
    /// The most useful text in a share: the first web link given as a URL, else the first text that holds a link, else
    /// the first non-empty text. Nil when there is nothing to pass on.
    public static func text(urls: [URL], texts: [String]) -> String? {
        if let link = urls.first(where: { ["http", "https"].contains($0.scheme?.lowercased() ?? "") }) {
            return link.absoluteString
        }
        let cleaned = texts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        return cleaned.first(where: { link(in: $0) != nil }) ?? cleaned.first
    }

    /// The first http or https link in a text, the same rule the web app's share page uses.
    public static func link(in text: String) -> String? {
        guard let start = text.range(of: #"https?://[^\s]+"#, options: [.regularExpression, .caseInsensitive]) else { return nil }
        return String(text[start])
    }

    /// `chopchop://share?text=…`, which the app turns into its /share page. The text is cut to 2000 characters, as on
    /// Android.
    public static func appURL(text: String) -> URL? {
        let trimmed = String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(2000))
        guard !trimmed.isEmpty else { return nil }
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&=+?#")
        guard let encoded = trimmed.addingPercentEncoding(withAllowedCharacters: allowed) else { return nil }
        return URL(string: "\(ShellPolicy.scheme)://share?text=\(encoded)")
    }
}
