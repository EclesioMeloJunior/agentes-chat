import SwiftUI
import UIKit

// People and workspaces as the apps draw them: a person is their photo or a neutral tile with their initial (agents
// are the ones with color), their presence the pixel badge of ADR 0084; a workspace is its logo or its initial on its
// accent.

/// A person: their photo, or the first letter of their name on a neutral tile, the agents' tile shape (a rounded
/// square, 30% of the side). With `presence`, its badge at the corner.
struct PersonFace: View {
  @Environment(WatchStore.self) private var store
  var name: String
  var photo: String?
  var size: CGFloat
  var presence: String? = nil

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
    ZStack {
      shape.fill(
        LinearGradient(
          colors: [RGB(hex: "#3a3a37").color, RGB(hex: "#2a2a28").color],
          startPoint: UnitPoint(x: 0.3, y: 0), endPoint: UnitPoint(x: 0.7, y: 1)))
      Text(Self.initial(name))
        .font(.system(size: size * 0.44, weight: .semibold))
        .foregroundStyle(RGB(hex: "#efefec").color)
      if let image = store.image(photo) {
        Image(uiImage: image)
          .resizable()
          .scaledToFill()
          .frame(width: size, height: size)
          .clipShape(shape)
      }
    }
    .frame(width: size, height: size)
    .overlay(alignment: .bottomTrailing) {
      if let presence {
        let cell = max(1, (size * 0.054).rounded() / 2)
        PresenceBadge(presence: presence, cell: cell)
          .offset(x: cell * 2.5, y: cell * 2.5)
      }
    }
    .accessibilityElement()
    .accessibilityLabel(Text(name))
  }

  /// The first letter (or digit) of the name: an emoji before it gives way.
  static func initial(_ name: String) -> String {
    name.first { $0.isLetter || $0.isNumber }.map { String($0).uppercased() } ?? "?"
  }
}

/// Where someone is, in words.
func presenceWords(_ presence: String) -> LocalizedStringKey {
  switch presence {
  case "online": return "Online"
  case "away": return "Away"
  case "busy": return "Busy"
  case "out": return "Out of office"
  default: return "Offline"
  }
}

/// The presence badge in pixels (`@agenteschat/ui/presence/badge`): a 9×9 shape in the agents' body with two tones of
/// dither, a white mark (busy a bar, away a clock, out of office an arrow out the door), an outline for offline, and a
/// one-cell ring in the ground's color around it.
struct PresenceBadge: View {
  var presence: String
  /// A cell's side, in points.
  var cell: CGFloat

  enum Tone: Int, CaseIterable { case ring, base, light, deep, mark }

  var body: some View {
    let cells = Self.cells(presence)
    let base = Self.color(presence)
    Canvas { ctx, _ in
      // Bottom to top, each tone over a layer under it: no seam of the ground shows between two tones.
      for layer in Tone.allCases {
        var path = Path()
        for c in cells where Self.covers(layer, c.tone) {
          path.addRect(CGRect(x: CGFloat(c.x) * cell, y: CGFloat(c.y) * cell, width: cell, height: cell))
        }
        let color: RGB =
          switch layer {
          case .ring: .black
          case .base: base
          case .light: base.mix(.white, 0.4)
          case .deep: base.mix(.black, 0.25)
          case .mark: .white
          }
        ctx.fill(path, with: .color(color.color))
      }
    }
    .frame(width: cell * 11, height: cell * 11)
    .accessibilityHidden(true)
  }

  private static func covers(_ layer: Tone, _ tone: Tone) -> Bool {
    switch layer {
    case .ring: return true
    case .base: return tone != .ring
    default: return layer == tone
    }
  }

  /// The badge's color on a dark ground.
  static func color(_ presence: String) -> RGB {
    switch presence {
    case "online": return RGB(hex: "#46c47a")
    case "busy": return RGB(hex: "#ff6961")
    case "away": return RGB(hex: "#f2b04a")
    case "out": return RGB(hex: "#5cc4ea")
    default: return RGB(hex: "#77776f")
    }
  }

  private static let shape = [
    ".#######.",
    "#########",
    "#########",
    "#########",
    "#########",
    "#########",
    "#########",
    "#########",
    "########.",
  ].map { Array($0) }

  private static let marks: [String: [(Int, Int)]] = [
    "busy": [(4, 2), (4, 3), (4, 4), (4, 5), (4, 6)],
    "away": [(2, 4), (3, 4), (4, 4), (4, 5), (4, 6)],
    "out": [(3, 5), (4, 2), (4, 3), (4, 4), (4, 5), (4, 6), (5, 5)],
  ]

  private static func inShape(_ r: Int, _ c: Int) -> Bool {
    r >= 0 && r < 9 && c >= 0 && c < 9 && shape[r][c] == "#"
  }

  private static func onEdge(_ r: Int, _ c: Int) -> Bool {
    inShape(r, c) && [(1, 0), (-1, 0), (0, 1), (0, -1)].contains { !inShape(r + $0.0, c + $0.1) }
  }

  private static var cache: [String: [(x: Int, y: Int, tone: Tone)]] = [:]

  /// Its cells with the ring: 11×11 (`badgeCells`).
  static func cells(_ presence: String) -> [(x: Int, y: Int, tone: Tone)] {
    if let hit = cache[presence] { return hit }
    let hollow = presence != "online" && presence != "busy" && presence != "away" && presence != "out"
    let marked = Set((marks[presence] ?? []).map { "\($0.0),\($0.1)" })
    var out: [(x: Int, y: Int, tone: Tone)] = []
    for r in -1..<10 {
      for c in -1..<10 {
        let x = c + 1
        let y = r + 1
        if !inShape(r, c) {
          if (-1...1).contains(where: { a in (-1...1).contains { b in inShape(r + a, c + b) } }) {
            out.append((x, y, .ring))
          }
          continue
        }
        if hollow && !onEdge(r, c) {
          out.append((x, y, .ring))
          continue
        }
        if marked.contains("\(r),\(c)") {
          out.append((x, y, .mark))
          continue
        }
        // Light at the top left, deep at the bottom right, like the agents' dither.
        let tone: Tone = (r + c) % 2 == 0 && r + c <= 5 ? .light : (r + c) % 2 == 1 && r + c >= 11 ? .deep : .base
        out.append((x, y, tone))
      }
    }
    cache[presence] = out
    return out
  }
}

/// A workspace's mark: its logo, or its initial on its accent (on a neutral tile without one).
struct WorkspaceMark: View {
  @Environment(WatchStore.self) private var store
  var org: WatchOrg
  var size: CGFloat

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
    // A logo with light ink reads on the dark tile; any other on white.
    let lightInk = org.logo?.hasSuffix("#ink=light") ?? false
    ZStack {
      if let image = store.image(org.logo) {
        shape.fill(lightInk ? Color(white: 0.16) : .white)
        Image(uiImage: image)
          .resizable()
          .scaledToFit()
          .padding(size * 0.12)
      } else {
        shape.fill(org.accent.map { Palette.action($0).color } ?? Color(white: 0.24))
        Text(PersonFace.initial(org.name))
          .font(.system(size: size * 0.58, weight: .bold))
          .foregroundStyle(.white)
      }
    }
    .frame(width: size, height: size)
    .clipShape(shape)
    .accessibilityHidden(true)
  }
}

/// A workspace named in a line: its mark and its name.
struct WorkspaceLabel: View {
  var org: WatchOrg
  var size: CGFloat = 13

  var body: some View {
    HStack(spacing: 4) {
      WorkspaceMark(org: org, size: size)
      Text(org.name)
        .lineLimit(1)
    }
  }
}
