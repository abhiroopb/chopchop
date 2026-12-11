import XCTest

/// Loads the web app from the configured Worker on a fresh simulator, so the device is not paired and only the two
/// invented demo recipes show. These tests need the network.
final class ChopChopUITests: XCTestCase {

    /// The first launch on a freshly booted simulator loads the web app cold, which took over a minute on an iPad
    /// runner, so the first page gets longer than later checks.
    static let firstLoad: TimeInterval = 150

    override func setUp() {
        continueAfterFailure = false
    }

    static func text(_ app: XCUIApplication, containing s: String) -> XCUIElement {
        app.webViews.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", s)).firstMatch
    }

    func testHomeShowsTheDemos() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(Self.text(app, containing: "Weeknight tomato pasta").waitForExistence(timeout: Self.firstLoad))
    }

    func testCookModeOpensOnADemo() {
        let app = XCUIApplication()
        app.launchArguments = ["-startPath", "#/cook/demo-pasta/0"]
        app.launch()
        XCTAssertTrue(Self.text(app, containing: "Bring a big pot").waitForExistence(timeout: 60))
    }

    /// What the Share Extension sends: the shared link lands in the import box, and nothing is imported.
    func testASharedLinkFillsTheImportBox() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(Self.text(app, containing: "Weeknight tomato pasta").waitForExistence(timeout: Self.firstLoad))
        app.open(URL(string: "chopchop://share?text=Dinner%20https://example.com/recipes/soup")!)
        let box = app.webViews.textFields.matching(NSPredicate(format: "value CONTAINS %@", "example.com/recipes/soup")).firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 60))
    }
}

/// Saves README screenshots of the demos. It runs only when CI sets TEST_RUNNER_SHOTS_DIR and TEST_RUNNER_SHOTS_PREFIX.
final class ScreenshotTests: XCTestCase {

    func testScreenshots() throws {
        let env = ProcessInfo.processInfo.environment
        guard let dir = env["SHOTS_DIR"], let prefix = env["SHOTS_PREFIX"], !dir.isEmpty else {
            throw XCTSkip("Screenshots are taken only when SHOTS_DIR and SHOTS_PREFIX are set.")
        }
        let screens: [(name: String, path: String?, wait: String)] = prefix == "ipad"
            ? [("home", nil, "Weeknight tomato pasta"), ("cook", "#/cook/demo-pasta/4", "garlic")]
            : [("home", nil, "Weeknight tomato pasta"), ("recipe", "#/r/demo-pasta", "spaghetti"),
               ("cook", "#/cook/demo-pasta/4", "garlic")]
        for screen in screens {
            let app = XCUIApplication()
            app.launchArguments = screen.path.map { ["-startPath", $0] } ?? []
            app.launch()
            _ = ChopChopUITests.text(app, containing: screen.wait).waitForExistence(timeout: 60)
            Thread.sleep(forTimeInterval: 3) // fonts, pictures and the step animation
            let png = XCUIScreen.main.screenshot().pngRepresentation
            try png.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(prefix)-\(screen.name).png"))
            app.terminate()
        }
    }
}
