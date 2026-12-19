param(
    [switch]$FailOnAudit = $false
)

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Path (Join-Path $root 'reports') -Force | Out-Null

Write-Host '=== FreshMart SAST Scan ===' -ForegroundColor Cyan

# 1. ESLint with eslint-plugin-security (Backend)
Write-Host '[1/3] Running ESLint security rules on backend/src...' -ForegroundColor Yellow
Push-Location (Join-Path $root 'backend')
npx eslint -c eslint.config.mjs src --format json -o (Join-Path $root 'reports\eslint-sast.json')
$eslintExit = $LASTEXITCODE
npx eslint -c eslint.config.mjs src
if ($eslintExit -ne 0) {
    Pop-Location
    Write-Error 'ESLint SAST found security or code-quality issues.'
    exit 1
}

# 2. npm audit (Dependency vulnerability scan)
Write-Host '[2/3] Running npm audit (high/critical) on backend...' -ForegroundColor Yellow
npm audit --audit-level=high --json | Out-File -FilePath (Join-Path $root 'reports\npm-audit-backend.json') -Encoding utf8
$auditExit = $LASTEXITCODE
Pop-Location

if ($FailOnAudit -and $auditExit -ne 0) {
    Write-Error 'npm audit reported high/critical vulnerabilities.'
    exit 1
}

# 3. Optional Semgrep scan if installed locally
Write-Host '[3/3] Checking for Semgrep...' -ForegroundColor Yellow
if (Get-Command semgrep -ErrorAction SilentlyContinue) {
    semgrep --config p/nodejs --config p/owasp-top-ten --json --output (Join-Path $root 'reports\semgrep.json') (Join-Path $root 'backend\src') (Join-Path $root 'frontend\src')
} else {
    Write-Host 'Semgrep not installed locally (runs automatically in GitHub Actions).' -ForegroundColor DarkGray
}

Write-Host 'SAST scan completed. Reports saved in ./reports/' -ForegroundColor Green
exit 0
