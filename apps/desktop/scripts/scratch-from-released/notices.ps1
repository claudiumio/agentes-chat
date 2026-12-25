# What the ring's test sees and does on Windows, as mac.swift on a Mac. `full`: a window of its own over the whole screen.
param([string]$Do)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class W {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr h, uint m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr h, int i);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr x);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SystemParametersInfoW(uint a, uint p, out uint v, uint f);
  [DllImport("user32.dll", EntryPoint="SystemParametersInfoW")] public static extern bool SetSystemParameter(uint a, uint p, IntPtr v, uint f);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  [DllImport("ntdll.dll")] static extern int NtUpdateWnfStateData(ref ulong name, byte[] data, int n, IntPtr type, IntPtr scope, uint match, uint check);
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] struct P { public int x, y; }
  public class Win { public long id; public uint pid; public string title, cls; public bool min, top; public int x, y, w, h; }

  // The digits, one every 100 ms, 0 to 9 over and over, or one key held down.
  static readonly object Lock = new object();
  static bool typing, holding; static int typed, held; static bool begun;
  static void Begin() {
    if (begun) return; begun = true;
    var t = new Thread(() => { while (true) { Thread.Sleep(typing ? 100 : 20); lock (Lock) if (typing) { Key((byte)(0x30 + typed % 10)); typed++; } } }); t.IsBackground = true; t.Start();
    var u = new Thread(() => { while (true) { Thread.Sleep(33); lock (Lock) if (holding) { keybd_event(0x35, 0, 0, UIntPtr.Zero); held++; } } }); u.IsBackground = true; u.Start();
  }
  public static int Type(bool on) { Begin(); lock (Lock) { typing = on; return typed; } }
  public static int Hold(bool on) { Begin(); lock (Lock) { if (on) held = 0; else if (holding) keybd_event(0x35, 0, 2, UIntPtr.Zero); holding = on; return held; } }
  public static void Key(byte k) { keybd_event(k, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 2, UIntPtr.Zero); }
  public static void Down(byte k, bool down) { keybd_event(k, 0, down ? 0u : 2u, UIntPtr.Zero); }
  public static long Click(int x, int y) {
    SetCursorPos(x, y); Thread.Sleep(30);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(40); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
  }
  /// 5: accepts notifications, 2: a full-screen app, 6: the first hour of a new user's.
  public static int State() { int s; SHQueryUserNotificationState(out s); return s; }
  public static uint LockMs() { uint v; SystemParametersInfoW(0x2000, 0, out v, 0); return v; }
  public static int Quiet(byte profile) { ulong name = 0xD83063EA3BF1C75; return NtUpdateWnfStateData(ref name, new byte[] { profile, 0, 0, 0 }, 4, IntPtr.Zero, IntPtr.Zero, 0, 0); }
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowExW(IntPtr p, IntPtr after, string cls, string title);
  public static string About(IntPtr h) {
    var t = new StringBuilder(200); GetWindowTextW(h, t, 200); R r; GetWindowRect(h, out r); int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4);
    return "'" + t + "' " + r.l + "," + r.t + " " + (r.r - r.l) + "x" + (r.b - r.t) + " visible " + IsWindowVisible(h) + " cloaked " + cloaked;
  }
  public static string Text(IntPtr h) {
    string found = null;
    EnumChildWindows(h, (c, l) => {
      var n = new StringBuilder(200); GetClassNameW(c, n, 200);
      if (n.ToString().IndexOf("edit", StringComparison.OrdinalIgnoreCase) < 0) return true;
      var t = new StringBuilder(200000); SendMessageW(c, 0xD, (IntPtr)200000, t); found = t.ToString(); return false;
    }, IntPtr.Zero);
    return found;
  }
  /// Front to back.
  public static List<Win> All() {
    var all = new List<Win>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      R r; GetWindowRect(h, out r); P p = new P(); ClientToScreen(h, ref p);
      if (r.r - r.l <= 20 || r.b - r.t <= 20) return true;
      var t = new StringBuilder(200); GetWindowTextW(h, t, 200);
      var c = new StringBuilder(200); GetClassNameW(h, c, 200);
      uint pid; GetWindowThreadProcessId(h, out pid);
      all.Add(new Win { id = h.ToInt64(), pid = pid, title = t.ToString(), cls = c.ToString(), min = IsIconic(h), top = (GetWindowLongW(h, -20) & 8) != 0, x = p.x, y = p.y, w = r.r - r.l, h = r.b - r.t });
      return true;
    }, IntPtr.Zero);
    return all;
  }
}
'@
[void][W]::SetProcessDPIAware()
$names = @{}
function Name([uint32]$id) {
  if (-not $names.ContainsKey($id)) { $names[$id] = try { [Diagnostics.Process]::GetProcessById($id).ProcessName } catch { '?' } }
  $names[$id]
}
# Windows' own word on Do Not Disturb, as the app asks it.
function Mode { try { [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]; "$([Windows.UI.Notifications.ToastNotificationManager]::GetDefault().NotificationMode)" } catch { "unknown: $($_.Exception.Message)" } }
function Shot([string]$to) {
  $s = [Windows.Forms.SystemInformation]::VirtualScreen
  $picture = New-Object Drawing.Bitmap $s.Width, $s.Height
  $g = [Drawing.Graphics]::FromImage($picture); $g.CopyFromScreen($s.Location, [Drawing.Point]::Empty, $s.Size); $picture.Save($to); $g.Dispose(); $picture.Dispose()
}
# The switch in Settings, as a person turns it.
function Dnd([bool]$on) {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Start-Process 'ms-settings:notifications'
  $said = 'no switch found'
  $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty, 'Do not disturb')
  foreach ($i in 1..30) {
    Start-Sleep -Milliseconds 500
    foreach ($e in [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Descendants, $named)) {
      $t = $null
      if ($e.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$t)) {
        $was = $t.Current.ToggleState
        if (($was -eq 'On') -ne $on) { $t.Toggle(); Start-Sleep -Milliseconds 700 }
        $said = "was $was, is $($t.Current.ToggleState)"; break
      }
    }
    if ($said -ne 'no switch found') { break }
  }
  $said
}
# The notifications on screen: Windows' own window for them, and what is written in it.
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Toasts {
  $found = @(foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)) {
    if ($w.Current.Name -notmatch '^New notification') { continue }
    $each = @($w.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition))
    $r = $w.Current.BoundingRectangle
    if ($r.IsEmpty -or $r.Width -lt 50) { continue }
    [ordered]@{ text = (@($w.Current.Name) + @($each | ForEach-Object { $_.Current.Name }) | Where-Object { $_ } | Select-Object -Unique) -join ' | '; frame = @([int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height) }
  })
  if ($found.Count) { ConvertTo-Json $found -Compress -Depth 4 | ForEach-Object { if ($_.StartsWith('[')) { $_ } else { "[$_]" } } } else { '[]' }
}
# What Windows keeps of the app's in its notification centre.
function Kept([string]$app) {
  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  $all = @([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($app))
  "$($all.Count): $(($all | ForEach-Object { ($_.Content.GetElementsByTagName('text') | ForEach-Object { $_.InnerText }) -join ', ' }) -join ' / ')"
}
switch ($Do) {
  'probe' {
    $last = ''; $at = 0
    while ($true) {
      Start-Sleep -Milliseconds 30
      $f = [uint32]0; $h = [W]::GetForegroundWindow(); [void][W]::GetWindowThreadProcessId($h, [ref]$f)
      $rows = @(foreach ($w in [W]::All()) { [ordered]@{ owner = (Name $w.pid); pid = $w.pid; id = $w.id; cls = $w.cls; top = $w.top; min = $w.min; x = $w.x; y = $w.y; w = $w.w; h = $w.h } })
      $what = [ordered]@{ front = $(if ($f) { Name $f } else { '' }); frontPid = $f; frontId = $h.ToInt64(); windows = $rows }
      $text = ConvertTo-Json $what -Compress -Depth 5
      $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      if ($text -ne $last -or $now - $at -gt 5000) {
        $last = $text; $at = $now; $what.t = $now
        [Console]::Out.WriteLine((ConvertTo-Json $what -Compress -Depth 5)); [Console]::Out.Flush()
      }
    }
  }
  'serve' {
    while ($null -ne ($line = [Console]::In.ReadLine())) {
      $said = $line.Trim().Split(' ')
      $h = if ($said.Count -gt 1 -and $said[1] -match '^\d+$') { [IntPtr][long]$said[1] } else { [IntPtr]::Zero }
      $r = try {
        switch ($said[0]) {
          'type' { [W]::Type($said[1] -eq 'on') }
          'hold' { [W]::Hold($said[1] -eq 'on') }
          'text' { ConvertTo-Json @("$([W]::Text($h))") -Compress }
          'minimize' { [W]::PostMessageW($h, 0x112, [IntPtr]0xF020, [IntPtr]0) }
          'close' { [W]::PostMessageW($h, 0x10, [IntPtr]0, [IntPtr]0) }
          'front' {
            $tried = [W]::SetForegroundWindow($h); Start-Sleep -Milliseconds 150
            if ([W]::GetForegroundWindow() -ne $h) { [W]::SwitchToThisWindow($h, $true); Start-Sleep -Milliseconds 300 }
            "$tried $([W]::GetForegroundWindow() -eq $h)"
          }
          'top' { [W]::SetWindowPos($h, [IntPtr]$(if ($said[2] -eq 'on') { -1 } else { -2 }), 0, 0, 0, 0, 0x13) }
          'key' { [W]::Key([byte][int]$said[1]); 'ok' }
          'alt' { [W]::Down(0x12, $true); Start-Sleep -Milliseconds 60; [W]::Down(0x12, $false); 'ok' }
          'move' { [W]::SetCursorPos([int]$said[1], [int]$said[2]) }
          'click' { [W]::Click([int]$said[1], [int]$said[2]) }
          'shot' { Shot $said[1]; 'ok' }
          'toasts' { Toasts }
          'tops' {
            $f = [uint32]0
            $all = @([Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { "$($_.Current.Name) [$($_.Current.ClassName)] $(Name $_.Current.ProcessId) $($_.Current.BoundingRectangle)" })
            $core = @(); $h = [IntPtr]::Zero
            while (($h = [W]::FindWindowExW([IntPtr]::Zero, $h, 'Windows.UI.Core.CoreWindow', $null)) -ne [IntPtr]::Zero) { [void][W]::GetWindowThreadProcessId($h, [ref]$f); $core += "$h $(Name $f) $([W]::About($h))" }
            "$($all -join '; ') || core: $($core -join '; ')"
          }
          'history' { Kept $said[1] }
          'mode' { "state $([W]::State()), mode $(Mode), lock $([W]::LockMs()) ms" }
          'lock' { "$([W]::SetSystemParameter(0x2001, 0, [IntPtr]200000, 2)) $([W]::LockMs()) ms" }
          # The first hour of a new user on this computer, in which Windows holds notifications back.
          'since' {
            $k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\TrayNotify'
            $had = (Get-ItemProperty $k -ErrorAction SilentlyContinue).PSObject.Properties | Where-Object { $_.Name -match 'Time' } | ForEach-Object { "$($_.Name)=$($_.Value)" }
            Set-ItemProperty $k UserStartTime ([BitConverter]::GetBytes([DateTime]::UtcNow.AddHours(-3).ToFileTimeUtc())) -Type Binary
            "had $had"
          }
          'clock' { Set-Date ([DateTime]::Now.AddHours([int]$said[1])) | Out-Null; "$(Get-Date -Format HH:mm)" }
          'dnd' { Dnd ($said[1] -eq 'on') }
          'quiet' { "$([W]::Quiet([byte][int]$said[1]))" }
          default { 'no such action' }
        }
      } catch { "error: $($_.Exception.Message)" }
      [Console]::Out.WriteLine("= $r"); [Console]::Out.Flush()
    }
  }
  'full' {
    $f = New-Object Windows.Forms.Form
    $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.Text = 'A film'
    $f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $f.BackColor = 'Black'
    $t = New-Object Windows.Forms.TextBox
    $t.Multiline = $true; $t.Bounds = New-Object Drawing.Rectangle 60, 60, 700, 300
    $f.Controls.Add($t); $f.Add_Shown({ $f.Activate(); [void]$t.Focus() })
    [Windows.Forms.Application]::Run($f)
  }
}
