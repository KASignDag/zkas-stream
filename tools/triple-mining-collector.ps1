param(
  [string]$Endpoint = '',
  [string]$Secret = $env:TRIPLE_MINING_SECRET,
  [ValidateRange(5,60)][int]$IntervalSeconds = 15,
  [string]$WorkerIp = '',
  [switch]$Publish,
  [switch]$Once
)
$ErrorActionPreference = 'Stop'
$MetricsUrl = 'http://127.0.0.1:18119/metrics'
if ($Publish) {
  $uri = [Uri]$Endpoint
  if (!$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or $uri.AbsolutePath -ne '/api/triple-mining' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment) { throw 'Use an HTTPS triple-mining endpoint.' }
  if ([string]::IsNullOrWhiteSpace($Secret)) { throw 'Set TRIPLE_MINING_SECRET before publishing.' }
}
$previous = @{}
$active = @{}
$history = New-Object System.Collections.ArrayList
$bridgeIdentity = ''
$workTotal = 0.0
$ksWorkTotal = 0.0
$ksLastShareAt = $null
function Read-Series([string]$text, [string]$metric) {
  $rows = @()
  $pattern = '(?m)^' + [regex]::Escape($metric) + '\{([^\r\n]*)\}[ \t]+([0-9.eE+\-]+)[ \t]*\r?$'
  foreach ($m in [regex]::Matches($text,$pattern)) {
    $labels = @{}
    foreach ($label in [regex]::Matches($m.Groups[1].Value,'(\w+)="((?:[^"\\]|\\.)*)"')) {
      $labels[$label.Groups[1].Value] = $label.Groups[2].Value
    }
    $n = 0.0
    if ([double]::TryParse($m.Groups[2].Value,[Globalization.NumberStyles]::Float,[Globalization.CultureInfo]::InvariantCulture,[ref]$n) -and $n -ge 0 -and ![double]::IsInfinity($n) -and ![double]::IsNaN($n)) {
      $rows += [pscustomobject]@{ Labels=$labels; Value=$n }
    }
  }
  return $rows
}
function Worker-Max($rows) {
  $out = @{}
  foreach ($row in $rows) {
    if (!$row.Labels['worker'] -or !$row.Labels['wallet']) { continue }
    # A client can acquire a miner label after subscribing. Do not double-count
    # the same worker/session just because the miner label changes.
    $key = (@('instance','wallet','worker','ip') | ForEach-Object { [string]$row.Labels[$_] }) -join [char]31
    if (!$out.ContainsKey($key) -or $row.Value -gt $out[$key]) { $out[$key]=$row.Value }
  }
  return $out
}
function Is-KS7([string]$key) {
  $parts=$key.Split([char]31)
  return ($parts.Count -eq 4 -and $parts[2] -ceq 'KS7' -and (!$WorkerIp -or $parts[3] -eq $WorkerIp))
}
function Sum-Values($rows) {
  $sum=0.0
  foreach ($n in $rows) { $sum += [double]$n }
  return [math]::Round($sum,0)
}
Write-Host ('Triple mining collector (5559) · '+ $(if($Publish){'publishing aggregate data'}else{'local diagnostic only'}))
do {
  try {
    $listener = Get-NetTCPConnection -LocalPort 18119 -State Listen | Select-Object -First 1
    if (!$listener) { throw 'Triple metrics listener unavailable.' }
    $miningListener = Get-NetTCPConnection -LocalPort 5559 -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -eq $listener.OwningProcess } | Select-Object -First 1
    if (!$miningListener) { throw 'Metrics port 18119 is not owned by the bridge listening on 5559.' }
    $process = Get-Process -Id $listener.OwningProcess
    $identity = "$($process.Id):$($process.StartTime.ToUniversalTime().Ticks)"
    if ($identity -ne $bridgeIdentity) {
      $previous=@{}; $active=@{}; $history.Clear(); $workTotal=0.0; $ksWorkTotal=0.0; $ksLastShareAt=$null; $bridgeIdentity=$identity
    }
    $text = (Invoke-WebRequest -Uri $MetricsUrl -UseBasicParsing -TimeoutSec 10).Content
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()/1000.0
    $shares = Worker-Max @(Read-Series $text 'ks_valid_share_counter')
    $diff = Worker-Max @(Read-Series $text 'ks_valid_share_diff_counter')
    foreach ($key in @($diff.Keys)) {
      $v = [double]$diff[$key]
      if ($previous.ContainsKey($key) -and $v -ge $previous[$key]) {
        $delta = $v - $previous[$key]
        $workTotal += $delta
        if (Is-KS7 $key) { $ksWorkTotal += $delta; if($delta -gt 0){$ksLastShareAt=[long]($now*1000)} }
        if ($delta -gt 0) { $active[$key]=$now }
      }
    }
    $previous=$diff
    foreach ($key in @($active.Keys)) { if ($now-$active[$key] -gt 120) { $active.Remove($key) } }
    [void]$history.Add([pscustomobject]@{Time=$now; Work=$workTotal; KSWork=$ksWorkTotal})
    while ($history.Count -gt 1 -and $now-$history[0].Time -gt 600) { $history.RemoveAt(0) }
    $dt=$now-$history[0].Time
    $hashrate = if ($dt -ge 60 -and $diff.Count -gt 0) { [math]::Round(($workTotal-$history[0].Work)*1e9/$dt,0) } else { $null }
    $zrows=@(Read-Series $text 'ks_blocks_accepted_by_node')
    $krows=@(Read-Series $text 'ks_merged_parent_submit_total' | Where-Object {$_.Labels['outcome'] -eq 'accepted'})
    $brows=@(Read-Series $text 'ks_blockle_blocks_accepted_total')
    $snapshot=[ordered]@{
      schemaVersion=1
      sourcePort=5559
      workers=$(if($dt -ge 15){$active.Count}else{$null})
      hashrateHps=$hashrate
      acceptedShares=$(if($shares.Count -gt 0){Sum-Values $shares.Values}else{$null})
      zkasBlocks=$(if($zrows.Count -gt 0){Sum-Values (Worker-Max $zrows).Values}else{$null})
      kasBlocks=$(if($krows.Count -gt 0){Sum-Values @($krows | ForEach-Object {$_.Value})}elseif($brows.Count -gt 0){0}else{$null})
      blockBlocks=$(if($brows.Count -gt 0){Sum-Values @($brows | ForEach-Object {$_.Value})}else{$null})
    }
    $ksKeys=@($shares.Keys | Where-Object { Is-KS7 $_ })
    $ksDiffKeys=@($diff.Keys | Where-Object { Is-KS7 $_ })
    if ($ksKeys.Count -gt 0 -or $ksDiffKeys.Count -gt 0) {
      $ksActive=@($ksDiffKeys | Where-Object { $active.ContainsKey($_) }).Count -gt 0
      $rejected=@()
      foreach ($type in @('duplicate','invalid','stale','weak')) {
        $rows=Worker-Max @(Read-Series $text 'ks_invalid_share_counter' | Where-Object { $_.Labels['type'] -eq $type })
        foreach ($key in $rows.Keys) { if(Is-KS7 $key){ $rejected += $rows[$key] } }
      }
      $difficulty=Worker-Max @(Read-Series $text 'ks_worker_current_difficulty')
      $ksDifficulty=@($difficulty.Keys | Where-Object { Is-KS7 $_ } | ForEach-Object { $difficulty[$_] } | Where-Object { $_ -gt 0 })
      $ksHashrate=if($dt -ge 60 -and $ksDiffKeys.Count -gt 0){[math]::Round(($ksWorkTotal-$history[0].KSWork)*1e9/$dt,0)}else{$null}
      $start=Worker-Max @(Read-Series $text 'ks_worker_start_time')
      $ksStart=@($start.Keys | Where-Object { Is-KS7 $_ } | ForEach-Object { $start[$_] } | Where-Object { $_ -gt 0 -and $_ -le $now })
      $ksZ=Worker-Max $zrows
      $ksZKeys=@($ksZ.Keys | Where-Object { Is-KS7 $_ })
      # KAS accepted counter has zkas_wallet rather than wallet; normalize only locally.
      $kasByWorker=@(Read-Series $text 'ks_merged_kas_blocks_accepted_total' | Where-Object { $_.Labels['worker'] -ceq 'KS7' -and (!$WorkerIp -or $_.Labels['ip'] -eq $WorkerIp) })
      $snapshot.miner=[ordered]@{
        name='KS7'
        uptimeSeconds=$(if($ksActive -and $ksStart.Count -gt 0){[long][math]::Floor($now-($ksStart | Measure-Object -Maximum).Maximum)}else{$null})
        lastShareAt=$ksLastShareAt
        zkasBlocks=$(if($ksZKeys.Count -gt 0){Sum-Values @($ksZKeys | ForEach-Object { $ksZ[$_] })}elseif($snapshot.zkasBlocks -eq 0){0}else{$null})
        kasBlocks=$(if($kasByWorker.Count -gt 0){Sum-Values @($kasByWorker | ForEach-Object { $_.Value })}elseif($snapshot.kasBlocks -eq 0){0}else{$null})
        blockBlocks=$(if($snapshot.blockBlocks -eq 0){0}else{$null})
        status=$(if($ksActive){'mining'}elseif($dt -lt 120){'waiting'}else{'idle'})
        hashrateHps=$ksHashrate
        acceptedShares=$(if($ksKeys.Count -gt 0){Sum-Values @($ksKeys | ForEach-Object { $shares[$_] })}else{$null})
        rejectedShares=$(if($rejected.Count -gt 0){Sum-Values $rejected}else{$null})
        difficulty=$(if($ksDifficulty.Count -gt 0){($ksDifficulty | Measure-Object -Maximum).Maximum}else{$null})
      }
    }
    $json=$snapshot | ConvertTo-Json -Depth 4 -Compress
    Write-Host $json
    if($Publish) {
      Invoke-RestMethod -Uri $Endpoint -Method Post -Headers @{Authorization="Bearer $Secret"} -ContentType 'application/json' -Body $json -TimeoutSec 15 | Out-Null
    }
  } catch {
    Write-Warning ('Triple collector sample failed: '+ $_.Exception.Message)
    if ($Once) { throw }
  }
  if(!$Once) { Start-Sleep -Seconds $IntervalSeconds }
} while (!$Once)
