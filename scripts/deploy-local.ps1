param(
    [ValidateSet('compose', 'minikube-helm')]
    [string]$Target = 'compose',
    [string]$Version = '1.0.0'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
    if ($Target -eq 'compose') {
        Write-Host "Deploying FreshMart v$Version with Docker Compose..." -ForegroundColor Cyan
        $env:APP_VERSION = $Version
        docker compose up -d --build

        Write-Host 'Waiting for API readiness probe...' -ForegroundColor Yellow
        $ready = $false
        for ($i = 0; $i -lt 20; $i++) {
            try {
                $resp = Invoke-RestMethod -Uri 'http://localhost:3000/ready' -TimeoutSec 3
                if ($resp.status -eq 'ready') {
                    $ready = $true
                    break
                }
            } catch {
                Start-Sleep -Seconds 3
            }
        }

        if (-not $ready) {
            throw 'FreshMart API did not become ready within 60 seconds.'
        }

        Write-Host 'FreshMart is live!' -ForegroundColor Green
        Write-Host '  Frontend UI : http://localhost:8085'
        Write-Host '  REST API    : http://localhost:3000/api'
        Write-Host '  Health      : http://localhost:3000/health'
    }
    elseif ($Target -eq 'minikube-helm') {
        Write-Host "Deploying FreshMart v$Version to Minikube via Helm..." -ForegroundColor Cyan
        minikube image load "freshmart-backend:$Version"
        minikube image load "freshmart-frontend:$Version"

        helm upgrade --install freshmart ./helm/freshmart `
            --namespace freshmart `
            --create-namespace `
            -f ./helm/freshmart/values-minikube.yaml `
            --set "backend.image.tag=$Version" `
            --set "frontend.image.tag=$Version" `
            --wait --timeout 5m

        kubectl get pods,svc,ingress -n freshmart
    }
} finally {
    Pop-Location
}
