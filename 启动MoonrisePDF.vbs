Option Explicit

Dim fso, shell, baseDir, exePath, url, psCheck, isRunning, i

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = baseDir & "\src-tauri\target\release\moonrise-pdf.exe"
url = "http://localhost:1420"

' 1. If native Tauri Windows .exe exists, launch directly with zero console
If fso.FileExists(exePath) Then
    shell.Run """" & exePath & """", 1, False
    WScript.Quit 0
End If

' 2. Check if Vite dev server is already listening on port 1420
psCheck = "powershell -NoProfile -WindowStyle Hidden -Command ""if (Test-NetConnection -ComputerName 127.0.0.1 -Port 1420 -InformationLevel Quiet -WarningAction SilentlyContinue) { exit 0 } else { exit 1 }"""
isRunning = (shell.Run(psCheck, 0, True) = 0)

' 3. Start Vite dev server completely hidden (WindowStyle = 0) if not running
If Not isRunning Then
    shell.CurrentDirectory = baseDir
    shell.Run "cmd /c npm run dev", 0, False

    For i = 1 To 16
        WScript.Sleep 500
        If shell.Run(psCheck, 0, True) = 0 Then Exit For
    Next
End If

' 4. Open MoonrisePDF in clean standalone Edge App Mode (fallback to default browser)
On Error Resume Next
shell.Run "msedge --app=" & url, 1, False
If Err.Number <> 0 Then
    Err.Clear
    shell.Run url, 1, False
End If
On Error GoTo 0
