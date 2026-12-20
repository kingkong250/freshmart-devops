param(
    [ValidateSet('compose', 'minikube-helm')]
    [string]$Target = 'compose',
    [string]$Version = '1.0.0'
)

function Find-UserToolPath {
    param(
        [string]$ToolName,
        [string[]]$FallbackPatterns = @()
    )
    $cmd = Get-Command $ToolName -ErrorAction SilentlyContinue
    if ($cmd) {
        return $cmd.Source
    }
    foreach ($pattern in $FallbackPatterns) {
        $match = Get-ChildItem -Path $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($match) {
            return $match.FullName
        }
    }
    return $null
}

function Initialize-MinikubeEnv {
    # Jenkins on Windows often runs as LocalSystem, so %USERPROFILE% does not
    # point to the desktop user profile containing .minikube and .kube/config.
    $profileCheck = if ($env:MINIKUBE_HOME) {
        Join-Path $env:MINIKUBE_HOME '.minikube\profiles\minikube'
    } else {
        Join-Path $env:USERPROFILE '.minikube\profiles\minikube'
    }

    if (-not (Test-Path $profileCheck)) {
        $userProfiles = Get-ChildItem -Path 'C:\Users' -Directory -ErrorAction SilentlyContinue
        foreach ($dir in $userProfiles) {
            $candidate = Join-Path $dir.FullName '.minikube\profiles\minikube'
            if (Test-Path $candidate) {
                $env:MINIKUBE_HOME = $dir.FullName
                Write-Host "Using MINIKUBE_HOME=$($env:MINIKUBE_HOME)" -ForegroundColor DarkGray
                break
            }
        }
    }

    if (-not $env:KUBECONFIG -or -not (Test-Path $env:KUBECONFIG)) {
        $defaultKube = if ($env:MINIKUBE_HOME) {
            Join-Path $env:MINIKUBE_HOME '.kube\config'
        } else {
            Join-Path $env:USERPROFILE '.kube\config'
        }
        if (Test-Path $defaultKube) {
            $env:KUBECONFIG = $defaultKube
            Write-Host "Using KUBECONFIG=$($env:KUBECONFIG)" -ForegroundColor DarkGray
        } else {
            $kubeMatch = Get-ChildItem -Path 'C:\Users\*\.kube\config' -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($kubeMatch) {
                $env:KUBECONFIG = $kubeMatch.FullName
                Write-Host "Using KUBECONFIG=$($env:KUBECONFIG)" -ForegroundColor DarkGray
            }
        }
    }
}

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
    if ($Target -eq 'compose') {
        Write-Host "Deploying FreshMart v$Version with Docker Compose..." -ForegroundColor Cyan
        $env:APP_VERSION = $Version
        docker compose up -d --build
        if ($LASTEXITCODE -ne 0) {
            throw "docker compose up failed with exit code $LASTEXITCODE."
        }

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

        Initialize-MinikubeEnv

        $minikubeExe = Find-UserToolPath -ToolName 'minikube' -FallbackPatterns @(
            'C:\Program Files\Kubernetes\Minikube\minikube.exe',
            'C:\Users\*\AppData\Local\Microsoft\WinGet\Packages\Kubernetes.minikube_*\**\minikube.exe'
        )
        $helmExe = Find-UserToolPath -ToolName 'helm' -FallbackPatterns @(
            'C:\Users\*\AppData\Local\Microsoft\WinGet\Packages\Helm.Helm_*\windows-amd64\helm.exe',
            'C:\Users\*\AppData\Local\Microsoft\WinGet\Links\helm.exe',
            'C:\ProgramData\chocolatey\bin\helm.exe',
            'C:\Program Files\Helm\helm.exe'
        )
        $kubectlExe = Find-UserToolPath -ToolName 'kubectl' -FallbackPatterns @(
            'C:\Users\*\AppData\Local\Programs\DockerDesktop\resources\bin\kubectl.exe',
            'C:\Program Files\Docker\Docker\resources\bin\kubectl.exe'
        )

        if (-not $minikubeExe) { throw 'minikube.exe not found. Install Minikube or add it to system PATH.' }
        if (-not $helmExe)     { throw 'helm.exe not found. Install Helm machine-wide or add it to system PATH.' }
        if (-not $kubectlExe)  { throw 'kubectl.exe not found. Ensure kubectl is installed and on system PATH.' }

        Write-Host "Using minikube : $minikubeExe" -ForegroundColor DarkGray
        Write-Host "Using helm     : $helmExe" -ForegroundColor DarkGray
        Write-Host "Using kubectl  : $kubectlExe" -ForegroundColor DarkGray

        $mkHost = & $minikubeExe status --format='{{.Host}}' 2>$null
        if ($LASTEXITCODE -ne 0 -or $mkHost -ne 'Running') {
            throw "Minikube cluster is not running (Host status: $mkHost). Start it with 'minikube start' and re-run the pipeline."
        }

        & $minikubeExe image load "freshmart-backend:$Version"
        if ($LASTEXITCODE -ne 0) {
            throw "minikube image load freshmart-backend:$Version failed with exit code $LASTEXITCODE."
        }
        & $minikubeExe image load "freshmart-frontend:$Version"
        if ($LASTEXITCODE -ne 0) {
            throw "minikube image load freshmart-frontend:$Version failed with exit code $LASTEXITCODE."
        }

        & $helmExe upgrade --install freshmart ./helm/freshmart `
            --namespace freshmart `
            --create-namespace `
            -f ./helm/freshmart/values-minikube.yaml `
            --set "backend.image.tag=$Version" `
            --set "frontend.image.tag=$Version" `
            --wait --timeout 5m
        if ($LASTEXITCODE -ne 0) {
            throw "helm upgrade --install failed with exit code $LASTEXITCODE."
        }

        & $kubectlExe get pods,svc,ingress -n freshmart
        if ($LASTEXITCODE -ne 0) {
            throw "kubectl get failed with exit code $LASTEXITCODE."
        }
    }
} finally {
    Pop-Location
}
