import Foundation
import XCTest
@testable import ChopChopKit

final class ShellPolicyTests: XCTestCase {
    private let policy = ShellPolicy(host: "chopchop.example.workers.dev")

    func testOnlyOurHttpsPagesAreOurs() {
        XCTAssertTrue(policy.isOurs(URL(string: "https://chopchop.example.workers.dev/#/cook/demo-pasta/1")))
        XCTAssertTrue(policy.isOurs(URL(string: "https://CHOPCHOP.example.workers.dev/")))
        XCTAssertFalse(policy.isOurs(URL(string: "http://chopchop.example.workers.dev/")))
        XCTAssertFalse(policy.isOurs(URL(string: "https://chopchop.example.workers.dev.evil.test/")))
        XCTAssertFalse(policy.isOurs(URL(string: "https://evil.test/?u=chopchop.example.workers.dev")))
        XCTAssertFalse(policy.isOurs(URL(string: "https://chopchop.example.workers.dev:8443/")))
        XCTAssertFalse(policy.isOurs(nil))
    }

    func testOutsideLinks() {
        XCTAssertTrue(policy.opensOutside(URL(string: "https://www.example.com/recipe")!))
        XCTAssertTrue(policy.opensOutside(URL(string: "mailto:someone@example.com")!))
        XCTAssertFalse(policy.opensOutside(URL(string: "javascript:alert(1)")!))
        XCTAssertFalse(policy.opensOutside(URL(string: "file:///etc/hosts")!))
    }

    func testPairingLinkThroughTheScheme() {
        let url = policy.page(forOpened: URL(string: "chopchop://#pair=abcdefghijklmnop&name=Kitchen%20iPad")!)
        XCTAssertEqual("https://chopchop.example.workers.dev/#pair=abcdefghijklmnop&name=Kitchen%20iPad", url?.absoluteString)
        let https = URL(string: "https://chopchop.example.workers.dev/#pair=abcdefghijklmnop")!
        XCTAssertEqual(https, policy.page(forOpened: https))
        XCTAssertNil(policy.page(forOpened: URL(string: "https://evil.test/#pair=abcdefghijklmnop")!))
    }

    func testSchemeHostBecomesAPath() {
        let url = policy.page(forOpened: URL(string: "chopchop://share?text=hello")!)
        XCTAssertEqual("https://chopchop.example.workers.dev/share?text=hello", url?.absoluteString)
        XCTAssertNil(policy.page(forOpened: URL(string: "chopchop://../x")!))
    }

    func testSharePage() {
        let url = policy.sharePage(text: "  Try this https://example.com/r?a=1&b=2 ")
        XCTAssertEqual("/share", url?.path)
        XCTAssertEqual("Try this https://example.com/r?a=1&b=2",
                       URLComponents(url: url!, resolvingAgainstBaseURL: false)?.queryItems?.first?.value)
        XCTAssertNil(policy.sharePage(text: "   "))
    }

    func testStartPathStaysOnOurHost() {
        XCTAssertEqual("https://chopchop.example.workers.dev/#/cook/demo-pasta/2",
                       policy.page(forStartPath: "#/cook/demo-pasta/2")?.absoluteString)
        XCTAssertNil(policy.page(forStartPath: "https://evil.test/"))
        XCTAssertNil(policy.page(forStartPath: "//evil.test/x"))
    }

    func testConfigured() {
        XCTAssertTrue(policy.isConfigured)
        XCTAssertFalse(ShellPolicy(host: "").isConfigured)
        XCTAssertFalse(ShellPolicy(host: "$(CHOPCHOP_HOST)").isConfigured)
        XCTAssertFalse(ShellPolicy(host: "chopchop.YOUR-SUBDOMAIN.workers.dev").isConfigured)
    }

    func testHaptics() {
        XCTAssertEqual([200, 100, 200], Haptics.spans("[200, 100, 200]"))
        XCTAssertEqual([2000, 0], Haptics.spans("[99999, -5]"))
        XCTAssertEqual([], Haptics.spans("not json"))
        XCTAssertEqual(20, Haptics.spans("[" + Array(repeating: "10", count: 50).joined(separator: ",") + "]").count)
        XCTAssertEqual([0, 100, 300], Haptics.taps([200, 100, 50]))
        XCTAssertEqual([], Haptics.taps([0, 100]))
    }
}
