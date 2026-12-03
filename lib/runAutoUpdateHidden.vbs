Option Explicit

Dim fso, shell, scriptDir, projectDir, nodeExe, jsScript, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
projectDir = fso.GetParentFolderName(scriptDir)
jsScript = fso.BuildPath(scriptDir, "autoRelease.js")

nodeExe = fso.BuildPath(projectDir, "runtime\node.exe")
If Not fso.FileExists(nodeExe) Then
  nodeExe = shell.ExpandEnvironmentStrings("%ProgramFiles%\nodejs\node.exe")
End If
If Not fso.FileExists(nodeExe) Then
  nodeExe = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%\Programs\nodejs\node.exe")
End If
If Not fso.FileExists(nodeExe) Then
  nodeExe = "node.exe"
End If

shell.CurrentDirectory = projectDir
cmd = """" & nodeExe & """ """ & jsScript & """"
shell.Run cmd, 0, True
