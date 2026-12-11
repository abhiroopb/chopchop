import Foundation
import XCTest
@testable import ChopChopKit

final class SharedRecipeTests: XCTestCase {
    func testAWebLinkWins() {
        let text = SharedRecipe.text(urls: [URL(string: "file:///tmp/x")!, URL(string: "https://example.com/pasta")!],
                                     texts: ["Look at this https://other.example/soup"])
        XCTAssertEqual("https://example.com/pasta", text)
    }

    func testTextWithALinkComesBeforePlainText() {
        XCTAssertEqual("Soup https://example.com/soup", SharedRecipe.text(urls: [], texts: ["  ", "Dinner idea", "Soup https://example.com/soup"]))
        XCTAssertEqual("Dinner idea", SharedRecipe.text(urls: [], texts: ["Dinner idea"]))
        XCTAssertNil(SharedRecipe.text(urls: [], texts: [" ", "\n"]))
    }

    func testFindsTheLinkTheWayTheWebAppDoes() {
        XCTAssertEqual("https://example.com/r?a=1&b=2", SharedRecipe.link(in: "Try this https://example.com/r?a=1&b=2 tonight"))
        XCTAssertEqual("HTTP://EXAMPLE.COM/x", SharedRecipe.link(in: "HTTP://EXAMPLE.COM/x"))
        XCTAssertNil(SharedRecipe.link(in: "no link here"))
    }

    func testAppUrlRoundTripsToTheSharePage() throws {
        let url = try XCTUnwrap(SharedRecipe.appURL(text: " Try https://example.com/r?a=1&b=2#top "))
        XCTAssertEqual("chopchop", url.scheme)
        let page = try XCTUnwrap(ShellPolicy(host: "chopchop.example.workers.dev").page(forOpened: url))
        XCTAssertEqual("/share", page.path)
        let text = URLComponents(url: page, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "text" }?.value
        XCTAssertEqual("Try https://example.com/r?a=1&b=2#top", text)
        XCTAssertNil(page.fragment)
    }

    func testAppUrlIsCutAndEmptyIsNil() throws {
        let long = String(repeating: "a", count: 5000)
        let url = try XCTUnwrap(SharedRecipe.appURL(text: long))
        let text = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value
        XCTAssertEqual(2000, text?.count)
        XCTAssertNil(SharedRecipe.appURL(text: "   "))
    }
}
