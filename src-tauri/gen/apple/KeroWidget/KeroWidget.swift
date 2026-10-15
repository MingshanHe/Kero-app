// Kero home-screen and Lock Screen widgets: today's schedule and what's due.
// The app writes widget.json into the shared App Group folder whenever its data
// changes (src/mobile/widget.ts → Rust → KeroBridge.swift); the widget only reads it.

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
}

func loadSnapshot() -> WidgetSnapshot? {
    guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: keroAppGroupID()),
          let data = try? Data(contentsOf: dir.appendingPathComponent("widget.json"))
    else { return nil }
    return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
}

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
    due: [WidgetItem(title: "IROS deadline", time: "3 d", sub: nil, color: "#e34948", kind: "due")]
)

// MARK: - Timeline

struct KeroEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?
}

struct KeroProvider: TimelineProvider {
    func placeholder(in context: Context) -> KeroEntry {
        KeroEntry(date: Date(), snapshot: sampleSnapshot)
    }

    func getSnapshot(in context: Context, completion: @escaping (KeroEntry) -> Void) {
        completion(KeroEntry(date: Date(), snapshot: loadSnapshot() ?? (context.isPreview ? sampleSnapshot : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<KeroEntry>) -> Void) {
        let snap = loadSnapshot()
        let now = Date()
        // A new entry whenever an item ends, so finished ones drop off on time.
        var dates: Set<Date> = [now]
        for item in snap?.items ?? [] {
            if let end = item.endMs {
                let d = Date(timeIntervalSince1970: end / 1000)
                if d > now && d < now.addingTimeInterval(24 * 3600) { dates.insert(d) }
            }
        }
        let entries = dates.sorted().prefix(30).map { KeroEntry(date: $0, snapshot: snap) }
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

/// Items not finished yet at the entry's time.
func upcoming(_ snap: WidgetSnapshot, at date: Date) -> [WidgetItem] {
    let ms = date.timeIntervalSince1970 * 1000
    return snap.items.filter { ($0.endMs ?? .infinity) > ms }
}

struct ItemRow: View {
    let item: WidgetItem
    var compact = false

    var body: some View {
        HStack(alignment: .center, spacing: 6) {
            RoundedRectangle(cornerRadius: 1.5)
                .fill(Color(hex: item.color))
                .frame(width: 3, height: compact ? 26 : 30)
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
    let date: Date

    var body: some View {
        let items = upcoming(snap, at: date)
        VStack(alignment: .leading, spacing: 6) {
            Text(snap.heading)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.red)
                .lineLimit(1)
            if items.isEmpty && snap.due.isEmpty {
                Spacer()
                Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
                Spacer()
            } else {
                ForEach(Array(items.prefix(3)), id: \.self) { ItemRow(item: $0, compact: true) }
                if items.count < 3 {
                    ForEach(Array(snap.due.prefix(3 - items.count)), id: \.self) { ItemRow(item: $0, compact: true) }
                }
                Spacer(minLength: 0)
            }
        }
    }
}

struct MediumView: View {
    let snap: WidgetSnapshot
    let date: Date
    var rows = 3

    var body: some View {
        let items = upcoming(snap, at: date)
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(snap.heading)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.red)
                    .lineLimit(1)
                if items.isEmpty {
                    Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
                } else {
                    ForEach(Array(items.prefix(rows)), id: \.self) { ItemRow(item: $0) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !snap.due.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text(snap.dueLabel)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(.secondary)
                    ForEach(Array(snap.due.prefix(rows)), id: \.self) { ItemRow(item: $0) }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }
}

struct LargeView: View {
    let snap: WidgetSnapshot
    let date: Date

    var body: some View {
        let items = upcoming(snap, at: date)
        VStack(alignment: .leading, spacing: 7) {
            Text(snap.heading)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.red)
            if items.isEmpty {
                Text(snap.allDoneText).font(.system(size: 13)).foregroundStyle(.secondary)
            } else {
                ForEach(Array(items.prefix(6)), id: \.self) { ItemRow(item: $0) }
            }
            if !snap.due.isEmpty {
                Divider()
                Text(snap.dueLabel)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.secondary)
                ForEach(Array(snap.due.prefix(4)), id: \.self) { ItemRow(item: $0) }
            }
            Spacer(minLength: 0)
        }
    }
}

/// The next thing on the Lock Screen: what comes up next today, else what's due.
func nextItem(_ snap: WidgetSnapshot, at date: Date) -> WidgetItem? {
    upcoming(snap, at: date).first ?? snap.due.first
}

struct RectangularView: View {
    let snap: WidgetSnapshot
    let date: Date

    var body: some View {
        let next = nextItem(snap, at: date)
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
    let date: Date

    var body: some View {
        if let next = nextItem(snap, at: date) {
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
            switch family {
            case .systemSmall:
                SmallView(snap: snap, date: entry.date)
            case .systemLarge:
                LargeView(snap: snap, date: entry.date)
            case .accessoryRectangular:
                RectangularView(snap: snap, date: entry.date)
            case .accessoryInline:
                InlineView(snap: snap, date: entry.date)
            default:
                MediumView(snap: snap, date: entry.date)
            }
        } else {
            Text(sampleSnapshot.emptyText)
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
                .containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
        }
        .configurationDisplayName("Kero")
        .description("Today's schedule and what's due.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular, .accessoryInline])
    }
}

@main
struct KeroWidgets: WidgetBundle {
    var body: some Widget {
        KeroTodayWidget()
    }
}
