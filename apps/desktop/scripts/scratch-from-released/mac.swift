// What the test sees and does on a Mac: `probe <flag file>` prints a line of JSON when what is on screen changes (and
// every 5 s), and types a digit twice a second while the flag file exists; the rest is one action each.
import AppKit
import ApplicationServices

let args = CommandLine.arguments
func say(_ s: String) { print(s); fflush(stdout) }

func post(_ key: CGKeyCode, _ flags: CGEventFlags = []) {
  for down in [true, false] {
    let e = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)
    e?.flags = flags
    e?.post(tap: .cghidEventTap)
  }
}

func idle() -> Int {
  Int(CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: CGEventType(rawValue: ~0)!))
}

func attr(_ e: AXUIElement, _ name: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func windows(_ pid: pid_t) -> [AXUIElement] { attr(AXUIElementCreateApplication(pid), "AXWindows") as? [AXUIElement] ?? [] }

func find(_ e: AXUIElement, _ words: String, _ left: inout Int) -> AXUIElement? {
  left -= 1
  if left < 0 { return nil }
  if attr(e, "AXRole") as? String == "AXButton" {
    for name in ["AXTitle", "AXDescription"] where (attr(e, name) as? String)?.trimmingCharacters(in: .whitespaces) == words { return e }
    for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] where attr(c, "AXValue") as? String == words { return e }
  }
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let f = find(c, words, &left) { return f } }
  return nil
}

func json(_ o: Any) -> String { String(data: try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), encoding: .utf8)! }

switch args[1] {
case "probe":
  var last = "", at = 0.0, typed = 0, step = 0
  while true {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
    step += 1
    if step % 2 == 0, FileManager.default.fileExists(atPath: args[2]) { post([29, 18, 19, 20, 21, 23, 22, 26, 28, 25][typed % 10]); typed += 1 }
    let front = NSWorkspace.shared.frontmostApplication
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    var rows: [[String: Any]] = []
    for w in list {
      let layer = w[kCGWindowLayer as String] as? Int ?? 0
      let owner = w[kCGWindowOwnerName as String] as? String ?? "?"
      if ["Window Server", "Dock", "Control Center", "SystemUIServer", "Spotlight", "Wallpaper", "WindowManager"].contains(owner) { continue }
      let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
      rows.append(["owner": owner, "pid": w[kCGWindowOwnerPID as String] ?? 0, "layer": layer,
        "size": "\(b["Width"] ?? 0)x\(b["Height"] ?? 0)", "title": ""])
    }
    let what: [String: Any] = ["front": front?.localizedName ?? "", "frontPid": Int(front?.processIdentifier ?? 0), "windows": rows]
    let now = Date().timeIntervalSince1970, text = json(what)
    if text != last || now - at > 5 {
      last = text; at = now
      say(json(what.merging(["t": Int(now * 1000), "idle": idle(), "typed": typed]) { a, _ in a }))
    }
  }
case "trusted": say("\(AXIsProcessTrusted())")
case "idle": say("\(idle())")
case "text":
  func area(_ e: AXUIElement) -> String? {
    if attr(e, "AXRole") as? String == "AXTextArea" { return attr(e, "AXValue") as? String }
    for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let t = area(c) { return t } }
    return nil
  }
  for w in windows(pid_t(args[2])!) { if let t = area(w) { say(t); break } }
case "touch":
  CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: Double.random(in: 300...600), y: 400), mouseButton: .left)?.post(tap: .cghidEventTap)
case "windows":
  say(json(windows(pid_t(args[2])!).map { ["title": attr($0, "AXTitle") as? String ?? "", "minimized": attr($0, "AXMinimized") as? Bool ?? false] as [String: Any] }))
case "minimize":
  for w in windows(pid_t(args[2])!) { say("\(AXUIElementSetAttributeValue(w, "AXMinimized" as CFString, kCFBooleanTrue).rawValue)") }
case "close":
  for w in windows(pid_t(args[2])!) {
    if let b = attr(w, "AXCloseButton") { say("\(AXUIElementPerformAction(b as! AXUIElement, "AXPress" as CFString).rawValue)") }
  }
case "find":
  for w in windows(pid_t(args[2])!) {
    var left = 6000
    if find(w, args[3], &left) != nil { say("found"); exit(0) }
  }
  say("not found")
case "presslast":
  // Every button with these words, in the page's order.
  func all(_ e: AXUIElement, _ words: String, _ left: inout Int, _ to: inout [AXUIElement]) {
    left -= 1
    if left < 0 { return }
    let kids = attr(e, "AXChildren") as? [AXUIElement] ?? []
    if attr(e, "AXRole") as? String == "AXButton" {
      let said = ["AXTitle", "AXDescription"].map { attr(e, $0) as? String } + kids.map { attr($0, "AXValue") as? String }
      if said.contains(where: { $0?.trimmingCharacters(in: .whitespaces) == words }) { to.append(e); return }
    }
    for c in kids { all(c, words, &left, &to) }
  }
  var found: [AXUIElement] = [], left = 6000
  for w in windows(pid_t(args[2])!) { all(w, args[3], &left, &found) }
  guard let b = found.last else { say("not found"); exit(1) }
  say("pressed \(AXUIElementPerformAction(b, "AXPress" as CFString).rawValue), one of \(found.count)")
case "press":
  for w in windows(pid_t(args[2])!) {
    var left = 6000
    if let b = find(w, args[3], &left) { say("pressed \(AXUIElementPerformAction(b, "AXPress" as CFString).rawValue)"); exit(0) }
  }
  say("not found"); exit(1)
default: exit(2)
}
