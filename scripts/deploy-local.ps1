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

function Import-ImageToMinikube {
    param(
        [Parameter(Mandatory = $true)][string]$ImageName
    )
    $safeName = ($ImageName -replace '[^a-zA-Z0-9._-]', '_')
    $hostTar = Join-Path $env:TEMP "$safeName.tar"
    $containerTar = "/var/tmp/$safeName.tar"

    Write-Host "Loading image $ImageName into Minikube containerd..." -ForegroundColor Yellow
    try {
        docker save -o $hostTar $ImageName
        if ($LASTEXITCODE -ne 0) {
            throw "docker save failed for $ImageName (exit code $LASTEXITCODE)."
        }
        docker cp $hostTar "minikube:$containerTar"
        if ($LASTEXITCODE -ne 0) {
            throw "docker cp to minikube failed for $ImageName (exit code $LASTEXITCODE)."
        }
        docker exec minikube ctr -n k8s.io images import $containerTar
        if ($LASTEXITCODE -ne 0) {
            throw "ctr images import failed for $ImageName (exit code $LASTEXITCODE)."
        }
    } finally {
        docker exec minikube rm -f $containerTar *> $null
        Remove-Item $hostTar -Force -ErrorAction SilentlyContinue
    }
}

$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root

try {
    if ($Target -eq 'compose') {
        Write-Host "Deploying FreshMart v$Version with Docker Compose..." -ForegroundColor Cyan

        # Ensure Docker CLI plugins (compose, buildx) are discoverable under Jenkins LocalSystem
        if (-not $env:DOCKER_CONFIG -or -not (Test-Path (Join-Path $env:DOCKER_CONFIG 'cli-plugins\docker-compose.exe'))) {
            $dockerCfg = Get-ChildItem -Path 'C:\Users\*\.docker\cli-plugins\docker-compose.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($dockerCfg) {
                $env:DOCKER_CONFIG = Split-Path -Parent (Split-Path -Parent $dockerCfg.FullName)
                Write-Host "Using DOCKER_CONFIG=$($env:DOCKER_CONFIG)" -ForegroundColor DarkGray
            }
        }

        $composeExe = Find-UserToolPath -ToolName 'docker-compose' -FallbackPatterns @(
            'C:\Users\*\AppData\Local\Programs\DockerDesktop\resources\bin\docker-compose.exe',
            'C:\Program Files\Docker\Docker\resources\bin\docker-compose.exe',
            'C:\Users\*\.docker\cli-plugins\docker-compose.exe'
        )

        $env:APP_VERSION = $Version
        # Build images directly with `docker build` and start with `--no-build` so
        # Docker Compose v5+ does not hit bake entitlement errors under Windows LocalSystem.
        Write-Host "Building FreshMart Docker images (v$Version)..." -ForegroundColor Yellow
        docker build -t "freshmart-backend:$Version" ./backend
        if ($LASTEXITCODE -ne 0) {
            throw "docker build freshmart-backend:$Version failed with exit code $LASTEXITCODE."
        }
        docker build -t "freshmart-frontend:$Version" ./frontend
        if ($LASTEXITCODE -ne 0) {
            throw "docker build freshmart-frontend:$Version failed with exit code $LASTEXITCODE."
        }

        if ($composeExe) {
            Write-Host "Using docker-compose : $composeExe" -ForegroundColor DarkGray
            & $composeExe up -d --no-build
        } else {
            docker compose up -d --no-build
        }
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

        if (-not $helmExe)    { throw 'helm.exe not found. Install Helm machine-wide or add it to system PATH.' }
        if (-not $kubectlExe) { throw 'kubectl.exe not found. Ensure kubectl is installed and on system PATH.' }

        Write-Host "Using helm    : $helmExe" -ForegroundColor DarkGray
        Write-Host "Using kubectl : $kubectlExe" -ForegroundColor DarkGray

        # Verify Minikube container is running via Docker (avoids SSH id_rsa access
        # issues when Jenkins runs as the Windows LocalSystem service account).
        $mkRunning = (docker inspect -f '{{.State.Running}}' minikube 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $mkRunning -ne 'true') {
            throw "Minikube container is not running (State.Running='$mkRunning'). Start it with 'minikube start' and re-run the pipeline."
        }

        Import-ImageToMinikube -ImageName "freshmart-backend:$Version"
        Import-ImageToMinikube -ImageName "freshmart-frontend:$Version"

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
