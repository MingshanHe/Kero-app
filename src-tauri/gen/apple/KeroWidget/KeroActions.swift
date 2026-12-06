// Things you can tap on the widgets without opening Kero (iOS 17: buttons that run an
// App Intent inside the widget extension).
//
// A widget cannot run the app's rules (the pet's engine, the files of a task), so a tap is
// only written down: one line in widget-actions.json in the shared App Group folder. The
// widgets draw what they expect to come of it (a fuller bar, a ticked item gone) on top of
// the app's last picture, and the app does the real thing the next time it opens — it reads
// and empties the list (KeroBridge.swift → src/mobile/widgets/actions.ts), applies each tap
// with its own rules, and sends a fresh picture. What the widget guessed is never saved.

import AppIntents
import Foundation
import WidgetKit

/// One tap, waiting for the app.
struct WidgetAction: Codable, Hashable {
    var id: String
    /// "feed" | "wash" | "play" | "pat" (the pet), "done" (a due item)
    var kind: String
    /// When it was tapped (Unix ms).
    var at: Double
    /// "done": the due item's key.
    var key: String?
}

let keroActionsFile = "widget-actions.json"
/// The list stops growing when Kero is not opened for a long time.
let keroActionsMax = 60

func loadActions() -> [WidgetAction] {
    guard let dir = keroSharedFolder(),
          let data = try? Data(contentsOf: dir.appendingPathComponent(keroActionsFile))
    else { return [] }
    return (try? JSONDecoder().decode([WidgetAction].self, from: data)) ?? []
}

func appendAction(kind: String, key: String?) {
    guard let dir = keroSharedFolder() else { return }
    var list = loadActions()
    // Ticking the same item twice is one tick.
    if kind == "done", list.contains(where: { $0.kind == "done" && $0.key == key }) { return }
    if list.count >= keroActionsMax { list.removeFirst(list.count - keroActionsMax + 1) }
    list.append(WidgetAction(id: UUID().uuidString, kind: kind, at: Date().timeIntervalSince1970 * 1000, key: key))
    if let data = try? JSONEncoder().encode(list) {
        try? data.write(to: dir.appendingPathComponent(keroActionsFile), options: .atomic)
    }
}

/// Feed, wash, play with or pat the pet.
struct PetCareIntent: AppIntent {
    static let title: LocalizedStringResource = "Look after the pet"
    static let description: IntentDescription? = IntentDescription("Feeds, washes, plays with or pats your Kero pet.")
    /// Only for the widget's buttons: not offered in Shortcuts.
    static let isDiscoverable: Bool = false

    @Parameter(title: "Action", default: "pat")
    var kind: String

    init() {}

    init(kind: String) {
        self.kind = kind
    }

    func perform() async throws -> some IntentResult {
        appendAction(kind: kind, key: nil)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

/// Tick a due item off.
struct DueDoneIntent: AppIntent {
    static let title: LocalizedStringResource = "Mark as done"
    static let description: IntentDescription? = IntentDescription("Ticks off something that is due in Kero.")
    static let isDiscoverable: Bool = false

    @Parameter(title: "Item", default: "")
    var key: String

    init() {}

    init(key: String) {
        self.key = key
    }

    func perform() async throws -> some IntentResult {
        if !key.isEmpty {
            appendAction(kind: "done", key: key)
            WidgetCenter.shared.reloadAllTimelines()
        }
        return .result()
    }
}
