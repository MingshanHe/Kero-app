// The pet on the home screen (small, medium) and the Lock Screen: its picture, name and
// level, how it is doing, and — on iOS 17 — a pat on the picture and Feed / Play / Wash.
//
// The app sends the pet as small pixel pictures (one per thing it can be doing) and as a
// list of moments worked out ahead with the pet's own rules; the widget shows the moment
// that fits the clock. Taps wait in a list for the app (KeroActions.swift); until it has
// taken them in, their expected effect is drawn on top.

import AppIntents
import SwiftUI
import UIKit
import WidgetKit

/// For this long after a tap the pet acts it out and says a word (ms).
let petGlowMs: Double = 120_000
let petKinds: Set<String> = ["feed", "wash", "play", "pat"]

// MARK: - What to show

/// The pet as drawn at a moment: the app's picture of it, plus the taps still waiting.
struct PetLook {
    var act: String
    var say: String
    var hunger: Double
    var clean: Double
    var mood: Double
    var energy: Double
    var away: Bool
    var dead: Bool
    /// Taps already waiting for the app, per button.
    var fed = 0
    var washed = 0
    var played = 0
}

func petFrame(_ pet: PetPart, at date: Date) -> PetFrame? {
    let ms = date.timeIntervalSince1970 * 1000
    return pet.frames.last(where: { $0.at <= ms }) ?? pet.frames.first
}

func clampNeed(_ v: Double) -> Double {
    min(100, max(0, v))
}

func petLook(_ pet: PetPart, actions: [WidgetAction], at date: Date) -> PetLook? {
    guard let frame = petFrame(pet, at: date) else { return nil }
    let ms = date.timeIntervalSince1970 * 1000
    var look = PetLook(
        act: frame.act, say: frame.say,
        hunger: frame.hunger, clean: frame.clean, mood: frame.mood, energy: frame.energy,
        away: frame.away == true, dead: frame.act == "dead"
    )
    if look.away || look.dead { return look }

    var lastPat = -Double.infinity
    var last: WidgetAction?
    for action in actions {
        var use: PetUse?
        switch action.kind {
        case "feed":
            if look.fed < pet.feed.count {
                use = pet.feed[look.fed]
                look.fed += 1
            }
        case "wash":
            if look.washed < pet.wash.count {
                use = pet.wash[look.washed]
                look.washed += 1
            }
        case "play":
            if look.played < pet.play.count {
                use = pet.play[look.played]
                look.played += 1
            }
        case "pat":
            // A pat counts at most every 15 seconds, as in the app.
            if let p = pet.pat, action.at - lastPat >= 15_000 {
                use = p
                lastPat = action.at
            }
        default:
            break
        }
        guard let u = use else { continue }
        look.hunger = clampNeed(look.hunger + (u.hunger ?? 0))
        look.clean = clampNeed(look.clean + (u.clean ?? 0))
        look.mood = clampNeed(look.mood + (u.mood ?? 0))
        look.energy = clampNeed(look.energy + (u.energy ?? 0))
        last = action
    }

    // Right after a tap it acts it out and says a word.
    if let a = last, ms >= a.at, ms - a.at < petGlowMs {
        let act: String
        switch a.kind {
        case "feed":
            act = "eat"
            look.say = pet.feedSaid
        case "wash":
            act = "bath"
            look.say = pet.washSaid
        case "play":
            act = "play"
            look.say = pet.playSaid
        default:
            act = "happy"
            look.say = pet.patSaid
        }
        // An egg has one picture only.
        if pet.sprites[act] != nil { look.act = act }
    }
    return look
}

func petImage(_ pet: PetPart, _ act: String) -> UIImage? {
    guard let text = pet.sprites[act] ?? pet.sprites["idle"] ?? pet.sprites.values.first,
          !text.isEmpty,
          let data = Data(base64Encoded: text)
    else { return nil }
    return UIImage(data: data)
}

// MARK: - Timeline

struct PetProvider: TimelineProvider {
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
        // An entry for each moment the app worked out ahead …
        var dates: Set<Date> = [now]
        for frame in snap?.pet?.frames ?? [] {
            let d = Date(timeIntervalSince1970: frame.at / 1000)
            if d > now { dates.insert(d) }
        }
        // … and one when it stops acting out the last tap.
        if let last = actions.last(where: { petKinds.contains($0.kind) }) {
            let d = Date(timeIntervalSince1970: (last.at + petGlowMs) / 1000)
            if d > now { dates.insert(d) }
        }
        let sorted = Array(dates.sorted().prefix(40))
        let entries = sorted.map { KeroEntry(date: $0, snapshot: snap, actions: actions) }
        let next = max(sorted.last ?? now, now.addingTimeInterval(3600))
        completion(Timeline(entries: entries, policy: .after(next)))
    }
}

// MARK: - Views

/// A small stand-in pet for the widget gallery, before the app has sent a picture.
struct SamplePetSprite: View {
    static let rows: [String] = [
        "................",
        ".....oooooo.....",
        "...ooggggggoo...",
        "..oggggggggggo..",
        ".oggggggggggggo.",
        ".oggoggggggoggo.",
        ".oggoggggggoggo.",
        ".ogpggggggggpgo.",
        ".oggggoggoggggo.",
        ".ogggggoogggggo.",
        "..oggggggggggo..",
        "..ogwwwwwwwwgo..",
        "..ogwwwwwwwwgo..",
        "...ogwwwwwwgo...",
        "...ooo.oo.ooo...",
        "................",
    ]

    var body: some View {
        Canvas { context, size in
            let rows = SamplePetSprite.rows
            let count = CGFloat(rows.count)
            let cell = min(size.width, size.height) / count
            let left = (size.width - cell * count) / 2
            let top = (size.height - cell * count) / 2
            for (y, row) in rows.enumerated() {
                for (x, ch) in row.enumerated() {
                    let color: Color?
                    switch ch {
                    case "o": color = Color(hex: "#2A2440")
                    case "g": color = Color(hex: "#7ED6A0")
                    case "w": color = Color(hex: "#FFF3CF")
                    case "p": color = Color(hex: "#FF9DB6")
                    default: color = nil
                    }
                    guard let fill = color else { continue }
                    // A hair wider than the cell, so no seams show between the squares.
                    let rect = CGRect(x: left + CGFloat(x) * cell, y: top + CGFloat(y) * cell, width: cell + 0.5, height: cell + 0.5)
                    context.fill(Path(rect), with: .color(fill))
                }
            }
        }
    }
}

/// The pet's picture, pixels kept sharp.
struct PetSpriteView: View {
    let pet: PetPart
    let act: String
    var faded = false

    var body: some View {
        Group {
            if let image = petImage(pet, act) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .aspectRatio(1, contentMode: .fit)
            } else {
                SamplePetSprite()
                    .aspectRatio(1, contentMode: .fit)
            }
        }
        .opacity(faded ? 0.4 : 1)
    }
}

/// The picture; a tap on it is a pat when the pet is there to be patted.
struct PetTapSprite: View {
    let pet: PetPart
    let look: PetLook

    var body: some View {
        if pet.pat != nil && !look.away && !look.dead {
            Button(intent: PetCareIntent(kind: "pat")) {
                PetSpriteView(pet: pet, act: look.act)
            }
            .buttonStyle(.plain)
        } else {
            PetSpriteView(pet: pet, act: look.act, faded: look.away)
        }
    }
}

func needColor(_ value: Double) -> Color {
    if value < 25 { return Color(hex: "#c2452f") }
    if value < 50 { return Color(hex: "#c9861f") }
    return keroGreen
}

/// One need as a thin bar under its name.
struct PetBar: View {
    let label: String
    let value: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(.system(size: 10))
                .foregroundStyle(.secondary)
                .lineLimit(1)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.primary.opacity(0.1))
                    Capsule()
                        .fill(needColor(value))
                        .frame(width: max(4, geo.size.width * CGFloat(clampNeed(value) / 100)))
                }
            }
            .frame(height: 4)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct CareLabel: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.system(size: 12, weight: .semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(Color.primary.opacity(0.08), in: Capsule())
    }
}

/// Feed / Play / Wash / Pat. Greyed out, and not a button, when there is nothing to use.
struct CareButton: View {
    let label: String
    let kind: String
    let enabled: Bool

    var body: some View {
        if enabled {
            Button(intent: PetCareIntent(kind: kind)) {
                CareLabel(text: label)
            }
            .buttonStyle(.plain)
        } else {
            CareLabel(text: label).opacity(0.35)
        }
    }
}

struct PetNameRow: View {
    let pet: PetPart

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(pet.name)
                .font(.system(size: 15, weight: .semibold, design: .serif))
                .lineLimit(1)
            Spacer(minLength: 0)
            if !pet.level.isEmpty {
                Text(pet.level)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(.secondary)
            }
        }
    }
}

struct PetSmallView: View {
    let pet: PetPart
    let look: PetLook

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            PetTapSprite(pet: pet, look: look)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            PetNameRow(pet: pet)
            Text(look.say)
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
    }
}

struct PetMediumView: View {
    let pet: PetPart
    let look: PetLook

    func label(_ i: Int) -> String {
        pet.labels.indices.contains(i) ? pet.labels[i] : ""
    }

    var body: some View {
        let canCare = !pet.egg && !look.away && !look.dead
        HStack(alignment: .center, spacing: 12) {
            PetTapSprite(pet: pet, look: look)
                .frame(width: 96)
                .frame(maxHeight: .infinity)
            VStack(alignment: .leading, spacing: 5) {
                PetNameRow(pet: pet)
                Text(look.say)
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                if !pet.egg && !look.dead {
                    HStack(spacing: 10) {
                        PetBar(label: label(0), value: look.hunger)
                        PetBar(label: label(1), value: look.clean)
                    }
                    HStack(spacing: 10) {
                        PetBar(label: label(2), value: look.mood)
                        PetBar(label: label(3), value: look.energy)
                    }
                }
                Spacer(minLength: 0)
                if pet.egg {
                    CareButton(label: pet.patLabel, kind: "pat", enabled: pet.pat != nil && !look.away && !look.dead)
                } else {
                    HStack(spacing: 6) {
                        CareButton(label: pet.feedLabel, kind: "feed", enabled: canCare && look.fed < pet.feed.count)
                        CareButton(label: pet.playLabel, kind: "play", enabled: canCare && look.played < pet.play.count)
                        CareButton(label: pet.washLabel, kind: "wash", enabled: canCare && look.washed < pet.wash.count)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Lock Screen, round: just the pet.
struct PetCircularView: View {
    let pet: PetPart
    let look: PetLook

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            PetSpriteView(pet: pet, act: look.act, faded: look.away)
                .padding(5)
        }
    }
}

/// Lock Screen, wide: the pet, its name and how it is.
struct PetRectangularView: View {
    let pet: PetPart
    let look: PetLook

    var body: some View {
        HStack(spacing: 8) {
            PetSpriteView(pet: pet, act: look.act, faded: look.away)
                .frame(width: 44)
            VStack(alignment: .leading, spacing: 1) {
                Text(pet.level.isEmpty ? pet.name : "\(pet.name) · \(pet.level)")
                    .font(.system(size: 14, weight: .semibold))
                    .lineLimit(1)
                Text(look.say)
                    .font(.system(size: 12))
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
        }
    }
}

struct PetWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: KeroEntry

    var body: some View {
        if let pet = entry.snapshot?.pet, let look = petLook(pet, actions: entry.actions, at: entry.date) {
            switch family {
            case .systemSmall:
                PetSmallView(pet: pet, look: look)
            case .accessoryCircular:
                PetCircularView(pet: pet, look: look)
            case .accessoryRectangular:
                PetRectangularView(pet: pet, look: look)
            default:
                PetMediumView(pet: pet, look: look)
            }
        } else {
            // No pet yet, the pet is off on this phone, or Kero has not been opened since it was installed.
            Group {
                if let none = entry.snapshot?.petNone {
                    Text(none)
                } else {
                    Text("Open Kero to see your pet here")
                }
            }
            .font(.system(size: 13))
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
        }
    }
}

struct KeroPetWidget: Widget {
    let kind = "KeroPet"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PetProvider()) { entry in
            PetWidgetView(entry: entry)
                .containerBackground(for: .widget) { keroPaper }
        }
        .configurationDisplayName("Kero pet")
        .description("Your pet as it is right now. Pat it, feed it, play with it or wash it right here.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
