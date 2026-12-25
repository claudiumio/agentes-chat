# What the test sees and does on Windows, as mac.swift on a Mac.
param([string]$Do, [string]$A, [string]$B, [string]$C)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class W {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr x);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref L l);
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint t, ref G g);
  [StructLayout(LayoutKind.Sequential)] struct G { public uint cb, flags; public IntPtr a, b, c, d, e, f; public R r; }
  public static bool InMenu(IntPtr h) { uint p; var g = new G(); g.cb = (uint)Marshal.SizeOf(typeof(G)); return GetGUIThreadInfo(GetWindowThreadProcessId(h, out p), ref g) && (g.flags & 4) != 0; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  [StructLayout(LayoutKind.Sequential)] struct L { public uint cb; public uint t; }
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int x, y; }
  public class Win { public long h; public uint pid; public string title, cls, size; public bool min; }
  public static uint Idle() { var l = new L(); l.cb = 8; GetLastInputInfo(ref l); return (GetTickCount() - l.t) / 1000; }
  public static void Key(byte k) { keybd_event(k, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 2, UIntPtr.Zero); }
  public static List<Win> All() {
    var all = new List<Win>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      R r; GetWindowRect(h, out r);
      if (r.r - r.l <= 1 || r.b - r.t <= 1) return true;
      var t = new StringBuilder(200); GetWindowTextW(h, t, 200);
      var c = new StringBuilder(200); GetClassNameW(h, c, 200);
      uint pid; GetWindowThreadProcessId(h, out pid);
      all.Add(new Win { h = h.ToInt64(), pid = pid, title = t.ToString(), cls = c.ToString(), min = IsIconic(h), size = (r.r - r.l) + "x" + (r.b - r.t) });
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
function Ours([uint32]$id) { [W]::All() | Where-Object { $_.pid -eq $id -and $_.size -ne '16x16' } }
switch ($Do) {
  'probe' {
    $last = ''; $at = 0; $typed = 0; $step = 0
    while ($true) {
      Start-Sleep -Milliseconds 250
      $step++
      if ($step % 2 -eq 0 -and (Test-Path $A)) { [W]::Key([byte](0x30 + $typed % 10)); $typed++ }
      $f = [uint32]0; $h = [W]::GetForegroundWindow(); [void][W]::GetWindowThreadProcessId($h, [ref]$f)
      $rows = @([W]::All() | ForEach-Object { [ordered]@{ owner = (Name $_.pid); pid = $_.pid; layer = 0; size = $_.size; title = "$($_.title) [$($_.cls)]"; min = $_.min } })
      $what = [ordered]@{ front = $(if ($f) { Name $f } else { '' }); frontPid = $f; windows = $rows }
      $text = ConvertTo-Json $what -Compress -Depth 5
      $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      if ($text -ne $last -or $now - $at -gt 5000) {
        $last = $text; $at = $now
        $what.t = $now; $what.idle = [W]::Idle(); $what.typed = $typed
        [Console]::Out.WriteLine((ConvertTo-Json $what -Compress -Depth 5)); [Console]::Out.Flush()
      }
    }
  }
  'idle' { [W]::Idle() }
  'save' { [W]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero); [W]::Key(0x53); [W]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero) }
  'touch' { [W]::mouse_event(1, 7, 3, 0, [UIntPtr]::Zero) }
  'minimize' { Ours $A | ForEach-Object { [W]::PostMessageW([IntPtr]$_.h, 0x112, [IntPtr]0xF020, [IntPtr]0) } }
  'close' { Ours $A | ForEach-Object { [W]::PostMessageW([IntPtr]$_.h, 0x10, [IntPtr]0, [IntPtr]0) } }
  'alt' { [W]::keybd_event(0x12, 0x38, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [W]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero) }
  'altspace' { [W]::keybd_event(0x12, 0x38, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 50; [W]::Key(0x20); Start-Sleep -Milliseconds 50; [W]::keybd_event(0x12, 0x38, 2, [UIntPtr]::Zero) }
  'menu' { $w = Ours $A | Where-Object { $_.cls -ne '#32768' } | Select-Object -First 1; "$([W]::InMenu([IntPtr]$w.h))" }
  'esc' { [W]::Key(0x1B) }
  'press' {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $w = Ours $A | Select-Object -First 1
    $root = [Windows.Automation.AutomationElement]::FromHandle([IntPtr]$w.h)
    $named = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty, $B)
    $e = $root.FindFirst([Windows.Automation.TreeScope]::Descendants, $named)
    if (-not $e) { 'not found'; exit 1 }
    $r = $e.Current.BoundingRectangle
    [void][W]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 200
    [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    "pressed at $([int]$r.X),$([int]$r.Y)"
  }
  'click' {
    $w = Ours $A | Select-Object -First 1
    $p = New-Object W+P; $p.x = [int]$B; $p.y = [int]$C
    [void][W]::ClientToScreen([IntPtr]$w.h, [ref]$p)
    [void][W]::SetCursorPos($p.x, $p.y); Start-Sleep -Milliseconds 200
    [W]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [W]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    "clicked $($p.x),$($p.y)"
  }
  'shot' {
    $s = [Windows.Forms.SystemInformation]::VirtualScreen
    $picture = New-Object Drawing.Bitmap $s.Width, $s.Height
    $g = [Drawing.Graphics]::FromImage($picture); $g.CopyFromScreen($s.Location, [Drawing.Point]::Empty, $s.Size); $picture.Save($A)
  }
  'hour' {
    $utc = [DateTime]::UtcNow
    $z = Get-TimeZone -ListAvailable | Where-Object { $l = [TimeZoneInfo]::ConvertTimeFromUtc($utc, $_); $l.Hour -eq [int]$A -and $l.Minute -eq $utc.Minute } | Select-Object -First 1
    Set-TimeZone -Id $z.Id; "$($z.Id): $(Get-Date -Format HH:mm)"
  }
}
