// GitHub's Mac screen is 1024 x 768, which the window fills at its smallest size: nothing left to move it in. Picks the
// smallest mode of at least 1600 x 1000 that the screen offers, for run.mjs.
import CoreGraphics

let display = CGMainDisplayID()
let modes = CGDisplayCopyAllDisplayModes(display, nil) as! [CGDisplayMode]
guard let mode = modes.filter({ $0.width >= 1600 && $0.height >= 1000 }).min(by: { ($0.width, $0.height) < ($1.width, $1.height) }) else {
  fatalError("no larger mode: \(modes.map { "\($0.width)x\($0.height)" })")
}
var config: CGDisplayConfigRef?
CGBeginDisplayConfiguration(&config)
CGConfigureDisplayWithDisplayMode(config, display, mode, nil)
let done = CGCompleteDisplayConfiguration(config, .forSession)
print("screen \(mode.width)x\(mode.height): \(done == .success ? "set" : "not set")")
