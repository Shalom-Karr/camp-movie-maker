# Puts ffmpeg.exe (pinned version, checksum verified) into src-tauri/resources. It is too big for git.
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$v = '9.1'; $sha = 'b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd'
$out = Join-Path $PSScriptRoot '..\src-tauri\resources\ffmpeg.exe'
if (Test-Path $out) { 'ffmpeg.exe is already there'; return }
$zip = Join-Path ([IO.Path]::GetTempPath()) "ffmpeg-$v.zip"; $dir = "$zip.d"
Invoke-WebRequest "https://github.com/GyanD/codexffmpeg/releases/download/$v/ffmpeg-$v-essentials_build.zip" -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sha) { throw 'ffmpeg download does not match its checksum' }
Expand-Archive $zip $dir -Force
New-Item -ItemType Directory -Force (Split-Path $out) | Out-Null
Copy-Item (Get-ChildItem $dir -Recurse -Filter ffmpeg.exe | Select-Object -First 1).FullName $out
Remove-Item $zip, $dir -Recurse -Force
"saved $out"
