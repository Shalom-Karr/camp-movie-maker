# Puts the installer and the file the updater reads (latest.json) into a DRAFT release. Test the draft, then publish it:
# gh release edit v1.2.3 --draft=false --latest
param([Parameter(Mandatory)][string]$tag)
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot '..\src-tauri\target\release\bundle\nsis'; $version = $tag.TrimStart('v'); $name = "Camp.Movie.Maker_${version}_x64-setup.exe"
$setup = Get-Item (Join-Path $out "Camp Movie Maker_${version}_x64-setup.exe")
$sign = (Get-Content "$($setup.FullName).sig" -Raw).Trim()
$notes = (Get-Content (Join-Path $PSScriptRoot '..\CHANGELOG.md') -Raw) -split '(?m)^## ' | Where-Object { $_.StartsWith($version) } | Select-Object -First 1
if (-not $notes) { throw "CHANGELOG.md has nothing about $version" }
$notes = ($notes -split "`n", 2)[1].Trim()
Copy-Item $setup (Join-Path $out $name)
$json = @{ version = $version; notes = $notes; pub_date = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'); platforms = @{ 'windows-x86_64' = @{ signature = $sign; url = "https://github.com/$env:GITHUB_REPOSITORY/releases/download/$tag/$name" } } } | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $out 'latest.json'), $json)
[IO.File]::WriteAllText((Join-Path $out 'notes.md'), "$notes`n`nDownload the setup file below and run it. If Windows says it protected your PC, click More info, then Run anyway.")
gh release create $tag (Join-Path $out $name) (Join-Path $out 'latest.json') --draft --title "Camp Movie Maker $version" --notes-file (Join-Path $out 'notes.md')
if ($LASTEXITCODE) { throw 'the release was not made' }
