param(
  [string]$StateFile = ""
)

$ErrorActionPreference = "SilentlyContinue"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\TFT_Tryhard_Hub_HUD_Helper", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

$code = @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class TftHudWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll")]
    public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

    [DllImport("user32.dll")]
    public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);

    [DllImport("user32.dll")]
    public static extern bool UnregisterHotKey(IntPtr hWnd, int id);

    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_LAYERED = 0x80000;
    public const uint LWA_ALPHA = 0x2;

    public const uint SWP_NOMOVE = 0x0002;
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOACTIVATE = 0x0010;
    public const uint SWP_SHOWWINDOW = 0x0040;

    public const int SW_HIDE = 0;
    public const int SW_SHOWNOACTIVATE = 4;
    public const int WM_HOTKEY = 0x0312;
    public const uint VK_F8 = 0x77;

    public static IntPtr FindHudWindow() {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
            int len = GetWindowTextLength(hWnd);
            if (len <= 0) return true;
            StringBuilder sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString();
            if (title.Contains("Mini HUD") && (title.Contains("TFT FLEX") || title.Contains("TFT Tryhard Hub"))) {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static void ApplyHudStyle(IntPtr hWnd, byte alpha, bool topMost) {
        int ex = GetWindowLong(hWnd, GWL_EXSTYLE);
        if ((ex & WS_EX_LAYERED) == 0) {
            SetWindowLong(hWnd, GWL_EXSTYLE, ex | WS_EX_LAYERED);
        }
        SetLayeredWindowAttributes(hWnd, 0, alpha, LWA_ALPHA);
        SetWindowPos(
            hWnd,
            topMost ? HWND_TOPMOST : HWND_NOTOPMOST,
            0, 0, 0, 0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE
        );
    }
}
'@

Add-Type -TypeDefinition $code

$targetHwnd = [IntPtr]::Zero
for ($i = 0; $i -lt 60; $i++) {
  $targetHwnd = [TftHudWin32]::FindHudWindow()
  if ($targetHwnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 250
}

if ($targetHwnd -eq [IntPtr]::Zero) {
  exit 0
}

# Dock cleanly on right edge of primary working area
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$hudWidth = [Math]::Min(472, [Math]::Max(380, [int]($wa.Width * 0.32)))
$hudHeight = [Math]::Min(860, [Math]::Max(520, $wa.Height - 28))
$hudX = $wa.Right - $hudWidth - 10
$hudY = $wa.Top + 14

[TftHudWin32]::SetWindowPos($targetHwnd, [TftHudWin32]::HWND_TOPMOST, $hudX, $hudY, $hudWidth, $hudHeight, [TftHudWin32]::SWP_SHOWWINDOW) | Out-Null

$script:lastOpacity = 96
$script:lastPinned = $true

function Sync-HudState {
  if ([string]::IsNullOrWhiteSpace($StateFile) -or -not (Test-Path $StateFile)) {
    [TftHudWin32]::ApplyHudStyle($targetHwnd, 245, $true)
    return
  }
  try {
    $raw = Get-Content -Path $StateFile -Raw -Encoding UTF8
    $json = $raw | ConvertFrom-Json
    $op = [int]$json.opacity
    if ($op -lt 55) { $op = 55 }
    if ($op -gt 100) { $op = 100 }
    $pin = $true
    if ($null -ne $json.pinned) { $pin = [bool]$json.pinned }

    if ($op -ne $script:lastOpacity -or $pin -ne $script:lastPinned) {
      $script:lastOpacity = $op
      $script:lastPinned = $pin
      $alpha = [byte][Math]::Round(($op / 100.0) * 255.0)
      [TftHudWin32]::ApplyHudStyle($targetHwnd, $alpha, $pin)
    }
  } catch {
  }
}

$alphaInit = [byte][Math]::Round(($script:lastOpacity / 100.0) * 255.0)
[TftHudWin32]::ApplyHudStyle($targetHwnd, $alphaInit, $true)
Sync-HudState

$msgCode = @'
using System;
using System.Windows.Forms;

public class HudHotkeyForm : Form {
    public Action OnHotkey;
    public HudHotkeyForm() {
        this.ShowInTaskbar = false;
        this.FormBorderStyle = FormBorderStyle.FixedToolWindow;
        this.Opacity = 0;
        this.Width = 1;
        this.Height = 1;
        this.Left = -32000;
        this.Top = -32000;
    }
    protected override void SetVisibleCore(bool value) {
        base.SetVisibleCore(false);
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x0312 && OnHotkey != null) {
            OnHotkey();
        }
        base.WndProc(ref m);
    }
}
'@

Add-Type -TypeDefinition $msgCode -ReferencedAssemblies System.Windows.Forms
$hostForm = New-Object HudHotkeyForm
$handle = $hostForm.Handle
[TftHudWin32]::RegisterHotKey($handle, 9001, 0, [TftHudWin32]::VK_F8) | Out-Null

$hostForm.OnHotkey = {
  if (-not [TftHudWin32]::IsWindow($targetHwnd)) {
    [TftHudWin32]::UnregisterHotKey($handle, 9001) | Out-Null
    [System.Windows.Forms.Application]::ExitThread()
    return
  }
  if ([TftHudWin32]::IsWindowVisible($targetHwnd)) {
    [TftHudWin32]::ShowWindow($targetHwnd, [TftHudWin32]::SW_HIDE) | Out-Null
  } else {
    [TftHudWin32]::ShowWindow($targetHwnd, [TftHudWin32]::SW_SHOWNOACTIVATE) | Out-Null
    $alpha = [byte][Math]::Round(($script:lastOpacity / 100.0) * 255.0)
    [TftHudWin32]::ApplyHudStyle($targetHwnd, $alpha, $script:lastPinned)
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 450
$timer.Add_Tick({
  if (-not [TftHudWin32]::IsWindow($targetHwnd)) {
    $timer.Stop()
    [TftHudWin32]::UnregisterHotKey($handle, 9001) | Out-Null
    [System.Windows.Forms.Application]::ExitThread()
    return
  }
  Sync-HudState
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
$mutex.ReleaseMutex()
