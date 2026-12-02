// Test harness: loads a built .saver the way the system does (its principal
// class), shows it in a small window for a few seconds, and saves a snapshot.
//   swiftc saver/harness.swift -o <bin> && <bin> <path/to/PixelScenes.saver> <out.png> [seconds]
import AppKit
import ScreenSaver
import WebKit

let args = CommandLine.arguments
guard args.count >= 3, let bundle = Bundle(path: args[1]), bundle.load(),
  let cls = bundle.principalClass as? ScreenSaverView.Type
else { print("could not load the saver's principal class"); exit(1) }
let seconds = args.count > 3 ? Double(args[3]) ?? 8 : 8

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let frame = NSRect(x: 0, y: 0, width: 800, height: 500)
let win = NSWindow(contentRect: frame, styleMask: [.titled], backing: .buffered, defer: false)
win.title = "saver harness"
guard let view = cls.init(frame: frame, isPreview: false) else { print("init failed"); exit(1) }
win.contentView = view
win.center()
win.orderFrontRegardless()
view.startAnimation()
print("loaded", NSStringFromClass(cls))

DispatchQueue.main.asyncAfter(deadline: .now() + seconds) {
  guard let web = view.subviews.compactMap({ $0 as? WKWebView }).first else { print("no web view"); exit(1) }
  web.takeSnapshot(with: nil) { img, err in
    if let img, let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
      let png = rep.representation(using: .png, properties: [:]) {
      try? png.write(to: URL(fileURLWithPath: args[2]))
      print("snapshot", args[2])
    } else { print("snapshot failed", err as Any) }
    view.stopAnimation()
    exit(0)
  }
}
app.run()
