// The only copy. targets/watch and targets/watch-widget link to this file.

import SwiftUI

/// The LIFT mark: the tally strokes from mobile/assets/icon-source.svg,
/// without the tile. Drawn as a path so it is sharp at island size and
/// needs no image asset in the extension.
struct LiftMark: Shape {
  func path(in rect: CGRect) -> Path {
    // The strokes' bounds in the SVG's 1024 space, round caps included
    // (the lines span 256...768 x 264...760; caps add half of the 80 width).
    let box = CGRect(x: 216, y: 224, width: 592, height: 576)
    let s = min(rect.width / box.width, rect.height / box.height)
    let ox = rect.midX - box.width * s / 2
    let oy = rect.midY - box.height * s / 2
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
      CGPoint(x: ox + (x - box.minX) * s, y: oy + (y - box.minY) * s)
    }
    var lines = Path()
    for x in [320, 448, 576, 704] as [CGFloat] {
      lines.move(to: p(x, 280))
      lines.addLine(to: p(x, 744))
    }
    lines.move(to: p(256, 760))
    lines.addLine(to: p(768, 264))
    return lines.strokedPath(StrokeStyle(lineWidth: 80 * s, lineCap: .round))
  }
}
