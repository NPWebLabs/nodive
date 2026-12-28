# Long-running helper: one JSON request per line on stdin, one JSON reply per line on stdout.
# Reads the Windows accessibility tree and controls windows. In Background mode it presses, fills and scrolls
# controls through accessibility. It never moves the pointer, never sends keys and never reads field values.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $utf8
$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$out.AutoFlush = $true
# Without this, coordinates are wrong on displays scaled above 100%.
try {
  Add-Type -Namespace Dive -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr SetThreadDpiAwarenessContext(System.IntPtr v); [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v);'
  [void][Dive.Dpi]::SetProcessDpiAwarenessContext([IntPtr](-4)); [void][Dive.Dpi]::SetThreadDpiAwarenessContext([IntPtr](-4))
} catch {}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
$AE = [System.Windows.Automation.AutomationElement]
$procs = @{}

function Info($el) {
  if ($null -eq $el) { return $null }
  $c = $el.Current; $r = $c.BoundingRectangle; $id = $c.ProcessId
  if (-not $procs.ContainsKey($id)) { try { $procs[$id] = (Get-Process -Id $id).ProcessName } catch { $procs[$id] = '' } }
  $h = @{ label = [string]$c.Name; type = $c.ControlType.ProgrammaticName.Replace('ControlType.', '').ToLower(); password = [bool]$c.IsPassword; process = $procs[$id] }
  if (-not $r.IsEmpty) { $h.rect = @{ x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height } }
  return $h
}
function Win($handle) { $AE::FromHandle([IntPtr][long]$handle) }

$A = 'System.Windows.Automation.'
function Pattern($el, $name) {
  $o = $null
  if ($el.TryGetCurrentPattern(([type]($A + $name + 'Pattern'))::Pattern, [ref]$o)) { return $o }
  return $null
}
# The element, or the closest parent that can do the job: a button's text is often a separate element.
function Find($el, $names) {
  $walk = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  for ($i = 0; $i -lt 5 -and $null -ne $el; $i++) {
    foreach ($n in $names) { $p = Pattern $el $n; if ($p) { return @{ el = $el; name = $n; pattern = $p } } }
    $el = $walk.GetParent($el)
  }
  return $null
}
$script:field = $null

$out.WriteLine('{"ready":true}')
while ($null -ne ($line = $in.ReadLine())) {
  $id = 0
  try {
    $q = $line | ConvertFrom-Json; $id = $q.id; $res = $null
    switch ($q.op) {
      'at' { $res = Info ($AE::FromPoint((New-Object System.Windows.Point($q.x, $q.y)))) }
      'focused' { $res = Info ($AE::FocusedElement) }
      'list' {
        $and = New-Object System.Windows.Automation.AndCondition(
          (New-Object System.Windows.Automation.PropertyCondition($AE::IsOffscreenProperty, $false)),
          (New-Object System.Windows.Automation.PropertyCondition($AE::IsControlElementProperty, $true)),
          (New-Object System.Windows.Automation.PropertyCondition($AE::IsEnabledProperty, $true)))
        $req = New-Object System.Windows.Automation.CacheRequest
        foreach ($p in $AE::NameProperty, $AE::ControlTypeProperty, $AE::BoundingRectangleProperty) { $req.Add($p) }
        $scope = $req.Activate()
        try { $all = (Win $q.handle).FindAll([System.Windows.Automation.TreeScope]::Descendants, $and) } finally { $scope.Dispose() }
        $res = @(foreach ($e in $all) {
          $c = $e.Cached; $r = $c.BoundingRectangle
          $t = $c.ControlType.ProgrammaticName.Replace('ControlType.', '').ToLower()
          if (-not $r.IsEmpty -and $r.Width -gt 3 -and $r.Height -gt 3 -and ($c.Name -or $t -eq 'edit') -and $t -notin 'pane', 'window', 'group', 'titlebar', 'scrollbar', 'thumb') {
            @{ label = ([string]$c.Name); type = $t; rect = @{ x = [int]$r.X; y = [int]$r.Y; width = [int]$r.Width; height = [int]$r.Height } }
          }
        }) | Select-Object -First 160
        $res = @($res)
      }
      'press' {
        $el = $AE::FromPoint((New-Object System.Windows.Point($q.x, $q.y)))
        if ($el.Current.IsPassword) { throw 'This is a password field. Ask the user to fill it in.' }
        if (-not $el.Current.IsEnabled) { throw 'That control is disabled.' }
        $script:field = $null
        $type = $el.Current.ControlType.ProgrammaticName
        $edit = if ($type -match 'Edit|Document|ComboBox') { Pattern $el 'Value' }
        if ($edit) { $script:field = $el; $res = 'field' }
        else {
          $hit = Find $el @('Invoke', 'Toggle', 'SelectionItem', 'ExpandCollapse')
          if (-not $hit) { throw 'This control cannot be pressed in the background. Tell the user to switch to Drive mode for it.' }
          switch ($hit.name) {
            'Invoke' { $hit.pattern.Invoke() }
            'Toggle' { $hit.pattern.Toggle() }
            'SelectionItem' { $hit.pattern.Select() }
            'ExpandCollapse' { if ([string]$hit.pattern.Current.ExpandCollapseState -eq 'Collapsed') { $hit.pattern.Expand() } else { $hit.pattern.Collapse() } }
          }
          $res = 'pressed'
        }
      }
      'fill' {
        $el = $script:field
        if (-not $el) { throw 'Click a text field first.' }
        if ($el.Current.IsPassword) { throw 'This is a password field. Ask the user to fill it in.' }
        $p = Pattern $el 'Value'
        if (-not $p -or $p.Current.IsReadOnly) { throw 'This field cannot be filled in the background. Tell the user to switch to Drive mode for it.' }
        # Only an empty field is filled, so nothing the user wrote is replaced. The text itself is not sent back.
        if ($p.Current.Value) { throw 'The field already has text, and Background mode never replaces it. Tell the user to switch to Drive mode for it.' }
        $p.SetValue([string]$q.text); $res = $true
      }
      'scroll' {
        $hit = Find ($AE::FromPoint((New-Object System.Windows.Point($q.x, $q.y)))) @('Scroll')
        if (-not $hit) { throw 'Nothing here can be scrolled in the background.' }
        $S = [System.Windows.Automation.ScrollAmount]
        for ($i = 0; $i -lt [Math]::Min(20, [int]$q.amount); $i++) {
          switch ($q.dir) {
            'down' { $hit.pattern.ScrollVertical($S::SmallIncrement) } 'up' { $hit.pattern.ScrollVertical($S::SmallDecrement) }
            'right' { $hit.pattern.ScrollHorizontal($S::SmallIncrement) } 'left' { $hit.pattern.ScrollHorizontal($S::SmallDecrement) }
          }
        }
        $res = $true
      }
      'window' {
        $p = (Win $q.handle).GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
        if ($q.action -eq 'close') { $p.Close() } else { $p.SetWindowVisualState([System.Windows.Automation.WindowVisualState]$q.action) }
        $res = $true
      }
      'open' {
        $apps = @(Get-StartApps | Where-Object { $_.Name -like ('*' + [System.Management.Automation.WildcardPattern]::Escape($q.name) + '*') })
        $hit = $apps | Sort-Object @{ Expression = { $_.Name -ne $q.name } }, @{ Expression = { $_.Name.Length } } | Select-Object -First 1
        if ($hit) { Start-Process -FilePath 'explorer.exe' -ArgumentList ('shell:AppsFolder\' + $hit.AppID); $res = $hit.Name }
      }
    }
    $out.WriteLine((@{ id = $id; ok = $true; result = $res } | ConvertTo-Json -Depth 5 -Compress))
  } catch {
    $out.WriteLine((@{ id = $id; ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress))
  }
}
