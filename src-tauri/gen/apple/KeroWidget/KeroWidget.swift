// Kero home-screen and Lock Screen widgets: today's schedule and what's due (this file),
// the pet (KeroPetWidget.swift) and the research board (KeroBoardWidget.swift).
// The app writes widget.json into the shared App Group folder whenever its data
// changes (src/mobile/widget.ts → Rust → KeroBridge.swift); the widgets only draw it.
// Buttons on the widgets (KeroActions.swift) note what was tapped in widget-actions.json;
// the app applies it with its own rules the next time it opens.

import AppIntents
import SwiftUI
import UIKit
import WidgetKit

/// The App Group shared by the app and the widget. Normally "group.app.kero.mobile";
/// AltStore / SideStore re-sign with the user's own Apple ID and rename it (they
/// list the new name under ALTAppGroups in the app's Info.plist), so look it up.
func keroAppGroupID() -> String {
    var candidates: [String] = []
    var bundles = [Bundle.main]
    // Inside the widget extension (Kero.app/PlugIns/KeroWidget.appex): the app's bundle too.
    let host = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    if host.pathExtension == "app", let b = Bundle(url: host) { bundles.append(b) }
    for b in bundles {
        if let groups = b.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] { candidates += groups }
    }
    for b in bundles {
        if var id = b.bundleIdentifier {
            if id.hasSuffix(".widget") { id = String(id.dropLast(".widget".count)) }
            candidates.append("group." + id)
        }
    }
    candidates.append("group.app.kero.mobile")
    let fm = FileManager.default
    return candidates.first { fm.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil } ?? "group.app.kero.mobile"
}

/// The folder the app and the widgets share.
func keroSharedFolder() -> URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: keroAppGroupID())
}

// MARK: - Data

struct WidgetItem: Codable, Hashable {
    var title: String
    /// "10:00", "全天", "今天" … (already formatted by the app)
    var time: String
    var sub: String?
    /// "#rrggbb"
    var color: String?
    /// "event" | "class" | "due"
    var kind: String
    var startMs: Double?
    var endMs: Double?
    var overdue: Bool?
    /// Due items that can be ticked off on the widget carry their key.
    var key: String?
}

/// What one tap on a pet button changes (the needs go from 0 to 100), as the app's pet rules say.
struct PetUse: Codable, Hashable {
    var hunger: Double?
    var clean: Double?
    var mood: Double?
    var energy: Double?
}

/// The pet at a moment. The app works these out ahead with its own pet rules (it gets
/// hungry, it sleeps at night…), so the widget never guesses.
struct PetFrame: Codable, Hashable {
    /// Unix ms
    var at: Double
    /// Which picture: "idle", "sleep", "hungry", "egg2" …
    var act: String
    var say: String
    var hunger: Double
    var clean: Double
    var mood: Double
    var energy: Double
    /// Out (at work, in class, visiting, boarded): drawn faded, nothing can be done for it.
    var away: Bool?
}

struct PetPart: Codable {
    var name: String
    /// "Lv 3"; empty for an egg.
    var level: String
    var egg: Bool
    /// Picture name → PNG (base64), pixel art at its own size (32×32).
    var sprites: [String: String]
    /// Names of the four needs: fullness, cleanliness, mood, energy.
    var labels: [String]
    var frames: [PetFrame]
    /// What each further tap would do; empty = nothing to use, or not possible now.
    var feed: [PetUse]
    var wash: [PetUse]
    var play: [PetUse]
    var pat: PetUse?
    var feedLabel: String
    var washLabel: String
    var playLabel: String
    var patLabel: String
    /// A few words shown for a moment after a tap.
    var feedSaid: String
    var washSaid: String
    var playSaid: String
    var patSaid: String
}

struct BoardProject: Codable, Hashable {
    var name: String
    var color: String?
    var done: Int
    var total: Int
    /// "3 in progress"; empty when nothing is.
    var note: String?
}

struct BoardStat: Codable, Hashable {
    var label: String
    var value: String
    /// About the day the numbers were worked out ("focus today"): blank on later days.
    var today: Bool?
}

struct BoardDeadline: Codable, Hashable {
    var title: String
    /// Start of its day (Unix ms).
    var day: Double
    var color: String?
}

struct BoardPart: Codable {
    var title: String
    var projects: [BoardProject]
    var stats: [BoardStat]
    var deadline: BoardDeadline?
    var deadlineLabel: String
    /// "Today", "Tomorrow", "in {n} d", "{n} d overdue"
    var dueToday: String
    var dueTomorrow: String
    var dueIn: String
    var dueAgo: String
    /// Shown when there is no project yet.
    var empty: String
    /// Start of the day the numbers were worked out (Unix ms).
    var day: Double
}

struct WidgetSnapshot: Codable {
    var updatedAt: Double
    /// Localized heading, e.g. "10月15日 周四"
    var heading: String
    var todayLabel: String
    var dueLabel: String
    var emptyText: String
    var allDoneText: String
    var items: [WidgetItem]
    var due: [WidgetItem]
    /// Missing when there is no pet (or it is off on this phone), or when an older Kero wrote the file.
    var pet: PetPart?
    /// One line for the pet widget when there is no pet.
    var petNone: String?
    var board: BoardPart?

    enum CodingKeys: String, CodingKey {
        case updatedAt, heading, todayLabel, dueLabel, emptyText, allDoneText, items, due, pet, petNone, board
    }
}

extension WidgetSnapshot {
    /// The newer parts are read on their own: when one is missing or cannot be read, the rest still shows.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        updatedAt = try c.decode(Double.self, forKey: .updatedAt)
        heading = try c.decode(String.self, forKey: .heading)
        todayLabel = try c.decode(String.self, forKey: .todayLabel)
        dueLabel = try c.decode(String.self, forKey: .dueLabel)
        emptyText = try c.decode(String.self, forKey: .emptyText)
        allDoneText = try c.decode(String.self, forKey: .allDoneText)
        items = try c.decode([WidgetItem].self, forKey: .items)
        due = try c.decode([WidgetItem].self, forKey: .due)
        pet = try? c.decode(PetPart.self, forKey: .pet)
        petNone = try? c.decode(String.self, forKey: .petNone)
        board = try? c.decode(BoardPart.self, forKey: .board)
    }
}

func loadSnapshot() -> WidgetSnapshot? {
    guard let dir = keroSharedFolder(),
          let data = try? Data(contentsOf: dir.appendingPathComponent("widget.json"))
    else { return nil }
    return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
}

/// What the widget gallery shows before the app has written anything.
let samplePet = PetPart(
    name: "Kero",
    level: "Lv 3",
    egg: false,
    sprites: [:],
    labels: ["Full", "Clean", "Mood", "Energy"],
    frames: [PetFrame(at: 0, act: "idle", say: "Happy", hunger: 82, clean: 64, mood: 90, energy: 71, away: nil)],
    feed: [PetUse(hunger: 15, clean: nil, mood: 2, energy: nil)],
    wash: [PetUse(hunger: nil, clean: 45, mood: 3, energy: nil)],
    play: [PetUse(hunger: nil, clean: nil, mood: 16, energy: -5)],
    pat: PetUse(hunger: nil, clean: nil, mood: 3, energy: nil),
    feedLabel: "Feed",
    washLabel: "Wash",
    playLabel: "Play",
    patLabel: "Pat",
    feedSaid: "Yum!",
    washSaid: "All clean",
    playSaid: "That was fun!",
    patSaid: "Hee hee"
)

let sampleBoard = BoardPart(
    title: "Research",
    projects: [
        BoardProject(name: "Grasp planning", color: "#2a78d6", done: 14, total: 22, note: "3 in progress"),
        BoardProject(name: "Survey paper", color: "#1baf7a", done: 6, total: 15, note: "1 in progress"),
        BoardProject(name: "Robot arm setup", color: "#eda100", done: 9, total: 10, note: ""),
    ],
    stats: [
        BoardStat(label: "Done this week", value: "5", today: nil),
        BoardStat(label: "Focus today", value: "1h20", today: true),
        BoardStat(label: "Journal streak", value: "4 d", today: nil),
    ],
    deadline: BoardDeadline(title: "IROS · Grasp planning", day: Date().timeIntervalSince1970 * 1000 + 3 * 86_400_000, color: "#e34948"),
    deadlineLabel: "Next deadline",
    dueToday: "Today",
    dueTomorrow: "Tomorrow",
    dueIn: "in {n} d",
    dueAgo: "{n} d overdue",
    empty: "Open Kero to add a project",
    day: Date().timeIntervalSince1970 * 1000
)

let sampleSnapshot = WidgetSnapshot(
    updatedAt: Date().timeIntervalSince1970 * 1000,
    heading: "Today",
    todayLabel: "Today",
    dueLabel: "Due",
    emptyText: "Open Kero to load today",
    allDoneText: "Nothing else today",
    items: [
        WidgetItem(title: "Lab meeting", time: "10:00", sub: "S2-301", color: "#2a78d6", kind: "event"),
        WidgetItem(title: "Machine learning", time: "13:00", sub: "A-201", color: "#1baf7a", kind: "class"),
        WidgetItem(title: "1:1 with advisor", time: "15:00", sub: nil, color: "#eda100", kind: "event"),
    ],
    due: [WidgetItem(title: "IROS deadline", time: "3 d", sub: nil, color: "#e34948", kind: "due")],
    pet: samplePet,
    petNone: "Open Kero to hatch a pet",
    board: sampleBoard
)

// MARK: - Timeline

struct KeroEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?
    /// Taps on the widgets' buttons the app has not taken in yet.
    var actions: [WidgetAction] = []
}

struct KeroProvider: TimelineProvider {
    func placeholder(in context: Context) -> KeroEntry {
        KeroEntry(date: Date(), snapshot: sampleSnapshot)
    }

    func getSnapshot(in context: Context, completion: @escaping (KeroEntry) -> Void) {
        completion(KeroEntry(date: Date(), snapshot: loadSnapshot() ?? (context.isPreview ? sampleSnapshot : nil), actions: loadActions()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<KeroEntry>) -> Void) {
        let snap = loadSnapshot()
        let actions = loadActions()
        let now = Date()
        // A new entry whenever an item ends, so finished ones drop off on time.
        var dates: Set<Date> = [now]
        for item in snap?.items ?? [] {
            if let end = item.endMs {
                let d = Date(timeIntervalSince1970: end / 1000)
                if d > now && d < now.addingTimeInterval(24 * 3600) { dates.insert(d) }
            }
        }
        let entries = dates.sorted().prefix(30).map { KeroEntry(date: $0, snapshot: snap, actions: actions) }
        // Ask again after midnight (a new day) or within the hour.
        let midnight = Calendar.current.startOfDay(for: now.addingTimeInterval(24 * 3600))
        let next = min(midnight, now.addingTimeInterval(3600))
        completion(Timeline(entries: Array(entries), policy: .after(next)))
    }
}

// MARK: - Views

extension Color {
    init(hex: String?) {
        var s = (hex ?? "").trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else {
            self = .accentColor
            return
        }
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// Kero's green, a little lighter in the dark.
let keroGreen = Color(uiColor: UIColor(dynamicProvider: { traits in
    traits.userInterfaceStyle == .dark
        ? UIColor(red: 0.298, green: 0.765, blue: 0.541, alpha: 1)
        : UIColor(red: 0.122, green: 0.541, blue: 0.357, alpha: 1)
}))

/// The paper the app is drawn on (a warm off-white; a dark green-grey at night), behind every widget.
let keroPaper = Color(uiColor: UIColor(dynamicProvider: { traits in
    traits.userInterfaceStyle == .dark
        ? UIColor(red: 0.118, green: 0.129, blue: 0.118, alpha: 1)
        : UIColor(red: 0.961, green: 0.953, blue: 0.925, alpha: 1)
}))

/// Items not finished yet at the entry's time.
func upcoming(_ snap: WidgetSnapshot, at date: Date) -> [WidgetItem] {
    let ms = date.timeIntervalSince1970 * 1000
    return snap.items.filter { ($0.endMs ?? .infinity) > ms }
}

/// What is still due: without the items ticked off on the widget since the app last looked.
func openDue(_ snap: WidgetSnapshot, actions: [WidgetAction]) -> [WidgetItem] {
    let ticked = Set(actions.filter { $0.kind == "done" }.compactMap { $0.key })
    if ticked.isEmpty { return snap.due }
    return snap.due.filter { item in
        guard let key = item.key else { return true }
        return !ticked.contains(key)
    }
}

struct ItemRow: View {
    let item: WidgetItem
    var compact = false
    /// A circle to tick it off, for due items that can be (where there is room for a finger).
    var check = false

    var body: some View {
        HStack(alignment: .center, spacing: 6) {
            if check, let key = item.key {
                Button(intent: DueDoneIntent(key: key)) {
                    Image(systemName: "circle")
                        .font(.system(size: 17))
                        .foregroundStyle(Color(hex: item.color))
                        .frame(width: 24, height: 30)
                }
                .buttonStyle(.plain)
            } else {
                RoundedRectangle(cornerRadius: 1.5)
                    .fill(Color(hex: item.color))
                    .frame(width: 3, height: compact ? 26 : 30)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(item.title)
                    .font(.system(size: compact ? 13 : 14, weight: .semibold))
                    .lineLimit(1)
                HStack(spacing: 4) {
                    Text(item.time)
                    if let sub = item.sub, !sub.isEmpty {
                        Text(sub).lineLimit(1)
                    }
                }
                .font(.system(size: 11))
                .foregroundStyle(item.overdue == true ? Color.red : Color.secondary)
            }
            Spacer(minLength: 0)
        }
    }
}

struct SmallView: View {
    let snap: WidgetSnapshot
    let due: [WidgetItem]
    let date: Date

    var body: some View {
        let items = upcoming(snap, at: date)
        VStack(alignment: .leading, spacing: 6) {
            Text(snap.heading)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(keroGreen)
                .lineLimit(1)
            if items.isEmpty && due.isEmpty {
                Spacer()
                Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
                Spacer()
            } else {
                ForEach(Array(items.prefix(3)), id: \.self) { ItemRow(item: $0, compact: true) }
                if items.count < 3 {
                    ForEach(Array(due.prefix(3 - items.count)), id: \.self) { ItemRow(item: $0, compact: true) }
                }
                Spacer(minLength: 0)
            }
        }
    }
}

struct MediumView: View {
    let snap: WidgetSnapshot
    let due: [WidgetItem]
    let date: Date
    var rows = 3

    var body: some View {
        let items = upcoming(snap, at: date)
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(snap.heading)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(keroGreen)
                    .lineLimit(1)
                if items.isEmpty {
                    Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
                } else {
                    ForEach(Array(items.prefix(rows)), id: \.self) { ItemRow(item: $0) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !due.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text(snap.dueLabel)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.secondary)
                    ForEach(Array(due.prefix(rows)), id: \.self) { ItemRow(item: $0, check: true) }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct LargeView: View {
    let snap: WidgetSnapshot
    let due: [WidgetItem]
    let date: Date

    var body: some View {
        let items = upcoming(snap, at: date)
        VStack(alignment: .leading, spacing: 7) {
            Text(snap.heading)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(keroGreen)
            if items.isEmpty {
                Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
            } else {
                ForEach(Array(items.prefix(6)), id: \.self) { ItemRow(item: $0) }
            }
            if !due.isEmpty {
                Divider()
                Text(snap.dueLabel)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                ForEach(Array(due.prefix(4)), id: \.self) { ItemRow(item: $0, check: true) }
            }
            Spacer(minLength: 0)
        }
    }
}

/// The next thing on the Lock Screen: what comes up next today, else what's due.
func nextItem(_ snap: WidgetSnapshot, due: [WidgetItem], at date: Date) -> WidgetItem? {
    upcoming(snap, at: date).first ?? due.first
}

struct RectangularView: View {
    let snap: WidgetSnapshot
    let due: [WidgetItem]
    let date: Date

    var body: some View {
        let next = nextItem(snap, due: due, at: date)
        VStack(alignment: .leading, spacing: 1) {
            Text(next?.time ?? snap.heading).font(.system(size: 12, weight: .semibold))
            Text(next?.title ?? snap.allDoneText).font(.system(size: 14, weight: .semibold)).lineLimit(1)
            if let sub = next?.sub, !sub.isEmpty {
                Text(sub).font(.system(size: 12)).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct InlineView: View {
    let snap: WidgetSnapshot
    let due: [WidgetItem]
    let date: Date

    var body: some View {
        if let next = nextItem(snap, due: due, at: date) {
            Text("\(next.time) \(next.title)")
        } else {
            Text(snap.allDoneText)
        }
    }
}

struct KeroWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: KeroEntry

    var body: some View {
        if let snap = entry.snapshot {
            let due = openDue(snap, actions: entry.actions)
            switch family {
            case .systemSmall:
                SmallView(snap: snap, due: due, date: entry.date)
            case .systemLarge:
                LargeView(snap: snap, due: due, date: entry.date)
            case .accessoryRectangular:
                RectangularView(snap: snap, due: due, date: entry.date)
            case .accessoryInline:
                InlineView(snap: snap, due: due, date: entry.date)
            default:
                MediumView(snap: snap, due: due, date: entry.date)
            }
        } else {
            // Kero has not been opened since it was installed.
            Text("Open Kero to load today")
                .font(.system(size: 13))
                .foregroundStyle(.secondary)
        }
    }
}

struct KeroTodayWidget: Widget {
    let kind = "KeroToday"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: KeroProvider()) { entry in
            KeroWidgetView(entry: entry)
                .containerBackground(for: .widget) { keroPaper }
        }
        .configurationDisplayName("Kero")
        .description("Today's schedule and what's due. Tick a due item off right here.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct KeroWidgets: WidgetBundle {
    var body: some Widget {
        KeroTodayWidget()
        KeroPetWidget()
        KeroBoardWidget()
    }
}
