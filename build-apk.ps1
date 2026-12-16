$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "1/3 Compilando webapp de produccion..." -ForegroundColor Yellow
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "2/3 Sincronizando proyecto Android (Capacitor)..." -ForegroundColor Yellow
npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "3/3 Generando APK Debug con Gradle..." -ForegroundColor Yellow
Set-Location (Join-Path $PSScriptRoot "android")
.\gradlew.bat assembleDebug
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$apkPath = Join-Path $PSScriptRoot "android\app\build\outputs\apk\debug\app-debug.apk"
Write-Host ""
Write-Host "APK generada con exito en:" -ForegroundColor Green
Write-Host $apkPath -ForegroundColor Cyan
