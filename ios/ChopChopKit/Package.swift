// swift-tools-version:5.9
import PackageDescription

// The rules the iPhone and iPad shell follows: which pages load inside it, how links it is opened with map to the web
// app, and how the web app's vibration patterns become haptics. No UI, so it builds and tests on Linux too.
let package = Package(
    name: "ChopChopKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "ChopChopKit", targets: ["ChopChopKit"])],
    targets: [
        .target(name: "ChopChopKit"),
        .testTarget(name: "ChopChopKitTests", dependencies: ["ChopChopKit"]),
    ]
)
