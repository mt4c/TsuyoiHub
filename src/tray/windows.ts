/**
 * Generates the Windows PowerShell script that hosts a native System.Windows.Forms.NotifyIcon
 * in the system tray, communicating with the parent Node.js process over stdin/stdout JSON lines.
 *
 * - Left-click on tray icon -> emits `{"action":"open_ui"}`
 * - Right-click context menu:
 *   - "Open Web UI"         -> emits `{"action":"open_ui"}`
 *   - "App Settings"        -> emits `{"action":"open_settings"}`
 *   - "Stop TsuyoiHub"      -> emits `{"action":"quit"}`
 * - Stdin commands from Node:
 *   - `UPDATE_TOOLTIP <text>` -> updates NotifyIcon tooltip (clamped to 63 chars)
 *   - `QUIT` or EOF           -> hides/disposes NotifyIcon and exits cleanly
 */
export function buildWindowsTrayScript(initialTooltip: string): string {
  const safeTooltip = initialTooltip.replace(/'/g, "''").slice(0, 63);
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type -Namespace TsuyoiTray -Name NativeMethods -MemberDefinition @"
  [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto)]
  public static extern bool DestroyIcon(System.IntPtr handle);
"@

function New-TsuyoiIcon {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 13, 17, 23))
  $borderPen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 88, 166, 255), 2)
  $g.FillRectangle($bgBrush, 1, 1, 30, 30)
  $g.DrawRectangle($borderPen, 1, 1, 29, 29)
  $fgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 88, 166, 255))
  $g.FillRectangle($fgBrush, 7, 8, 18, 4)
  $g.FillRectangle($fgBrush, 14, 12, 4, 13)
  $g.Dispose()
  $bgBrush.Dispose()
  $borderPen.Dispose()
  $fgBrush.Dispose()
  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon).Clone()
  [TsuyoiTray.NativeMethods]::DestroyIcon($hIcon) | Out-Null
  $bmp.Dispose()
  return $icon
}

function Emit-Action([string]$action) {
  [Console]::Out.WriteLine('{"action":"' + $action + '"}')
  [Console]::Out.Flush()
}

[System.Windows.Forms.Application]::EnableVisualStyles()

$icon = New-TsuyoiIcon
$notifyIcon = New-Object System.Windows.Forms.NotifyIcon
$notifyIcon.Icon = $icon
$notifyIcon.Text = '${safeTooltip}'
$notifyIcon.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$openItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Open Web UI'
$openItem.Font = New-Object System.Drawing.Font($openItem.Font, [System.Drawing.FontStyle]::Bold)
$openItem.add_Click({ Emit-Action 'open_ui' })
[void]$menu.Items.Add($openItem)

$settingsItem = New-Object System.Windows.Forms.ToolStripMenuItem 'App Settings'
$settingsItem.add_Click({ Emit-Action 'open_settings' })
[void]$menu.Items.Add($settingsItem)

[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))

$stopItem = New-Object System.Windows.Forms.ToolStripMenuItem 'Stop TsuyoiHub'
$stopItem.add_Click({ Emit-Action 'quit' })
[void]$menu.Items.Add($stopItem)

$notifyIcon.ContextMenuStrip = $menu

$notifyIcon.add_MouseClick({
  param($sender, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    Emit-Action 'open_ui'
  }
})

$queue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'
$readerRunspace = [runspacefactory]::CreateRunspace()
$readerRunspace.Open()
$readerPs = [powershell]::Create()
$readerPs.Runspace = $readerRunspace
[void]$readerPs.AddScript({
  param($q)
  try {
    while ($true) {
      $line = [Console]::In.ReadLine()
      if ($null -eq $line) {
        $q.Enqueue('QUIT')
        break
      }
      $q.Enqueue($line)
      if ($line -eq 'QUIT') {
        break
      }
    }
  } catch {
    $q.Enqueue('QUIT')
  }
}).AddArgument($queue)
$readerHandle = $readerPs.BeginInvoke()

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 150
$timer.add_Tick({
  $cmd = $null
  while ($queue.TryDequeue([ref]$cmd)) {
    if ($cmd -eq 'QUIT') {
      $timer.Stop()
      $notifyIcon.Visible = $false
      $notifyIcon.Dispose()
      $menu.Dispose()
      $icon.Dispose()
      [System.Windows.Forms.Application]::ExitThread()
      return
    }
    if ($cmd.StartsWith('UPDATE_TOOLTIP ')) {
      $nextTip = $cmd.Substring(15)
      if ($nextTip.Length -gt 63) {
        $nextTip = $nextTip.Substring(0, 63)
      }
      $notifyIcon.Text = $nextTip
    }
  }
})
$timer.Start()

Emit-Action 'ready'
[System.Windows.Forms.Application]::Run()

try { $readerPs.Dispose() } catch {}
try { $readerRunspace.Close() } catch {}
`.trim();
}
