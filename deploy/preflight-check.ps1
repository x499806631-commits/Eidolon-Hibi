# SC Line / Eidolon-SC Windows 启动前自检与一键修复面板
# 检查：Docker 引擎、Wi-Fi/组网候选地址、Windows 防火墙 3000 端口、接电源自动睡眠、SC Line APK 就绪状态。
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\preflight-check.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\preflight-check.ps1 -NonInteractive
param(
    [int]$Port = 3000,
    [int]$CountdownSeconds = 6,
    [switch]$NonInteractive
)

$ErrorActionPreference = "SilentlyContinue"
try {
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
} catch {}

$deployDir = $PSScriptRoot
$repoDir = Split-Path -Parent $deployDir
$workspaceDir = Split-Path -Parent $repoDir

function Test-PortFirewallAllowed([int]$TargetPort) {
    try {
        $portStr = [string]$TargetPort
        $rules = Get-NetFirewallPortFilter -Protocol TCP -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalPort -eq $portStr } |
            Get-NetFirewallRule -ErrorAction SilentlyContinue |
            Where-Object {
                $_.Enabled -eq "True" -and
                $_.Direction -eq "Inbound" -and
                $_.Action -eq "Allow"
            } |
            Where-Object {
                $prog = ($_ | Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue).Program
                (-not $prog) -or ($prog -eq "Any")
            }
        return ($null -ne $rules -and @($rules).Count -gt 0)
    } catch {
        return $false
    }
}

function Get-AcSleepMinutes {
    try {
        $out = & powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE 2>$null
        if (-not $out) { return -1 }
        $hexMatches = @()
        foreach ($line in $out) {
            if ($line -match "0x([0-9a-fA-F]{8})") {
                $hexMatches += [Convert]::ToInt32($Matches[1], 16)
            }
        }
        # First 0xXXXXXXXX match is always AC (plugged-in) standby timeout in seconds, across all Windows locales
        if ($hexMatches.Count -ge 1) {
            $seconds = $hexMatches[0]
            if ($seconds -le 0) { return 0 }
            return [int][Math]::Ceiling($seconds / 60.0)
        }
        return -1
    } catch {
        return -1
    }
}

function Find-CompanionApk {
    $candidates = @(
        (Join-Path $workspaceDir "mobile-app\release\eidolon-companion.apk"),
        (Join-Path $repoDir "mobile-app\release\eidolon-companion.apk")
    )
    foreach ($p in $candidates) {
        if (Test-Path -LiteralPath $p) {
            return (Get-Item -LiteralPath $p)
        }
    }
    return $null
}

function Enable-FirewallPort3000([int]$TargetPort) {
    Write-Host ""
    Write-Host "  正在请求管理员权限放行 Windows 防火墙 TCP $TargetPort 端口..." -ForegroundColor Cyan
    $cmd = "New-NetFirewallRule -DisplayName 'Eidolon-SC Mobile $TargetPort' -Direction Inbound -Protocol TCP -LocalPort $TargetPort -Action Allow | Out-Null"
    try {
        Start-Process powershell -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -Command `"$cmd`""
    } catch {
        Write-Host "  [提示] 未获得管理员授权，已跳过防火墙修改。" -ForegroundColor Yellow
        return $false
    }
    $ok = Test-PortFirewallAllowed -TargetPort $TargetPort
    if ($ok) {
        Write-Host "  [已修复] Windows 防火墙 TCP $TargetPort 端口已放行。" -ForegroundColor Green
    } else {
        Write-Host "  [提示] 暂未检测到放行规则，请稍后参考教程手动放行。" -ForegroundColor Yellow
    }
    return $ok
}

function Disable-AcAutoSleep {
    Write-Host ""
    Write-Host "  正在将「接通电源时自动睡眠」设为从不（不影响息屏省电）..." -ForegroundColor Cyan
    try {
        & powercfg /change standby-timeout-ac 0 | Out-Null
    } catch {}
    $mins = Get-AcSleepMinutes
    if ($mins -eq 0) {
        Write-Host "  [已修复] 接通电源自动睡眠已设为「从不」。" -ForegroundColor Green
        return $true
    } else {
        Write-Host "  [提示] 未能自动修改电源策略，可在 Windows 设置 → 电源和睡眠 中手动调整。" -ForegroundColor Yellow
        return $false
    }
}

Write-Host "--------------------------------------------------" -ForegroundColor DarkGray
Write-Host "  SC Line 手机伴侣 · 启动前一键自检" -ForegroundColor Cyan
Write-Host "--------------------------------------------------" -ForegroundColor DarkGray

# 1. Docker engine
& docker info *> $null
$dockerOk = ($LASTEXITCODE -eq 0)
if ($dockerOk) {
    Write-Host "  [OK]   Docker 引擎运行正常" -ForegroundColor Green
} else {
    Write-Host "  [WARN] 未检测到正在运行的 Docker 引擎，请先打开 Docker Desktop" -ForegroundColor Red
}

# 2. Detect LAN / VPN addresses
$detectScript = Join-Path $deployDir "detect-host-ips.ps1"
$hostAddrPath = Join-Path $deployDir "host-addresses.json"
if (Test-Path -LiteralPath $detectScript) {
    & $detectScript -Port $Port -OutPath $hostAddrPath
}
$candidates = @()
if (Test-Path -LiteralPath $hostAddrPath) {
    try {
        $rawJson = Get-Content -LiteralPath $hostAddrPath -Raw -Encoding UTF8
        if ($rawJson) {
            $parsed = $rawJson | ConvertFrom-Json
            if ($parsed) { $candidates = @($parsed) }
        }
    } catch {}
}
if ($candidates.Count -gt 0) {
    $summary = ($candidates | ForEach-Object {
        $tag = if ($_.kind -eq "vpn") { "出门组网" } else { "同Wi-Fi" }
        "$tag($($_.label)): $($_.url)"
    }) -join " | "
    Write-Host "  [OK]   手机访问地址：$summary" -ForegroundColor Green
} else {
    Write-Host "  [WARN] 暂未识别到可用局域网或组网 IP，请检查 Wi-Fi 或组网工具" -ForegroundColor Yellow
}

# 3. Windows Firewall TCP 3000
$fwOk = Test-PortFirewallAllowed -TargetPort $Port
if ($fwOk) {
    Write-Host "  [OK]   Windows 防火墙已放行 TCP $Port 端口" -ForegroundColor Green
} else {
    Write-Host "  [WARN] Windows 防火墙尚未放行 TCP $Port 端口（手机同 Wi-Fi 可能连不上电脑）" -ForegroundColor Yellow
}

# 4. AC Auto-Sleep
$acSleepMins = Get-AcSleepMinutes
$sleepOk = ($acSleepMins -eq 0)
if ($sleepOk) {
    Write-Host "  [OK]   电脑接通电源自动睡眠：从不（出门不断联）" -ForegroundColor Green
} elseif ($acSleepMins -gt 0) {
    Write-Host "  [WARN] 电脑接通电源后 $acSleepMins 分钟会自动睡眠（出门后电脑休眠会导致手机断联）" -ForegroundColor Yellow
} else {
    Write-Host "  [INFO] 无法读取电源睡眠设置（已跳过）" -ForegroundColor DarkGray
    $sleepOk = $true
}

# 5. SC Line APK availability
$apkItem = Find-CompanionApk
if ($null -ne $apkItem) {
    $mb = [Math]::Round($apkItem.Length / 1MB, 2)
    Write-Host "  [OK]   SC Line 安装包已就绪（$mb MB，可在网页左下角「手机伴侣」扫码下载）" -ForegroundColor Green
} else {
    Write-Host "  [INFO] 未找到本地 APK（如需手机扫码直下，可先双击 build-apk.bat 编译）" -ForegroundColor DarkGray
}

Write-Host "--------------------------------------------------" -ForegroundColor DarkGray

# Interactive 1-click fix with non-blocking countdown when warnings exist
if (-not $NonInteractive -and (-not $fwOk -or -not $sleepOk)) {
    $hints = @()
    if (-not $fwOk) { $hints += "[F] 一键放行防火墙 $Port 端口" }
    if (-not $sleepOk) { $hints += "[S] 关闭接电源自动睡眠" }
    if (-not $fwOk -and -not $sleepOk) { $hints += "[A] 两项一起修复" }
    $hints += "[回车 / ${CountdownSeconds}秒后自动跳过]"
    Write-Host ("  快捷修复：" + ($hints -join "  ")) -ForegroundColor Cyan

    $choice = ""
    try {
        $deadline = (Get-Date).AddSeconds($CountdownSeconds)
        while ((Get-Date) -lt $deadline) {
            if ([Console]::KeyAvailable) {
                $key = [Console]::ReadKey($true)
                $ch = ([string]$key.KeyChar).ToUpperInvariant()
                if ($key.Key -eq [ConsoleKey]::Enter) {
                    $choice = "SKIP"
                    break
                }
                if ($ch -in @("F", "S", "A")) {
                    $choice = $ch
                    break
                }
            }
            Start-Sleep -Milliseconds 150
        }
    } catch {
        # Redirected / non-interactive console stream: skip gracefully
        $choice = "SKIP"
    }

    if ($choice -eq "F" -and -not $fwOk) {
        [void](Enable-FirewallPort3000 -TargetPort $Port)
    } elseif ($choice -eq "S" -and -not $sleepOk) {
        [void](Disable-AcAutoSleep)
    } elseif ($choice -eq "A") {
        if (-not $fwOk) { [void](Enable-FirewallPort3000 -TargetPort $Port) }
        if (-not $sleepOk) { [void](Disable-AcAutoSleep) }
    }
    Write-Host ""
}

exit 0
