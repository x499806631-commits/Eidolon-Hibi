# Detect active Windows LAN and virtual-LAN (Tailscale / EasyTier / Oray / ZeroTier) IPv4 addresses
# and write them to deploy/host-addresses.json so the PC pairing modal can render 1-click QR codes.
param(
    [int]$Port = 3000,
    [string]$OutPath = (Join-Path $PSScriptRoot "host-addresses.json")
)

$ErrorActionPreference = "SilentlyContinue"

$ignoredPattern = "Loopback|vEthernet|WSL|Docker|Hyper-V|VMware|VirtualBox|Pseudo|Bluetooth|Teredo|isatap"
$vpnPattern = "Tailscale|EasyTier|ZeroTier|Oray|Pgy|蒲公英|WireGuard|Clash|Tun|VPN|utun"

$vpnList = @()
$lanList = @()
$seen = @{}

$addrs = Get-NetIPAddress -AddressFamily IPv4 | Where-Object {
    $_.IPAddress -and
    $_.IPAddress -notlike "127.*" -and
    $_.IPAddress -notlike "169.254.*" -and
    $_.InterfaceAlias -notmatch $ignoredPattern
}

foreach ($addr in $addrs) {
    $ip = $addr.IPAddress.Trim()
    if ($seen.ContainsKey($ip)) { continue }
    $seen[$ip] = $true

    $alias = $addr.InterfaceAlias.Trim()
    $octets = $ip.Split(".")
    $isCgnat = ($octets.Length -eq 4 -and [int]$octets[0] -eq 100 -and [int]$octets[1] -ge 64 -and [int]$octets[1] -le 127)
    $isVpn = ($alias -match $vpnPattern) -or $isCgnat

    $entry = [ordered]@{
        label = $alias
        url   = "http://${ip}:${Port}"
        kind  = if ($isVpn) { "vpn" } else { "lan" }
    }
    if ($isVpn) {
        $vpnList += $entry
    } else {
        $lanList += $entry
    }
}

$all = @($vpnList + $lanList)
$json = if ($all.Count -eq 0) { "[]" } elseif ($all.Count -eq 1) { "[" + ($all[0] | ConvertTo-Json -Compress) + "]" } else { $all | ConvertTo-Json -Compress }
[System.IO.File]::WriteAllText($OutPath, $json, (New-Object System.Text.UTF8Encoding($false)))
