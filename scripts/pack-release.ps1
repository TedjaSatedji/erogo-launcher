# Packs the portable exe and installer into one asset for a GitHub release.
# Only needed until release.yml takes over; delete once CI is trusted.
$ErrorActionPreference = "Stop"
$ver = (Get-Content package.json -Raw | ConvertFrom-Json).version
$out = "dist/Zip/erogo-launcher-$ver-win-x64"
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item "release/Erogo! Launcher $ver.exe" "$out/ErogoLauncher-$ver-portable.exe"
Copy-Item "release/Erogo! Launcher Setup $ver.exe" "$out/ErogoLauncher-$ver-setup.exe"
Compress-Archive -Force -Path "$out/*" -DestinationPath "dist/erogo-launcher-$ver-win-x64.zip"
Remove-Item -Recurse -Force "dist/Zip"
"wrote dist/erogo-launcher-$ver-win-x64.zip"
