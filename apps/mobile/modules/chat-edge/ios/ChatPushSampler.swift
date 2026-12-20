#if targetEnvironment(simulator)
import OSLog
import UIKit

/// Only called by the measuring walk. React can receive transitionStart well after UIKit has started
/// moving. Sample the destination's presentation layer directly, with no events crossing back to JS.
@MainActor
final class ChatPushSampler: NSObject {
  static weak var list: UIScrollView?
  private let start: CFTimeInterval
  private weak var destination: UIView?
  private weak var landedList: UIScrollView?
  private var samples: [String: Int] = [:]
  private var previous: CFTimeInterval?
  private var previousPercent = 0
  private var movingFrames = 0
  private var longestGap = 0
  private var lastTick = 0

  init(start: CFTimeInterval) {
    self.start = start
    super.init()
  }

  func watch() {
    // The run loop holds the link and its target until the last sample.
    CADisplayLink(target: self, selector: #selector(frame(_:))).add(to: .main, forMode: .common)
  }

  private func arriving(in controller: UIViewController?) -> UIView? {
    guard let controller, controller.viewIfLoaded?.window != nil else { return nil }
    if let transition = controller.transitionCoordinator, transition.isAnimated,
       let view = transition.viewController(forKey: .to)?.viewIfLoaded {
      return view
    }
    if let presented = arriving(in: controller.presentedViewController) { return presented }
    for child in controller.children.reversed() {
      if let view = arriving(in: child) { return view }
    }
    return nil
  }

  @objc private func frame(_ link: CADisplayLink) {
    let now = CACurrentMediaTime()
    let elapsed = Int(((now - start) * 1000).rounded())
    if let landed = samples["landed"] {
      guard elapsed - landed < 900, let list = landedList, list.window != nil,
            !list.isTracking, !list.isDragging else { finish(link); return }
      sampleEnd(list)
      return
    }
    if elapsed >= 1750 { finish(link); return }
    // Count the wait before the first moving frame separately. A busy main thread can miss the
    // beginning of the animation, even though the remaining frames arrive at regular intervals.
    if movingFrames == 0 {
      if lastTick == 0 { samples["firstTick"] = elapsed }
      samples["startGap"] = max(samples["startGap"] ?? 0, elapsed - lastTick)
      lastTick = elapsed
    }
    if destination == nil {
      let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        .first { $0.activationState == .foregroundActive }
      guard let view = arriving(in: scene?.keyWindow?.rootViewController) else { return }
      destination = view
      samples["attached"] = elapsed
    }
    guard let view = destination, let window = view.window,
          let layer = view.layer.presentation(), let root = window.layer.presentation() else { return }
    let x = abs(layer.convert(CGPoint.zero, to: root).x)
    // The destination is briefly at zero before the transition is committed. Only a frame partway
    // across the window is evidence of motion. A missed slide stays unmeasured.
    guard x < window.bounds.width - 1, x > 1 || movingFrames > 0 else { return }
    // How much of the screen passed between samples. A long interval near rest can cover
    // much less distance than one missed update early in the slide.
    let percent = Int((100 * (1 - x / window.bounds.width)).rounded())
    let step = abs(percent - previousPercent)
    previousPercent = percent
    samples["maxStepPct"] = max(samples["maxStepPct"] ?? 0, step)
    if let previous {
      let gap = Int(((now - previous) * 1000).rounded())
      if gap > longestGap {
        longestGap = gap
        samples["gapStepPct"] = step
      }
    }
    if x <= 1 {
      samples["landed"] = elapsed
      // Only the scripted walk stays on the same page without a finger after arrival.
      guard UserDefaults.standard.string(forKey: "perfTour") != nil,
            let list = Self.list, list.isDescendant(of: view) else { finish(link); return }
      landedList = list
      sampleEnd(list)
      return
    }
    if movingFrames == 0 { samples["moving"] = elapsed }
    movingFrames += 1
    previous = now
  }

  /// Track the visible bottom while the list fills in rows above the viewport. A correction
  /// can move the messages and come back to zero before a final screenshot.
  private func sampleEnd(_ list: UIScrollView) {
    let inset = list.adjustedContentInset
    let end = max(-inset.top, list.contentSize.height + inset.bottom - list.bounds.height)
    let y = list.layer.presentation()?.bounds.origin.y ?? list.contentOffset.y
    guard end.isFinite, y.isFinite else { return }
    let gap = Int((end - y).rounded())
    samples["endMin"] = min(samples["endMin"] ?? gap, gap)
    samples["endMax"] = max(samples["endMax"] ?? gap, gap)
    samples["endLast"] = gap
    samples["endSamples", default: 0] += 1
  }

  private func finish(_ link: CADisplayLink) {
    link.invalidate()
    samples["samples"] = movingFrames
    if movingFrames > 1 { samples["maxGap"] = longestGap }
    guard let data = try? JSONSerialization.data(withJSONObject: samples),
          let json = String(data: data, encoding: .utf8) else { return }
    Logger(subsystem: "chat", category: "timing").notice("[perf] chatSlide \(json, privacy: .public)")
  }
}
#endif
