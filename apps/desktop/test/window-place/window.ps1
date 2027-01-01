# One thing done to the shell's window from outside, as a person would, for run.mjs. Prints the window as JSON.
param([int]$ProcessId, [string]$Do, [int]$X, [int]$Y, [int]$W, [int]$H)
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
}
"@
Add-Type -AssemblyName System.Windows.Forms
[void][Win]::SetProcessDPIAware()
$app = Get-Process -Id $ProcessId
$window = $app.MainWindowHandle
if ($window -eq [IntPtr]::Zero) { throw "the shell has no window yet" }
if ($Do -eq "set") { [void][Win]::SetWindowPos($window, [IntPtr]::Zero, $X, $Y, $W, $H, 0x0004) }
if ($Do -eq "zoom") { [void][Win]::ShowWindow($window, $(if ([Win]::IsZoomed($window)) { 9 } else { 3 })) }
if ($Do -eq "quit") { [void]$app.CloseMainWindow(); exit 0 }
Start-Sleep -Milliseconds 800
$r = New-Object Win+RECT
[void][Win]::GetWindowRect($window, [ref]$r)
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
@{ x = $r.Left; y = $r.Top; w = $r.Right - $r.Left; h = $r.Bottom - $r.Top; zoomed = [Win]::IsZoomed($window); screen = @{ x = $screen.X; y = $screen.Y; w = $screen.Width; h = $screen.Height } } | ConvertTo-Json -Compress
