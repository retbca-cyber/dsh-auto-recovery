[CmdletBinding()]
param(
    [string]$DshHome = '',
    [string]$Profile = '',
    [string]$DshAppDir = '',
    [string]$Tarball = '',
    [switch]$AllowRunning
)

$ErrorActionPreference = 'Stop'

function Say([string]$Text, [string]$Color = 'Gray') {
    Write-Host $Text -ForegroundColor $Color
}

function Stop-Install([string]$Message) {
    Say ''
    Say "安装没有完成：$Message" 'Red'
    exit 1
}

Say ''
Say '==============================================' 'Cyan'
Say '  dsh-auto-recovery 一键安装' 'Cyan'
Say '  报错、断线、意外退出，让对话接着说。' 'Cyan'
Say '==============================================' 'Cyan'
Say ''

if ([string]::IsNullOrWhiteSpace($DshHome)) {
    if (-not [string]::IsNullOrWhiteSpace($env:DSH_HOME)) { $DshHome = $env:DSH_HOME }
    else { $DshHome = Join-Path $env:USERPROFILE '.dsh' }
}
if ([string]::IsNullOrWhiteSpace($Profile)) {
    if (-not [string]::IsNullOrWhiteSpace($env:DSH_PROFILE_DIR)) { $Profile = Split-Path -Path $env:DSH_PROFILE_DIR -Leaf }
    elseif (-not [string]::IsNullOrWhiteSpace($env:DSH_PROFILE)) { $Profile = $env:DSH_PROFILE }
    else { $Profile = 'desktop' }
}
if ($Profile -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' -or $Profile -match '\.\.') {
    Stop-Install "-Profile 名称无效：$Profile。只允许字母、数字、点、下划线和连字符，且不能包含路径。"
}

$DshHome = [IO.Path]::GetFullPath($DshHome)
$profileDir = Join-Path $DshHome ("profiles\" + $Profile)
$profileManifest = Join-Path $profileDir 'package.json'
if (-not (Test-Path -LiteralPath $profileManifest)) {
    if ($Profile -eq 'desktop') {
        Stop-Install "没有找到 DSH 桌面版配置档案：$profileManifest。请先打开一次 DeepSeek Harness 桌面版，完全退出后再运行本安装器。"
    }
    Stop-Install "没有找到 DSH 配置档案：$profileManifest。请检查 -Profile 或先初始化该配置档案。"
}
Say "DSH 配置档案：$profileDir" 'DarkGray'

# ---- Locate the package to install -------------------------------------------------

if ([string]::IsNullOrWhiteSpace($Tarball)) {
    $searchDirs = @($PSScriptRoot, (Join-Path $PSScriptRoot '..\dist'))
    foreach ($dir in $searchDirs) {
        if (-not (Test-Path -LiteralPath $dir)) { continue }
        # Pick the highest stable semver, not the most recently written file: a
        # stray older tarball touched by a rebuild must never be installed.
        $found = @(Get-ChildItem -LiteralPath $dir -Filter 'dsh-auto-recovery-*.tgz' -File -ErrorAction SilentlyContinue | ForEach-Object {
            if ($_.Name -match '^dsh-auto-recovery-(\d+\.\d+\.\d+)\.tgz$') {
                [pscustomobject]@{ File = $_; Version = [version]$Matches[1] }
            }
        } | Sort-Object Version -Descending)
        if ($found.Count -gt 0) {
            $Tarball = $found[0].File.FullName
            break
        }
    }
}
if ([string]::IsNullOrWhiteSpace($Tarball)) {
    Stop-Install '安装包里缺少 dsh-auto-recovery-*.tgz。请重新解压完整的安装包后再试。'
}
if (-not (Test-Path -LiteralPath $Tarball)) {
    Stop-Install "找不到插件安装文件：$Tarball"
}
$Tarball = (Resolve-Path -LiteralPath $Tarball).Path
Say "插件安装包：$Tarball" 'DarkGray'
$targetVersion = $null
if ([IO.Path]::GetFileName($Tarball) -match '^dsh-auto-recovery-(\d+\.\d+\.\d+)\.tgz$') {
    $targetVersion = $Matches[1]
}

# ---- Ask the user to quit DSH before modifying its desktop profile -------------------

$running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'DeepSeek Harness*' })
if ($running.Count -gt 0 -and -not $AllowRunning) {
    Say ''
    Say '检测到 DeepSeek Harness 正在运行。' 'Yellow'
    Say '为避免文件被占用或影响正在进行的对话，请先保存工作，并完全退出 DeepSeek Harness。' 'Yellow'
    while ($running.Count -gt 0) {
        $answer = Read-Host '退出后按回车继续；输入 Q 取消'
        if ($answer -match '^\s*[Qq]\s*$') {
            Say '已取消，没有修改任何文件。' 'Yellow'
            exit 2
        }
        Start-Sleep -Milliseconds 400
        $running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'DeepSeek Harness*' })
        if ($running.Count -gt 0) {
            Say "仍有 $($running.Count) 个 DeepSeek Harness 进程在运行，请将它们全部退出后再继续。" 'Yellow'
        }
    }
    Say 'DeepSeek Harness 已退出，准备安装。' 'Green'
}

# ---- Locate DSH application files ----------------------------------------------------

$appCandidates = @()
if (-not [string]::IsNullOrWhiteSpace($DshAppDir)) { $appCandidates += $DshAppDir }
if (-not [string]::IsNullOrWhiteSpace($env:DSH_APP_DIR)) { $appCandidates += $env:DSH_APP_DIR }

$regPaths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$apps = @()
foreach ($regPath in $regPaths) {
    $apps += @(Get-ItemProperty -Path $regPath -ErrorAction SilentlyContinue | Where-Object {
        $_.PSObject.Properties['DisplayName'] -and $_.DisplayName -match 'DeepSeek.*Harness'
    })
}
foreach ($app in $apps) {
    if ($app.PSObject.Properties['InstallLocation'] -and -not [string]::IsNullOrWhiteSpace([string]$app.InstallLocation)) {
        $installRoot = ([string]$app.InstallLocation).Trim().Trim('"')
        $appCandidates += (Join-Path $installRoot 'resources\app\dsh')
    }
    if ($app.PSObject.Properties['DisplayIcon'] -and -not [string]::IsNullOrWhiteSpace([string]$app.DisplayIcon)) {
        $iconPath = ([string]$app.DisplayIcon) -replace ',\s*-?\d+\s*$', ''
        $iconPath = $iconPath.Trim().Trim('"')
        if ($iconPath -match '\.exe$') {
            $appCandidates += (Join-Path (Split-Path -Path $iconPath -Parent) 'resources\app\dsh')
        }
    }
}

Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'DeepSeek Harness*' } | ForEach-Object {
    try {
        if ($_.Path) {
            $appCandidates += (Join-Path (Split-Path -Path $_.Path -Parent) 'resources\app\dsh')
        }
    } catch { }
}

$commonRoots = @()
if ($env:LOCALAPPDATA) { $commonRoots += (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness') }
if ($env:ProgramFiles) { $commonRoots += (Join-Path $env:ProgramFiles 'DeepSeek Harness') }
if (${env:ProgramFiles(x86)}) { $commonRoots += (Join-Path ${env:ProgramFiles(x86)} 'DeepSeek Harness') }
foreach ($root in $commonRoots) { $appCandidates += (Join-Path $root 'resources\app\dsh') }

$appDir = $null
$cliBin = $null
foreach ($candidate in $appCandidates) {
    if ([string]::IsNullOrWhiteSpace($candidate)) { continue }
    $expanded = [Environment]::ExpandEnvironmentVariables($candidate)
    $possibleCli = Join-Path $expanded 'node_modules\@deepseek-ai\dsh\lib\bin.js'
    if (Test-Path -LiteralPath $possibleCli) {
        $appDir = (Resolve-Path -LiteralPath $expanded).Path
        $cliBin = (Resolve-Path -LiteralPath $possibleCli).Path
        break
    }
}
if (-not $cliBin) {
    Stop-Install '没有自动找到 DeepSeek Harness 桌面版的安装位置。请确认桌面版已安装；如果安装在特殊位置，请使用 -DshAppDir 指定其 resources\app\dsh 文件夹。'
}
Say "DeepSeek Harness：$appDir" 'DarkGray'

# ---- Locate DSH's bundled Node and pnpm ----------------------------------------------

$resourcesRoot = Split-Path -Path (Split-Path -Path $appDir -Parent) -Parent
$nodeCandidates = @(
    (Join-Path $DshHome 'dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'),
    (Join-Path $resourcesRoot 'runtime\primary-runtime\dependencies\node\bin\node.exe'),
    (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe')
)
$nodeExe = $null
foreach ($candidate in $nodeCandidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) {
        $nodeExe = (Resolve-Path -LiteralPath $candidate).Path
        break
    }
}
if (-not $nodeExe) {
    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($nodeCommand) { $nodeExe = $nodeCommand.Source }
}
if (-not $nodeExe) {
    Stop-Install '没有找到可用的 Node 运行时。请确认 DeepSeek Harness 安装完整，然后重试。'
}

$pnpmCandidates = @()
$pnpmCandidates += (Join-Path $DshHome 'dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs')
$pnpmCandidates += (Join-Path $resourcesRoot 'runtime\primary-runtime\dependencies\pnpm\bin\pnpm.mjs')
$pnpmCandidates += (Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs')
$nodeDir = Split-Path -Path $nodeExe -Parent
$nodeHome = Split-Path -Path (Split-Path -Path $nodeDir -Parent) -Parent
if ($nodeHome) { $pnpmCandidates += (Join-Path $nodeHome 'pnpm\bin\pnpm.mjs') }
$pnpmMjs = $null
foreach ($candidate in $pnpmCandidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) {
        $pnpmMjs = (Resolve-Path -LiteralPath $candidate).Path
        break
    }
}
if (-not $pnpmMjs) {
    Stop-Install '没有找到 DSH 自带的 pnpm。请确认 DeepSeek Harness 安装完整，然后重试。'
}

$helper = Join-Path $PSScriptRoot 'dsh-plugin-helper.mjs'
if (-not (Test-Path -LiteralPath $helper)) {
    Stop-Install "安装包缺少辅助文件：$helper。请重新解压完整的安装包后再试。"
}
Say "安装运行时：$nodeExe" 'DarkGray'

# ---- Backup the three small profile control files ------------------------------------

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $profileDir ('.dsh-auto-recovery-installer-backup-' + $timestamp)
$pluginDir = Join-Path $profileDir 'node_modules\dsh-auto-recovery'
$hadPlugin = Test-Path -LiteralPath $pluginDir
$previousVersion = $null
if ($hadPlugin) {
    try {
        $previousVersion = (Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $pluginDir 'package.json') | ConvertFrom-Json).version
    } catch { }
}
try {
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
    foreach ($name in @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml')) {
        $source = Join-Path $profileDir $name
        if (Test-Path -LiteralPath $source) {
            Copy-Item -LiteralPath $source -Destination (Join-Path $backupDir $name) -Force
        }
    }
} catch {
    Stop-Install "无法备份配置档案，安装已取消：$($_.Exception.Message)"
}
Say "已备份配置：$backupDir" 'DarkGray'

function Restore-ProfileBackup([string]$Reason) {
    Say ''
    Say "安装未完成，正在回滚：$Reason" 'Yellow'
    try {
        foreach ($name in @('package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml')) {
            $saved = Join-Path $backupDir $name
            $dest = Join-Path $profileDir $name
            if (Test-Path -LiteralPath $saved) { Copy-Item -LiteralPath $saved -Destination $dest -Force }
            elseif (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }
        }
        # Only remove the package directory when it did not exist before; an
        # upgrade keeps the previous files in place and the restored manifest
        # plus lockfile point back at the previous version.
        if (-not $hadPlugin -and (Test-Path -LiteralPath $pluginDir)) {
            Remove-Item -LiteralPath $pluginDir -Recurse -Force
        }
        Say '已恢复安装前的配置档案（package.json / 锁文件）。' 'Yellow'
        Say "备份目录：$backupDir" 'DarkGray'
    } catch {
        Say "自动回滚失败：$($_.Exception.Message)。请手动用备份目录 $backupDir 恢复。" 'Red'
    }
}

# ---- Install through DSH's own plugin manager ----------------------------------------

Say ''
Say '正在安装到 DSH，请稍候……' 'Cyan'
$env:DSH_HOME = $DshHome
$env:DSH_CLI_BIN = $cliBin
$env:DSH_PNPM_MJS = $pnpmMjs
$tarballSpec = 'file:' + ($Tarball -replace '\\', '/')

Push-Location -LiteralPath $PSScriptRoot
try {
    & $nodeExe $helper 'plugin' '--profile' $Profile 'add' $tarballSpec '--ignore-scripts' '--reporter=append-only'
    $installExit = $LASTEXITCODE
} finally {
    Pop-Location
}
if ($installExit -ne 0) {
    Restore-ProfileBackup "DSH 插件管理器返回错误码 $installExit"
    Stop-Install "DSH 插件管理器返回错误码 $installExit。上面的输出或 $profileDir\.plugin-manager\logs 中有详细原因。"
}

# ---- Verify both the dependency and its bundle activation ---------------------------

try {
    $manifestAfter = Get-Content -Raw -Encoding UTF8 -LiteralPath $profileManifest | ConvertFrom-Json
    $dependency = $manifestAfter.dependencies.PSObject.Properties['dsh-auto-recovery']
    if (-not $dependency) { throw 'package.json 中没有 dsh-auto-recovery 依赖' }
    $bundles = @($manifestAfter.dsh.profile.bundles)
    if ($bundles -notcontains 'dsh-auto-recovery') { throw 'dsh.profile.bundles 中没有启用 dsh-auto-recovery' }
    $installedManifest = Join-Path $pluginDir 'package.json'
    if (-not (Test-Path -LiteralPath $installedManifest)) { throw '没有找到已安装的插件文件' }
    $installed = Get-Content -Raw -Encoding UTF8 -LiteralPath $installedManifest | ConvertFrom-Json
    if ($targetVersion -and [string]$installed.version -ne $targetVersion) {
        throw "已安装版本是 $($installed.version)，与安装包版本 $targetVersion 不一致"
    }
} catch {
    Restore-ProfileBackup "安装后校验失败：$($_.Exception.Message)"
    Stop-Install "安装后校验失败：$($_.Exception.Message)"
}

Say ''
Say '==============================================' 'Green'
if ($previousVersion -and $previousVersion -ne [string]$installed.version) {
    Say "  安装成功！dsh-auto-recovery $previousVersion → $($installed.version)" 'Green'
} else {
    Say "  安装成功！dsh-auto-recovery $($installed.version)" 'Green'
}
Say '==============================================' 'Green'
Say ''
Say '接下来只需两步：' 'White'
Say '  1. 重新打开 DeepSeek Harness。' 'White'
Say '  2. 进入「设置 → 自动恢复」，确认开关已经打开。' 'White'
Say ''
Say '默认值：报错后自动恢复已开启，每次故障最多尝试 2 次；意外中断后自动恢复默认关闭。' 'DarkGray'
Say '如果同时在用官方 dsh-session-auto-resume，请只保留一个意外中断恢复负责方。' 'DarkGray'
Say ''
exit 0
