// What the ring's test sees and does on a Mac. `probe`: a line of JSON whenever what is on screen changes, looked at 20
// times a second, and at least every 5 s. `serve`: one action a line on stdin, one line of answer each. `float`: a
// window of its own above all others for some seconds.
import AppKit
import ApplicationServices

let args = CommandLine.arguments
func say(_ s: String) { print(s); fflush(stdout) }
func json(_ o: Any) -> String { String(data: try! JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), encoding: .utf8)! }

func key(_ code: CGKeyCode, _ down: Bool, again: Bool = false) {
  let e = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
  if again { e?.setIntegerValueField(.keyboardEventAutorepeat, value: 1) }
  e?.post(tap: .cghidEventTap)
}

func attr(_ e: AXUIElement, _ name: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func windows(_ pid: String) -> [AXUIElement] { attr(AXUIElementCreateApplication(pid_t(pid)!), "AXWindows") as? [AXUIElement] ?? [] }
func area(_ e: AXUIElement) -> String? {
  if attr(e, "AXRole") as? String == "AXTextArea" { return attr(e, "AXValue") as? String }
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let t = area(c) { return t } }
  return nil
}
func button(_ e: AXUIElement, _ words: String, _ left: inout Int) -> AXUIElement? {
  left -= 1
  if left < 0 { return nil }
  if attr(e, "AXRole") as? String == "AXButton" {
    for name in ["AXTitle", "AXDescription"] where (attr(e, name) as? String)?.trimmingCharacters(in: .whitespaces) == words { return e }
  }
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let f = button(c, words, &left) { return f } }
  return nil
}

func mouse(_ type: CGEventType, _ at: CGPoint) {
  let e = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)
  e?.setIntegerValueField(.mouseEventClickState, value: type == .mouseMoved ? 0 : 1)
  e?.post(tap: .cghidEventTap)
}

// The typing: a digit every 100 ms, 0 to 9 over and over, or one key held down.
let digits: [CGKeyCode] = [29, 18, 19, 20, 21, 23, 22, 26, 28, 25]
let lock = NSLock()
var typing = false, typed = 0, holding = false, held = 0
func typist() {
  while true {
    usleep(typing ? 100_000 : 20_000)
    lock.lock()
    if typing { key(digits[typed % 10], true); key(digits[typed % 10], false); typed += 1 }
    lock.unlock()
  }
}
func holder() {
  while true {
    usleep(40_000)
    lock.lock()
    if holding { key(digits[5], true, again: held > 0); held += 1 }
    lock.unlock()
  }
}

func find(_ e: AXUIElement, _ depth: Int, _ name: String) -> AXUIElement? {
  let title = attr(e, "AXTitle") as? String ?? "", about = attr(e, "AXDescription") as? String ?? ""
  if attr(e, "AXRole") as? String == "AXButton", "\(title)|\(about)".lowercased().contains(name) { return e }
  if depth == 0 { return nil }
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let f = find(c, depth - 1, name) { return f } }
  return nil
}
/// Presses a button of Mission Control ("add desktop", "desktop 2"); one of a desktop closes it.
func missionControl(_ name: String) -> String {
  mouse(.mouseMoved, CGPoint(x: 500, y: 20))
  sleep(1)
  guard let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first,
    let b = find(AXUIElementCreateApplication(dock.processIdentifier), 8, name) else { return "no \(name)" }
  return "\(name) \(AXUIElementPerformAction(b, "AXPress" as CFString).rawValue)"
}

func frame(_ e: AXUIElement) -> [Int] {
  var at = CGPoint.zero, size = CGSize.zero
  if let p = attr(e, "AXPosition") { AXValueGetValue(p as! AXValue, .cgPoint, &at) }
  if let s = attr(e, "AXSize") { AXValueGetValue(s as! AXValue, .cgSize, &size) }
  return [Int(at.x), Int(at.y), Int(size.width), Int(size.height)]
}
func actions(_ e: AXUIElement) -> [String] {
  var names: CFArray?
  return AXUIElementCopyActionNames(e, &names) == .success ? (names as? [String] ?? []) : []
}
/// Everything an app shows to accessibility, one row an element.
func dump(_ e: AXUIElement, _ depth: Int, _ left: inout Int, _ rows: inout [[String: Any]]) {
  left -= 1
  if left < 0 || depth > 40 { return }
  var row: [String: Any] = ["depth": depth, "frame": frame(e)]
  for (k, name) in [("role", "AXRole"), ("sub", "AXSubrole"), ("title", "AXTitle"), ("about", "AXDescription"), ("value", "AXValue"), ("id", "AXIdentifier")] {
    if let v = attr(e, name) as? String, !v.isEmpty { row[k] = v }
  }
  let can = actions(e)
  if !can.isEmpty { row["can"] = can }
  rows.append(row)
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { dump(c, depth + 1, &left, &rows) }
}
/// The first element, from the inside out, with these words in it that can do an action with these.
func doer(_ e: AXUIElement, _ words: String, _ action: String, _ depth: Int = 0) -> (AXUIElement, String)? {
  if depth > 40 { return nil }
  for c in attr(e, "AXChildren") as? [AXUIElement] ?? [] { if let f = doer(c, words, action, depth + 1) { return f } }
  let said = ["AXTitle", "AXDescription", "AXValue"].compactMap { attr(e, $0) as? String }.joined(separator: " | ")
  if said.contains(words), let a = actions(e).first(where: { $0.contains(action) }) { return (e, a) }
  return nil
}

func act(_ a: [String]) -> String {
  switch a[0] {
  case "dump":
    var rows: [[String: Any]] = [], left = 3000
    for w in windows(a[1]) { dump(w, 0, &left, &rows) }
    return json(rows)
  case "hide": return "\(AXUIElementSetAttributeValue(AXUIElementCreateApplication(pid_t(a[1])!), "AXHidden" as CFString, kCFBooleanTrue).rawValue)"
  case "do":
    let rest = a[2...].joined(separator: " ").components(separatedBy: " :: ")
    for w in windows(a[1]) { if let (e, name) = doer(w, rest[0], rest[1]) { return "\(name.replacingOccurrences(of: "\n", with: " ")) \(AXUIElementPerformAction(e, name as CFString).rawValue)" } }
    return "not found"
  case "type":
    lock.lock(); typing = a[1] == "on"; let n = typed; lock.unlock()
    return "\(n)"
  case "hold":
    lock.lock()
    let was = holding
    holding = a[1] == "on"
    if holding { held = 0 } else if was { key(digits[5], false) }
    let n = held
    lock.unlock()
    return "\(n)"
  case "text": return json(windows(a[1]).compactMap { area($0) })
  case "states": return json(windows(a[1]).map { attr($0, "AXMinimized") as? Bool ?? false })
  case "place":
    var at = CGPoint(x: Double(a[2])!, y: Double(a[3])!), size = CGSize(width: Double(a[4])!, height: Double(a[5])!)
    return "\(windows(a[1]).map { w in [AXUIElementSetAttributeValue(w, "AXPosition" as CFString, AXValueCreate(.cgPoint, &at)!).rawValue, AXUIElementSetAttributeValue(w, "AXSize" as CFString, AXValueCreate(.cgSize, &size)!).rawValue] })"
  case "minimize": return "\(windows(a[1]).map { AXUIElementSetAttributeValue($0, "AXMinimized" as CFString, kCFBooleanTrue).rawValue })"
  case "close": return "\(windows(a[1]).map { w in attr(w, "AXCloseButton").map { AXUIElementPerformAction($0 as! AXUIElement, "AXPress" as CFString).rawValue } ?? -1 })"
  case "full": return "\(windows(a[1]).map { AXUIElementSetAttributeValue($0, "AXFullScreen" as CFString, a[2] == "on" ? kCFBooleanTrue : kCFBooleanFalse).rawValue })"
  case "press":
    for w in windows(a[1]) {
      var left = 6000
      if let b = button(w, a[2...].joined(separator: " "), &left) { return "pressed \(AXUIElementPerformAction(b, "AXPress" as CFString).rawValue)" }
    }
    return "not found"
  case "key": key(CGKeyCode(a[1])!, true); usleep(30_000); key(CGKeyCode(a[1])!, false); return "ok"
  case "mission": return missionControl(a[1...].joined(separator: " "))
  case "move": mouse(.mouseMoved, CGPoint(x: Double(a[1])!, y: Double(a[2])!)); return "ok"
  case "click":
    let at = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
    mouse(.mouseMoved, at); usleep(30_000)
    mouse(.leftMouseDown, at); usleep(40_000); mouse(.leftMouseUp, at)
    return "\(Int(Date().timeIntervalSince1970 * 1000))"
  default: return "no such action"
  }
}

switch args[1] {
case "probe":
  var last = "", at = 0.0
  while true {
    RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05))
    let front = NSWorkspace.shared.frontmostApplication
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    var rows: [[String: Any]] = []
    for w in list {
      let owner = w[kCGWindowOwnerName as String] as? String ?? "?"
      if ["Window Server", "Dock", "Control Center", "Control Centre", "SystemUIServer", "Spotlight", "Wallpaper", "WindowManager"].contains(owner) { continue }
      let b = w[kCGWindowBounds as String] as? [String: Double] ?? [:], layer = w[kCGWindowLayer as String] as? Int ?? 0
      if layer < 0 { continue }
      rows.append(["owner": owner, "pid": w[kCGWindowOwnerPID as String] ?? 0, "id": w[kCGWindowNumber as String] ?? 0,
        "layer": layer, "top": layer > 0, "x": b["X"] ?? 0, "y": b["Y"] ?? 0, "w": b["Width"] ?? 0, "h": b["Height"] ?? 0])
    }
    let what: [String: Any] = ["front": front?.localizedName ?? "", "frontPid": Int(front?.processIdentifier ?? 0), "windows": rows]
    let now = Date().timeIntervalSince1970, text = json(what)
    if text != last || now - at > 5 {
      last = text; at = now
      say(json(what.merging(["t": Int(now * 1000)]) { a, _ in a }))
    }
  }
case "serve":
  Thread.detachNewThread(typist)
  Thread.detachNewThread(holder)
  while let line = readLine() { say("= " + act(line.split(separator: " ").map(String.init))) }
case "trusted": say("\(AXIsProcessTrusted())")
// A small program of its own with a minimized window, which comes in front as the app's does while another app is in
// full screen: `joins` as the app does it, `plain` without joining every desktop, `still` with no animation of its own.
case "little":
  let app = NSApplication.shared
  app.setActivationPolicy(.regular)
  let w = NSWindow(contentRect: NSRect(x: 200, y: 150, width: 600, height: 420), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
  w.isReleasedWhenClosed = false
  w.backgroundColor = .systemOrange
  if args[2] == "still" { w.animationBehavior = .none }
  func at(_ s: Double, _ what: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: what) }
  func told(_ s: String) { say("\(s): full screen by the system's word \(app.currentSystemPresentationOptions.contains(.fullScreen)), on this desktop \(w.isOnActiveSpace), minimized \(w.isMiniaturized)") }
  at(0.5) { w.orderFrontRegardless() }
  at(1.5) { w.miniaturize(nil) }
  at(4) { told("ready") }
  at(14) {
    told("before")
    let desktops = w.collectionBehavior
    if args[2] != "plain" { w.collectionBehavior = desktops.union(.canJoinAllSpaces) }
    w.orderFrontRegardless()
    w.collectionBehavior = desktops
    told("now")
  }
  at(16) { told("later") }
  at(17) { told("end"); w.miniaturize(nil) }
  at(20) { exit(0) }
  app.run()
case "float":
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  let w = NSPanel(contentRect: NSRect(x: 100, y: 100, width: 300, height: 200), styleMask: [.titled, .nonactivatingPanel], backing: .buffered, defer: false)
  w.level = .floating
  w.orderFrontRegardless()
  DispatchQueue.main.asyncAfter(deadline: .now() + Double(args[2])!) { exit(0) }
  app.run()
default: exit(2)
}
