$ErrorActionPreference = 'Stop'
$name = 'Tape and Chalk - paper performance'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe).Source
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
$command = "Set-Location -LiteralPath '$($root.Replace("'","''"))'; & '$($node.Replace("'","''"))' --import tsx cli/update-performance.ts --automatic; exit `$LASTEXITCODE"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $root -Argument ("-NoProfile -NonInteractive -WindowStyle Hidden -Command `"" + $command + "`"")
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $name -Trigger $trigger -Action $action -Settings $settings -Description 'Refresh the local paper ledger and publish results for the four-pair dashboard. No trades or Slack messages.'
