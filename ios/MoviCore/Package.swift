// swift-tools-version: 6.0
import PackageDescription

// Movi's rules with no UI and no Firebase. Mirrors src/core in the website;
// shared/fixtures holds the two to the same answers.
let package = Package(
    name: "MoviCore",
    platforms: [.iOS(.v18), .macOS(.v14)],
    products: [.library(name: "MoviCore", targets: ["MoviCore"])],
    targets: [
        .target(name: "MoviCore"),
        .testTarget(name: "MoviCoreTests", dependencies: ["MoviCore"]),
    ]
)
