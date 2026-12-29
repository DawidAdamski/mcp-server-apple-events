// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "event",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "EventHelper"),
    .executableTarget(name: "event", dependencies: ["EventHelper"]),
    .testTarget(name: "EventHelperTests", dependencies: ["EventHelper"]),
  ]
)
