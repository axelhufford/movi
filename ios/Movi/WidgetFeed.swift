import Foundation
import MoviCore
import WidgetKit

/// Keeps the widgets' copy in step with the lists.
enum WidgetFeed {
    static func update(_ library: Library) {
        #if DEBUG
        // The app's own tests leave the widgets alone.
        if ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return }
        #endif
        if WidgetSnapshot(library).write() { WidgetCenter.shared.reloadAllTimelines() }
    }
}
