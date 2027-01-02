# Pictures of the hub's first page and of Apps, for try.sh.
param($to)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Win -Name User -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr FindWindow(string kind, string title);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool draw);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint what, int x, int y, uint data, UIntPtr extra);
'@
function Save($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $p = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($p).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $p.Save("$to\$name.png")
}
$window = [Win.User]::FindWindow([NullString]::Value, "ThemeSpace Hub")
[Win.User]::MoveWindow($window, 0, 0, 1000, 710, $true) | Out-Null
Start-Sleep 2
Save "windows"
[Win.User]::SetCursorPos(50, 195) | Out-Null
Start-Sleep 1
[Win.User]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[Win.User]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep 2
Save "windows-apps"
