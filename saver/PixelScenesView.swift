// The macOS screensaver: a thin native shell around the built web app.
//
// The site lives inside this bundle (Contents/Resources/site) and is served to a
// WKWebView through a private `pixel://` URL scheme, so ES modules load the same
// way they do over http, with no server and no network. The page runs in its
// screensaver mode (`?saver`): no controls, no sound, drifting, rotating scenes.
//
// Built and installed by scripts/saver.mjs (npm run saver); the post-commit hook
// rebuilds it so the installed saver follows the last commit.
import ScreenSaver
import WebKit
import os

private let log = Logger(subsystem: "local.pixelscenes.saver", category: "saver")

@objc(PixelScenesView)
final class PixelScenesView: ScreenSaverView, WKNavigationDelegate, WKScriptMessageHandler {
  private var web: WKWebView?
  private var stopObserver: NSObjectProtocol?

  override init?(frame: NSRect, isPreview: Bool) {
    super.init(frame: frame, isPreview: isPreview)
    animationTimeInterval = 1.0 // WebKit drives its own frames; nothing to animate here.
    wantsLayer = true
    layer?.backgroundColor = NSColor(red: 0.10, green: 0.11, blue: 0.17, alpha: 1).cgColor
    // Since macOS 14 the host keeps old instances alive and may never call
    // stopAnimation; it does post this when the screensaver is dismissed.
    if !isPreview {
      stopObserver = DistributedNotificationCenter.default().addObserver(
        forName: NSNotification.Name("com.apple.screensaver.willstop"), object: nil, queue: .main
      ) { [weak self] _ in self?.tearDown() }
    }
  }

  required init?(coder: NSCoder) { super.init(coder: coder) }

  deinit {
    if let o = stopObserver { DistributedNotificationCenter.default().removeObserver(o) }
  }

  override func startAnimation() {
    super.startAnimation()
    if web == nil { load() }
  }

  override func stopAnimation() {
    super.stopAnimation()
    tearDown()
  }

  override var hasConfigureSheet: Bool { false }
  override var configureSheet: NSWindow? { nil }

  private func load() {
    guard let site = Bundle(for: PixelScenesView.self).resourceURL?.appendingPathComponent("site") else {
      log.error("no site folder in the bundle")
      return
    }
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(SiteScheme(root: site), forURLScheme: "pixel")
    config.mediaTypesRequiringUserActionForPlayback = .all
    // Page errors would otherwise just be a black screen: send them to the log
    // (read with: log show --predicate 'subsystem == "local.pixelscenes.saver"' --last 10m).
    let report = """
      const send = (m) => { try { webkit.messageHandlers.log.postMessage(String(m)); } catch {} };
      addEventListener('error', (e) => send('error: ' + e.message + ' @ ' + e.filename + ':' + e.lineno));
      addEventListener('unhandledrejection', (e) => send('rejection: ' + (e.reason && e.reason.stack || e.reason)));
      const warn = console.warn, err = console.error;
      console.warn = (...a) => { send('warn: ' + a.join(' ')); warn(...a); };
      console.error = (...a) => { send('console.error: ' + a.join(' ')); err(...a); };
      """
    config.userContentController.addUserScript(WKUserScript(source: report, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    config.userContentController.add(self, name: "log")

    let w = WKWebView(frame: bounds, configuration: config)
    w.autoresizingMask = [.width, .height]
    w.navigationDelegate = self
    w.setValue(false, forKey: "drawsBackground")
    addSubview(w)
    web = w
    // The thumbnail in System Settings gets a lighter version of the same thing.
    let q = isPreview ? "saver&preview" : "saver"
    w.load(URLRequest(url: URL(string: "pixel://site/index.html?\(q)")!))
    log.info("loading the site (preview: \(self.isPreview))")
  }

  private func tearDown() {
    guard let w = web else { return }
    web = nil
    w.configuration.userContentController.removeScriptMessageHandler(forName: "log")
    w.stopLoading()
    w.loadHTMLString("", baseURL: nil) // stop WebGL and timers now, not whenever we're freed
    w.removeFromSuperview()
    log.info("stopped")
  }

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    log.error("page: \(String(describing: m.body), privacy: .public)")
  }

  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) {
    log.error("navigation failed: \(e.localizedDescription, privacy: .public)")
  }

  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
    log.error("load failed: \(e.localizedDescription, privacy: .public)")
  }

  func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
    log.error("web content process ended; reloading")
    w.reload()
  }
}

/// Serves files from the bundled site folder for pixel://site/<path>.
final class SiteScheme: NSObject, WKURLSchemeHandler {
  let root: URL
  init(root: URL) { self.root = root }

  private static let types: [String: String] = [
    "html": "text/html", "js": "text/javascript", "mjs": "text/javascript", "css": "text/css",
    "json": "application/json", "png": "image/png", "svg": "image/svg+xml", "wasm": "application/wasm",
    "ogg": "audio/ogg", "mp3": "audio/mpeg", "wav": "audio/wav", "woff2": "font/woff2",
  ]

  func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    var path = url.path
    if path.isEmpty || path == "/" { path = "/index.html" }
    let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
    // Only files inside the site folder.
    guard file.path.hasPrefix(root.standardizedFileURL.path), let data = try? Data(contentsOf: file) else {
      log.error("missing: \(path, privacy: .public)")
      task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [:])!)
      task.didFinish()
      return
    }
    let type = Self.types[file.pathExtension.lowercased()] ?? "application/octet-stream"
    let headers = ["Content-Type": type, "Content-Length": String(data.count), "Access-Control-Allow-Origin": "*"]
    task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ w: WKWebView, stop task: WKURLSchemeTask) {}
}
