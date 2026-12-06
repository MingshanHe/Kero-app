// Research at a glance (medium, large): how far each project is, what was done this week,
// focus today, the journal streak and the next deadline. The app works the numbers out
// (src/mobile/widgets/board.ts, the same code as the computer's command center); the
// widget draws them, and counts the days to the deadline itself so it is right every morning.

import SwiftUI
import UIKit
import WidgetKit

// MARK: - Timeline

struct BoardProvider: TimelineProvider {
    func placeholder(in context: Context) -> KeroEntry {
        KeroEntry(date: Date(), snapshot: sampleSnapshot)
    }

    func getSnapshot(in context: Context, completion: @escaping (KeroEntry) -> Void) {
        completion(KeroEntry(date: Date(), snapshot: loadSnapshot() ?? (context.isPreview ? sampleSnapshot : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<KeroEntry>) -> Void) {
        let snap = loadSnapshot()
        let now = Date()
        // A new entry each midnight: "in 3 days" becomes "in 2 days".
        var dates = [now]
        var day = Calendar.current.startOfDay(for: now)
        for _ in 0..<3 {
            guard let next = Calendar.current.date(byAdding: .day, value: 1, to: day) else { break }
            dates.append(next)
            day = next
        }
        let entries = dates.map { KeroEntry(date: $0, snapshot: snap) }
        completion(Timeline(entries: entries, policy: .after(dates.last ?? now.addingTimeInterval(6 * 3600))))
    }
}

// MARK: - What to show

/// "Today", "in 3 d", "2 d overdue" for the entry's day, in the app's words.
func deadlineText(_ board: BoardPart, _ deadline: BoardDeadline, at date: Date) -> (text: String, late: Bool) {
    let cal = Calendar.current
    let from = cal.startOfDay(for: date)
    let to = cal.startOfDay(for: Date(timeIntervalSince1970: deadline.day / 1000))
    let n = cal.dateComponents([.day], from: from, to: to).day ?? 0
    if n < 0 { return (board.dueAgo.replacingOccurrences(of: "{n}", with: String(-n)), true) }
    if n == 0 { return (board.dueToday, false) }
    if n == 1 { return (board.dueTomorrow, false) }
    return (board.dueIn.replacingOccurrences(of: "{n}", with: String(n)), false)
}

/// A number about "today" is left blank once that day is over (Kero was not opened since).
func statValue(_ board: BoardPart, _ stat: BoardStat, at date: Date) -> String {
    if stat.today == true && date.timeIntervalSince1970 * 1000 >= board.day + 86_400_000 { return "–" }
    return stat.value
}

// MARK: - Views

struct BoardTitle: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(keroGreen)
            .lineLimit(1)
    }
}

/// A project: its name, done / total, and a bar.
struct ProjectRow: View {
    let project: BoardProject
    /// With "3 in progress" next to the count (where there is room).
    var note = false

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(project.name)
                    .font(.system(size: 12, weight: .semibold))
                    .lineLimit(1)
                Spacer(minLength: 0)
                if note, let text = project.note, !text.isEmpty {
                    Text(text)
                        .font(.system(size: 10))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
                Text("\(project.done)/\(project.total)")
                    .font(.system(size: 11, weight: .medium))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.1))
                    if project.total > 0 && project.done > 0 {
                        Capsule()
                            .fill(Color(hex: project.color))
                            .frame(width: max(5, geo.size.width * CGFloat(project.done) / CGFloat(project.total)))
                    }
                }
            }
            .frame(height: 5)
        }
    }
}

struct DeadlineLine: View {
    let board: BoardPart
    let deadline: BoardDeadline
    let date: Date

    var body: some View {
        let left = deadlineText(board, deadline, at: date)
        VStack(alignment: .leading, spacing: 1) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(board.deadlineLabel)
                    .font(.system(size: 10))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 0)
                Text(left.text)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(left.late ? Color.red : Color(hex: deadline.color))
                    .lineLimit(1)
            }
            Text(deadline.title)
                .font(.system(size: 12, weight: .semibold))
                .lineLimit(1)
        }
    }
}

struct BoardMediumView: View {
    let board: BoardPart
    let date: Date

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 7) {
                BoardTitle(text: board.title)
                if board.projects.isEmpty {
                    Text(board.empty)
                        .font(.system(size: 13))
                        .foregroundStyle(.secondary)
                } else {
                    ForEach(Array(board.projects.prefix(3)), id: \.self) { ProjectRow(project: $0) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 5) {
                ForEach(Array(board.stats.prefix(3)), id: \.self) { stat in
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(stat.label)
                            .font(.system(size: 10))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                        Spacer(minLength: 0)
                        Text(statValue(board, stat, at: date))
                            .font(.system(size: 14, weight: .semibold, design: .serif))
                            .lineLimit(1)
                    }
                }
                if let deadline = board.deadline {
                    Divider()
                    DeadlineLine(board: board, deadline: deadline, date: date)
                }
                Spacer(minLength: 0)
            }
            .frame(width: 120)
        }
    }
}

struct BoardLargeView: View {
    let board: BoardPart
    let date: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            BoardTitle(text: board.title)
            if board.projects.isEmpty {
                Text(board.empty)
                    .font(.system(size: 13))
                    .foregroundStyle(.secondary)
            } else {
                ForEach(Array(board.projects.prefix(5)), id: \.self) { ProjectRow(project: $0, note: true) }
            }
            Spacer(minLength: 0)
            Divider()
            HStack(alignment: .top, spacing: 8) {
                ForEach(Array(board.stats.prefix(3)), id: \.self) { stat in
                    VStack(alignment: .leading, spacing: 1) {
                        Text(statValue(board, stat, at: date))
                            .font(.system(size: 20, weight: .semibold, design: .serif))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        Text(stat.label)
                            .font(.system(size: 10))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            if let deadline = board.deadline {
                Divider()
                DeadlineLine(board: board, deadline: deadline, date: date)
            }
        }
    }
}

struct BoardWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: KeroEntry

    var body: some View {
        if let board = entry.snapshot?.board {
            switch family {
            case .systemLarge:
                BoardLargeView(board: board, date: entry.date)
            default:
                BoardMediumView(board: board, date: entry.date)
            }
        } else {
            // Kero has not been opened since it was installed or updated.
            Group {
                if let text = entry.snapshot?.emptyText {
                    Text(text)
                } else {
                    Text("Open Kero to load today")
                }
            }
            .font(.system(size: 13))
            .foregroundStyle(.secondary)
        }
    }
}

struct KeroBoardWidget: Widget {
    let kind = "KeroBoard"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: BoardProvider()) { entry in
            BoardWidgetView(entry: entry)
                .containerBackground(for: .widget) { keroPaper }
        }
        .configurationDisplayName("Kero board")
        .description("Your projects' progress, this week's work, focus today and the next deadline.")
        .supportedFamilies([.systemMedium, .systemLarge])
    }
}
