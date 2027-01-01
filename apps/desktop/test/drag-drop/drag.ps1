# Drags with the real mouse in the built shell on Windows (.github/workflows/desktop.yml): a row onto a row inside the
# page, then a file, a .env file and a folder from outside it. Synthetic browser events would pass whatever the window
# is set up to do, so nothing here goes through the page.
#
#   powershell -File apps/desktop/test/drag-drop/drag.ps1 <the shell's .exe>
param([Parameter(Mandatory = $true)][string]$Shell)
$ErrorActionPreference = "Stop"

Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public static class Mouse {
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, int dx, int dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref POINT point);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

  static void Move(int x, int y) {
    SetCursorPos(x, y);
    // A move event too: a drag's own loop listens for input, not for the cursor.
    int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
    mouse_event(0x8001, x * 65535 / (w - 1), y * 65535 / (h - 1), 0, UIntPtr.Zero);
  }
  static void Glide(int x1, int y1, int x2, int y2) {
    for (int i = 1; i <= 30; i++) { Move(x1 + (x2 - x1) * i / 30, y1 + (y2 - y1) * i / 30); Thread.Sleep(30); }
    Move(x2 + 2, y2); Thread.Sleep(100); Move(x2, y2); Thread.Sleep(300);
  }
  public static void Drag(int x1, int y1, int x2, int y2) {
    Move(x1, y1); Thread.Sleep(200);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(200);
    Glide(x1, y1, x2, y2);
    mouse_event(4, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(500);
  }
  // A drag that starts in another program, as one from Explorer does: a small window of our own is its source.
  public static string DropFiles(string[] paths, int x, int y) {
    string result = "no drag started";
    Thread ui = new Thread(() => {
      Form form = new Form();
      form.FormBorderStyle = FormBorderStyle.None;
      form.StartPosition = FormStartPosition.Manual;
      form.Bounds = new Rectangle(Screen.PrimaryScreen.WorkingArea.Right - 120, Screen.PrimaryScreen.WorkingArea.Bottom - 120, 100, 100);
      form.BackColor = Color.Orange;
      form.TopMost = true;
      form.ShowInTaskbar = false;
      Thread hand = null;
      form.MouseDown += (s, e) => {
        result = form.DoDragDrop(new DataObject(DataFormats.FileDrop, paths), DragDropEffects.Copy | DragDropEffects.Link).ToString();
        form.Close();
      };
      form.Shown += (s, e) => {
        SetWindowPos(form.Handle, new IntPtr(-1), 0, 0, 0, 0, 0x0013);
        SetForegroundWindow(form.Handle);
        int fx = form.Left + 50, fy = form.Top + 50;
        hand = new Thread(() => {
          Thread.Sleep(500);
          Move(fx, fy); Thread.Sleep(200);
          mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(300);
          Glide(fx, fy, x, y);
          mouse_event(4, 0, 0, 0, UIntPtr.Zero);
          // No window of ours left open, whatever the drag did.
          Thread.Sleep(3000);
          try { form.BeginInvoke(new Action(form.Close)); } catch (InvalidOperationException) { }
        });
        hand.IsBackground = true;
        hand.Start();
      };
      Application.Run(form);
    });
    ui.SetApartmentState(ApartmentState.STA);
    ui.Start();
    ui.Join(20000);
    Thread.Sleep(500);
    return result;
  }
}
"@
[void][Mouse]::SetProcessDPIAware()

$work = Join-Path $env:RUNNER_TEMP "drag-test"
if (-not $env:RUNNER_TEMP) { $work = Join-Path $env:TEMP "drag-test" }
Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$work\a folder" | Out-Null
Set-Content -NoNewline "$work\picture.txt" "a file from outside"
Set-Content -NoNewline "$work\.env" "ANSWER=42"
Set-Content -NoNewline "$env:USERPROFILE\drag-profile.txt" "a file from outside"
$env:DRAG_LOG = "$work\page.log"
$env:INSPA_DESKTOP_CLI = Join-Path $PSScriptRoot "launcher.mjs"

function Events($name) {
  if (-not (Test-Path $env:DRAG_LOG)) { return @() }
  return @(Get-Content $env:DRAG_LOG | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $_.event -eq $name })
}
function WaitFor($name, $count, $seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    if (@(Events $name).Count -ge $count) { return $true }
    Start-Sleep -Milliseconds 200
  }
  return $false
}

$app = Start-Process -FilePath $Shell -PassThru -RedirectStandardError "$work\shell.log" -RedirectStandardOutput "$work\shell.out"
$failed = @()
try {
  if (-not (WaitFor "ready" 1 120)) { throw "the page never loaded" }
  $ready = @(Events "ready")[0]
  $app.Refresh()
  $window = $app.MainWindowHandle
  if ($window -eq [IntPtr]::Zero) { throw "the shell has no window" }
  # Top left and in front, its size unchanged. Not topmost: the drag's source window has to show over it.
  [void][Mouse]::SetWindowPos($window, [IntPtr]::Zero, 0, 0, 0, 0, 0x0001)
  [void][Mouse]::SetForegroundWindow($window)
  Start-Sleep -Seconds 2
  $origin = New-Object Mouse+POINT
  [void][Mouse]::ClientToScreen($window, [ref]$origin)
  function At($p) { return @([int]($origin.X + $p.x * $ready.scale), [int]($origin.Y + $p.y * $ready.scale)) }

  $a = At $ready.first
  $b = At $ready.second
  [Mouse]::Drag($a[0], $a[1], $b[0], $b[1])
  if (-not (WaitFor "reorder" 1 5)) { $failed += "a row dragged onto a row was not dropped" }
  elseif (@(Events "reorder")[0].from -ne "first") { $failed += "the dropped row lost what it carried" }

  $zone = At $ready.files
  $drops = 0
  foreach ($case in @(
      @{ what = "a file"; path = "$work\picture.txt"; name = "picture.txt"; text = "a file from outside" },
      @{ what = "a .env file"; path = "$work\.env"; name = ".env"; text = "ANSWER=42" },
      @{ what = "a folder"; path = "$work\a folder"; folder = "a folder" },
      @{ what = "a file in the profile"; path = "$env:USERPROFILE\drag-profile.txt"; name = "drag-profile.txt"; text = "a file from outside" })) {
    Write-Host "dropping $($case.path), there: $(Test-Path -LiteralPath $case.path)"
    $effect = [Mouse]::DropFiles([string[]]@($case.path), $zone[0], $zone[1])
    if (-not (WaitFor "files" ($drops + 1) 5)) { $failed += "$($case.what) from outside never reached the page (the drag ended with: $effect)"; continue }
    $got = @(Events "files")[$drops]
    $drops++
    if ($case.folder) {
      if (@($got.folders) -notcontains $case.folder) { $failed += "a folder did not arrive as a folder" }
    } elseif (@($got.files)[0].name -ne $case.name -or @($got.files)[0].text -ne $case.text) {
      $failed += "$($case.what) arrived without its name or contents"
    }
  }
} finally {
  Write-Host "--- what the page saw"
  if (Test-Path $env:DRAG_LOG) { Get-Content $env:DRAG_LOG }
  Write-Host "--- what the shell said"
  Get-Content "$work\shell.log" -ErrorAction SilentlyContinue | Select-Object -Last 30
  Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue
}
if ($failed.Count) {
  $failed | ForEach-Object { Write-Host "::error::$_" }
  exit 1
}
Write-Host "Dragging works: a row onto a row, a file, a .env file and a folder from outside."
