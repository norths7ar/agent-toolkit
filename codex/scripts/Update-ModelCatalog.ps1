#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$CodexRoot = $(if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }),
    [string]$CodexExecutable,
    [switch]$Check,
    [switch]$ForceCheck,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Text.UTF8Encoding]::new($false)
if (Get-Variable -Name PSStyle -ErrorAction SilentlyContinue) {
    $PSStyle.OutputRendering = 'PlainText'
}

$CodexRoot = [IO.Path]::GetFullPath($CodexRoot)
$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$promptRoot = Join-Path $repoRoot 'codex/instructions/base-instructions'
$mutex = $null
$ownsMutex = $false
$stage = $null
$fetchedOfficial = $false
$keepStage = $false
$logs = [Collections.Generic.List[string]]::new()
$jsonEmitted = $false
$failureDetails = @()
$promptChangeDetails = @()
$promptChangeSummary = ''
$snapshotDetails = @()

function Add-Log([string]$Text) {
    if ([string]::IsNullOrEmpty($Text)) { return }
    foreach ($line in ($Text -split "\r?\n")) {
        if ($line -eq '') { continue }
        $logs.Add($line)
        if (-not $Json) { Write-Output $line }
    }
}

function Emit-JsonResult([string]$State, [string]$Summary, [string[]]$Details = @()) {
    if (-not $Json) { return }
    $script:jsonEmitted = $true
    $payload = [ordered]@{
        state = $State
        summary = $Summary
        details = @(@($snapshotDetails) + @($promptChangeDetails) + @($Details) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
        logs = @($logs)
    }
    Write-Output ($payload | ConvertTo-Json -Depth 10 -Compress)
}

function Get-FileDigest([string]$Path) {
    if (Test-Path -LiteralPath $Path -PathType Leaf) {
        return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
    }
    return $null
}

function Save-OfficialPromptChanges([string]$PreviousPath, [array]$Models, [string]$ReportRoot, [string]$FetchedAt) {
    if (-not (Test-Path -LiteralPath $PreviousPath -PathType Leaf)) { return }
    $previous = @{}
    foreach ($model in (Get-Content -LiteralPath $PreviousPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable).models) {
        $previous[$model.slug] = $model
    }
    $changedModels = @($Models | Where-Object {
            $previous.ContainsKey($_.slug) -and
            $previous[$_.slug].model_messages.instructions_template -cne $_.model_messages.instructions_template
        } | Sort-Object slug)
    if (-not $changedModels.Count) { return }

    New-Item -ItemType Directory -Path $reportRoot -Force | Out-Null
    $report = [Collections.Generic.List[string]]::new()
    $report.Add('# 官方提示词变化')
    $report.Add('')
    $report.Add('比较上次保存的官方目录与本次获取的官方目录，仅列出已有模型。此报告未合并或修改仓库 override 模板。')
    $report.Add('')
    $report.Add('获取时间：' + $FetchedAt)
    # Git diff uses exit code 1 for differences, not failure.
    $PSNativeCommandUseErrorActionPreference = $false
    $index = 0
    foreach ($model in $changedModels) {
        $index++
        $beforeName = '{0:D2}-before.md' -f $index
        $afterName = '{0:D2}-after.md' -f $index
        $diffName = '{0:D2}-changes.diff' -f $index
        $beforePath = Join-Path $reportRoot $beforeName
        $afterPath = Join-Path $reportRoot $afterName
        [IO.File]::WriteAllText($beforePath, [string]$previous[$model.slug].model_messages.instructions_template, [Text.UTF8Encoding]::new($false))
        [IO.File]::WriteAllText($afterPath, [string]$model.model_messages.instructions_template, [Text.UTF8Encoding]::new($false))
        $diff = & git -c core.autocrlf=false diff --no-index --no-color --no-ext-diff --text -- $beforePath $afterPath
        $diffExitCode = $LASTEXITCODE
        if ($diffExitCode -notin 0, 1) { throw "Cannot generate official prompt diff for $($model.slug). Snapshots: $reportRoot" }
        [IO.File]::WriteAllText((Join-Path $reportRoot $diffName), ($diff -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
        $report.Add('')
        $report.Add("## $($model.slug)")
        $report.Add('')
        $report.Add("[旧版原文]($beforeName) · [新版原文]($afterName) · [差异]($diffName)")
    }
    $reportPath = Join-Path $reportRoot 'README.md'
    [IO.File]::WriteAllText($reportPath, ($report -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
    return [pscustomobject]@{ Models = @($changedModels.slug); ReportPath = $reportPath }
}

# Field-level reports deliberately describe data, without interpreting model capabilities.
function Get-CatalogFieldChange($Before, $After, [string]$Path = '') {
    if ($Before -is [Collections.IDictionary] -and $After -is [Collections.IDictionary]) {
        foreach ($key in (@(@($Before.Keys) + @($After.Keys)) | Sort-Object -Unique)) {
            $field = if ($Path) { "$Path.$key" } else { $key }
            if (-not $Before.Contains($key) -or -not $After.Contains($key)) {
                [pscustomobject]@{
                    field = $field
                    beforeExists = $Before.Contains($key)
                    afterExists = $After.Contains($key)
                    before = $Before[$key]
                    after = $After[$key]
                }
            }
            else { Get-CatalogFieldChange -Before $Before[$key] -After $After[$key] -Path $field }
        }
        return
    }
    if ((ConvertTo-Json -InputObject $Before -Depth 100 -Compress) -cne (ConvertTo-Json -InputObject $After -Depth 100 -Compress)) {
        [pscustomobject]@{ field = $Path; beforeExists = $true; afterExists = $true; before = $Before; after = $After }
    }
}

function Save-CatalogReport([string]$PreviousPath, [string]$CurrentPath, [string]$ReportRoot, [string]$Title, [string]$FetchedAt) {
    New-Item -ItemType Directory -Path $ReportRoot -Force | Out-Null
    $beforePath = Join-Path $ReportRoot 'before.json'
    $afterPath = Join-Path $ReportRoot 'after.json'
    $hasBaseline = Test-Path -LiteralPath $PreviousPath -PathType Leaf
    if ($hasBaseline) { Copy-Item -LiteralPath $PreviousPath -Destination $beforePath }
    else { [IO.File]::WriteAllText($beforePath, '{"models":[]}', [Text.UTF8Encoding]::new($false)) }
    Copy-Item -LiteralPath $CurrentPath -Destination $afterPath
    $oldModels = @{}
    foreach ($model in (Get-Content -LiteralPath $beforePath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable).models) {
        $oldModels[$model.slug] = $model
    }
    $newModels = @{}
    foreach ($model in (Get-Content -LiteralPath $afterPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable).models) {
        $newModels[$model.slug] = $model
    }
    $changes = @(foreach ($slug in (@(@($oldModels.Keys) + @($newModels.Keys)) | Sort-Object -Unique)) {
            $fields = @(Get-CatalogFieldChange -Before $oldModels[$slug] -After $newModels[$slug])
            if ($fields.Count) {
                [pscustomobject]@{ model = $slug; beforeExists = $oldModels.ContainsKey($slug); afterExists = $newModels.ContainsKey($slug); fields = $fields }
            }
        })
    $report = [Collections.Generic.List[string]]::new()
    $report.Add("# $Title")
    $report.Add('')
    $report.Add("快照获取时间：$FetchedAt")
    $report.Add('')
    $report.Add('[旧目录](before.json) · [新目录](after.json) · [完整差异](changes.diff) · [结构化字段差异](changes.json)')
    if (-not $hasBaseline) { $report.Add('没有旧目录，以下以空目录为基线。') }
    if (-not $changes.Count) { $report.Add('没有字段变化。') }
    foreach ($change in $changes) {
        $report.Add('')
        $report.Add("## $($change.model)")
        if (-not $change.beforeExists) { $report.Add('新增模型。') }
        elseif (-not $change.afterExists) { $report.Add('移除模型。') }
        foreach ($field in $change.fields) {
            $report.Add('')
            $report.Add("### $($field.field)")
            $report.Add('')
            $report.Add($(if ($field.beforeExists) { '旧值：' } else { '旧值（字段不存在）：' }))
            $report.Add('````json')
            $report.Add((ConvertTo-Json -InputObject $field.before -Depth 100))
            $report.Add('````')
            $report.Add('')
            $report.Add($(if ($field.afterExists) { '新值：' } else { '新值（字段不存在）：' }))
            $report.Add('````json')
            $report.Add((ConvertTo-Json -InputObject $field.after -Depth 100))
            $report.Add('````')
        }
    }
    $PSNativeCommandUseErrorActionPreference = $false
    $diff = & git -c core.autocrlf=false diff --no-index --no-color --no-ext-diff --text -- $beforePath $afterPath
    if ($LASTEXITCODE -notin 0, 1) { throw "Cannot generate catalog diff: $ReportRoot" }
    [IO.File]::WriteAllText((Join-Path $ReportRoot 'changes.diff'), ($diff -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $ReportRoot 'changes.json'), (ConvertTo-Json -InputObject $changes -Depth 100) + "`n", [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $ReportRoot 'README.md'), ($report -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
    return $changes
}

function Resolve-CodexExecutable {
    if ($CodexExecutable) { return $CodexExecutable }
    $candidates = @($env:CODEX_CLI_PATH)
    $configPath = Join-Path $CodexRoot 'config.toml'
    if (Test-Path -LiteralPath $configPath) {
        $config = [IO.File]::ReadAllText($configPath)
        $match = [regex]::Match($config, '(?m)^CODEX_CLI_PATH\s*=\s*(?<value>''[^'']+''|"(?:[^"\\]|\\.)+")\s*$')
        if ($match.Success) {
            $value = $match.Groups['value'].Value
            $candidates += $(if ($value.StartsWith("'")) { $value.Substring(1, $value.Length - 2) } else { $value | ConvertFrom-Json })
        }
    }
    $command = Get-Command codex -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { $candidates += $command.Source }
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) { return $candidate }
    }
    throw 'Cannot locate Codex. Open the Codex app once, or pass -CodexExecutable with its executable path.'
}

function Publish-File([string]$Source, [string]$Destination) {
    New-Item -ItemType Directory -Path (Split-Path $Destination -Parent) -Force | Out-Null
    # Replacement must be staged on the destination volume, not the repository drive.
    $pending = "$Destination.$([guid]::NewGuid().ToString('N')).pending"
    try {
        [IO.File]::Copy($Source, $pending)
        if (Test-Path -LiteralPath $Destination) {
            [IO.File]::Replace($pending, $Destination, [NullString]::Value)
        }
        else { [IO.File]::Move($pending, $Destination) }
    }
    finally {
        if (Test-Path -LiteralPath $pending) { Remove-Item -LiteralPath $pending }
    }
}

function Publish-CatalogReport([ValidateSet('latest-check', 'last-refresh')][string]$Slot) {
    $destination = [IO.Path]::GetFullPath((Join-Path $reportStore $Slot))
    $source = [IO.Path]::GetFullPath($reportRoot)
    $backup = [IO.Path]::GetFullPath((Join-Path $stage 'previous-report'))
    $stagePrefix = [IO.Path]::GetFullPath($stage).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $storePrefix = [IO.Path]::GetFullPath($reportStore).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    if (-not $source.StartsWith($stagePrefix, [StringComparison]::OrdinalIgnoreCase) -or
        -not $backup.StartsWith($stagePrefix, [StringComparison]::OrdinalIgnoreCase) -or
        -not $destination.StartsWith($storePrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Report publication paths are outside their working directories.'
    }
    New-Item -ItemType Directory -Path $reportStore -Force | Out-Null
    $hadPrevious = Test-Path -LiteralPath $destination
    $installed = $false
    if ($hadPrevious) { [IO.Directory]::Move($destination, $backup) }
    try {
        [IO.Directory]::Move($source, $destination)
        $installed = $true
        if ($Slot -eq 'latest-check') { Publish-File $previewPath $cachePath }
    }
    catch {
        # Restore the report together with its unchanged cache index on failure.
        if ($installed) { [IO.Directory]::Move($destination, $source) }
        if ($hadPrevious) { [IO.Directory]::Move($backup, $destination) }
        throw
    }
}

try {
    if ($ForceCheck -and -not $Check) { throw '-ForceCheck must be used with -Check.' }
    $rootHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($CodexRoot.ToLowerInvariant())))
    $mutex = [Threading.Mutex]::new($false, "Local\CodexModelCatalog-$rootHash")
    try { $ownsMutex = $mutex.WaitOne(0) }
    catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (-not $ownsMutex) { throw 'Another model catalog refresh is running. Wait for it to finish.' }

    $bindingPath = Join-Path $promptRoot 'bindings.json'
    if (-not (Test-Path -LiteralPath $bindingPath)) {
        throw 'Repository bindings.json is missing.'
    }
    $bindings = Get-Content -LiteralPath $bindingPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
    if ($bindings -isnot [Collections.IDictionary] -or -not $bindings.Count) { throw 'Repository bindings must be a nonempty model-to-Markdown mapping.' }
    $filenames = @($bindings.Values | Sort-Object -Unique)
    foreach ($name in $filenames) {
        if ($name -isnot [string] -or $name -notmatch '^[^/\\:]+\.md$' -or $name -match '^\.\.') { throw 'Bindings must reference Markdown filenames inside the repository prompt directory.' }
        if (-not (Test-Path -LiteralPath (Join-Path $promptRoot $name) -PathType Leaf)) { throw "Bound prompt is missing: $name" }
    }

    $stage = Join-Path $repoRoot ('.tmp/{0}-refresh-model-catalog-{1}' -f (Get-Date -Format yyyyMMdd), [guid]::NewGuid().ToString('N'))
    $stagedHome = Join-Path $stage 'generated'
    $backupRoot = Join-Path $stage 'before'
    New-Item -ItemType Directory -Path $stagedHome, $backupRoot -Force | Out-Null
    $locations = @{
        'model-catalog.json' = Join-Path $CodexRoot 'model-catalog.json'
        'official-model-catalog.json' = Join-Path $repoRoot 'codex/.local/official-model-catalog.json'
        'model-catalog.state.json' = Join-Path $repoRoot 'codex/.local/model-catalog.state.json'
    }
    $paths = @($locations.Keys)
    $sourceDigests = @{}
    foreach ($name in (@('bindings.json') + $filenames)) {
        $sourceDigests[$name] = Get-FileDigest (Join-Path $promptRoot $name)
    }
    $digests = @{}
    foreach ($relative in $paths) {
        $path = $locations[$relative]
        $digests[$relative] = Get-FileDigest $path
        if ($digests[$relative]) {
            $backup = Join-Path $backupRoot $relative
            New-Item -ItemType Directory -Path (Split-Path $backup) -Force | Out-Null
            Copy-Item -LiteralPath $path -Destination $backup
            if ($relative -ne 'official-model-catalog.json') {
                Copy-Item -LiteralPath $backup -Destination (Join-Path $stagedHome $relative)
            }
        }
    }

    $cachePath = Join-Path $repoRoot "codex/.local/model-catalog-preview-$rootHash.json"
    $reportStore = Join-Path $repoRoot "codex/.local/model-catalog-reports-$rootHash"
    $preview = $null
    if (Test-Path -LiteralPath $cachePath) {
        try {
            $preview = Get-Content -LiteralPath $cachePath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
            $preview.fetchedAt = ([DateTimeOffset]$preview.fetchedAt).ToString('o')
            $snapshotDetails = @("上次检查快照获取时间：$($preview.fetchedAt)", "上次检查报告：$($preview.reportPath)")
        }
        catch {
            if (-not $ForceCheck) { throw '无法读取检查缓存，请点击「强制重新检查」。' }
            $preview = $null
        }
    }
    $exe = Resolve-CodexExecutable
    $versionOutput = & $exe --version 2>&1
    if ($LASTEXITCODE -ne 0) { throw 'Codex version query failed.' }
    $versionMatch = [regex]::Match(($versionOutput -join "`n"), 'codex-cli\s+(\d+\.\d+\.\d+)')
    if (-not $versionMatch.Success) { throw 'Codex did not report a recognizable CLI version.' }
    $version = $versionMatch.Groups[1].Value
    $requestSource = [ordered]@{
        originator = 'Codex Desktop'
        clientVersion = $version
        userAgent = "codex_cli_rs/$version"
    }
    $sourceMatches = $preview -and $preview.source -and
        $preview.source.originator -ceq $requestSource.originator -and
        $preview.source.clientVersion -ceq $requestSource.clientVersion -and
        $preview.source.userAgent -ceq $requestSource.userAgent
    if ($preview -and -not $sourceMatches) {
        if (-not $Check) { throw '检查快照的客户端来源缺失或已变化，请先点击「检查更新」，再刷新。' }
        Add-Log '检查缓存的客户端来源缺失或已变化，本次重新获取 Codex Desktop 目录。'
        $preview = $null
    }
    if (-not $Check -and -not $preview) { throw '尚无已检查的目录快照，请先点击「检查更新」。' }
    $fetch = $Check -and ($ForceCheck -or -not $preview -or ([DateTimeOffset]::UtcNow - [DateTimeOffset]::Parse($preview.fetchedAt)).TotalHours -ge 12)
    if ($fetch) {
        Add-Log "Fetching official model catalog (Codex Desktop, Codex $version)..."
        try { $auth = Get-Content -LiteralPath (Join-Path $CodexRoot 'auth.json') -Raw -Encoding utf8 | ConvertFrom-Json }
        catch { throw 'Cannot read Codex login credentials. Sign in to the Codex app, then retry.' }
        if (-not $auth.tokens.access_token -or -not $auth.tokens.account_id) {
            throw 'No saved ChatGPT login is available. Sign in to the Codex app, then retry.'
        }
        $headers = @{
            Authorization = 'Bearer ' + $auth.tokens.access_token
            'ChatGPT-Account-Id' = $auth.tokens.account_id
            Originator = $requestSource.originator
            'User-Agent' = $requestSource.userAgent
        }
        try {
            $response = Invoke-WebRequest -Uri "https://chatgpt.com/backend-api/codex/models?client_version=$version" -Headers $headers -MaximumRedirection 0 -TimeoutSec 60 -SkipHttpErrorCheck
        }
        catch { throw 'Official model catalog request failed (network, TLS, timeout, or redirect). Existing catalog retained.' }
        finally { $headers = $null; $auth = $null }
        if ($response.StatusCode -eq 401) { throw 'Codex login has expired. Sign in again in Codex, then retry; no credentials were changed.' }
        if ($response.StatusCode -ne 200) { throw "Official model catalog returned HTTP $($response.StatusCode). Existing catalog retained." }
        try { $upstream = $response.Content | ConvertFrom-Json -AsHashtable }
        catch { throw 'Official model catalog was not valid JSON. Existing catalog retained.' }
        if ($upstream.models -isnot [array] -or -not $upstream.models.Count) { throw 'Official model catalog was empty or malformed. Existing catalog retained.' }
        $officialPath = Join-Path $stage 'official-model-catalog.json'
        [IO.File]::WriteAllText($officialPath, ([ordered]@{ source = $requestSource; models = $upstream.models } | ConvertTo-Json -Depth 100) + "`n", [Text.UTF8Encoding]::new($false))
        $fetchedAt = [DateTimeOffset]::Now.ToString('o')
    }
    else {
        $officialPath = Join-Path $stage 'official-model-catalog.json'
        if (-not (Test-Path -LiteralPath $preview.snapshotPath -PathType Leaf)) { throw '已检查的快照文件不存在，请点击「强制重新检查」。' }
        Copy-Item -LiteralPath $preview.snapshotPath -Destination $officialPath
        if ((Get-FileDigest $officialPath) -ne $preview.snapshotSha256) { throw '已检查的快照被修改，请点击「强制重新检查」。' }
        $upstream = Get-Content -LiteralPath $officialPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
        $fetchedAt = $preview.fetchedAt
        Add-Log $(if ($Check) { '复用 12 小时内的已检查快照。' } else { '刷新使用上次检查的快照，不重新获取官方目录。' })
    }
    $fetchedOfficial = $true

    # Build reports in isolation, then replace only the successful operation's slot.
    $reportRoot = Join-Path $stage 'report'
    $reportSlot = if ($Check) { 'latest-check' } else { 'last-refresh' }
    $publishedReportRoot = Join-Path $reportStore $reportSlot
    $publishedReportPath = Join-Path $publishedReportRoot 'README.md'
    $officialReportRoot = Join-Path $reportRoot 'official'
    $previousOfficialPath = Join-Path $backupRoot 'official-model-catalog.json'
    $baselineSource = $null
    if (Test-Path -LiteralPath $previousOfficialPath) {
        $baselineSource = (Get-Content -LiteralPath $previousOfficialPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable).source
    }
    $sourceNote = "请求来源：$($requestSource.originator)；客户端版本：$version；User-Agent：$($requestSource.userAgent)。"
    if ((Test-Path -LiteralPath $previousOfficialPath) -and $baselineSource.originator -cne $requestSource.originator) {
        $oldOriginator = if ($baselineSource.originator) { $baselineSource.originator } else { '未记录（旧脚本使用 codex_cli_rs）' }
        $sourceNote += " 来源切换：$oldOriginator → $($requestSource.originator)；以下差异包含来源切换，不应全部解释为同一来源的官方更新。"
    }
    $officialChanges = @(Save-CatalogReport -PreviousPath $previousOfficialPath -CurrentPath $officialPath -ReportRoot $officialReportRoot -Title '官方模型目录字段差异' -FetchedAt $fetchedAt)
    $reportPath = Join-Path $reportRoot 'README.md'
    $operationTime = [DateTimeOffset]::Now.ToString('o')
    $reportLines = @("# Codex 模型目录$(if ($Check) { '检查' } else { '刷新' })", '', "快照获取时间：$fetchedAt", "$(if ($Check) { '检查' } else { '刷新' })时间：$operationTime", '', '[官方字段差异](official/README.md) · [官方快照](official/after.json)', '', '官方差异以最后一次成功刷新保存的官方目录为基线；生成目录差异包含当前仓库 override。')
    $reportLines += @('', $sourceNote)
    [IO.File]::WriteAllText($reportPath, ($reportLines -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
    $snapshotDetails = @("快照获取时间：$fetchedAt", "快照来源：$(if ($fetch) { '本次在线获取' } else { '复用已检查快照' })", "目录差异报告：$publishedReportPath")
    $snapshotDetails += $sourceNote
    $lastRefreshPath = Join-Path $reportStore 'last-refresh/README.md'
    if ($Check -and (Test-Path -LiteralPath $lastRefreshPath)) { $snapshotDetails += "最近一次刷新记录：$lastRefreshPath" }
    foreach ($change in $officialChanges) {
        $snapshotDetails += "官方字段变化（$($change.model)）：$($change.fields.field -join ', ')"
    }
    foreach ($detail in $snapshotDetails) { Add-Log $detail }
    $nextPreview = [ordered]@{
        source = $requestSource
        fetchedAt = $fetchedAt
        snapshotPath = Join-Path $publishedReportRoot 'official/after.json'
        snapshotSha256 = Get-FileDigest $officialPath
        reportPath = $publishedReportPath
    }
    $previewPath = Join-Path $stage 'preview.json'
    [IO.File]::WriteAllText($previewPath, ($nextPreview | ConvertTo-Json) + "`n", [Text.UTF8Encoding]::new($false))

    # Compare upstream text before Prepare-ModelCatalog replaces it with overrides.
    $promptChanges = Save-OfficialPromptChanges -PreviousPath $previousOfficialPath -Models $upstream.models -ReportRoot (Join-Path $reportRoot 'prompts') -FetchedAt $fetchedAt
    if ($promptChanges) {
        [IO.File]::AppendAllText($reportPath, "`n[官方主提示词原文与差异](prompts/README.md)`n", [Text.UTF8Encoding]::new($false))
        $promptChangeSummary = "已有模型的官方提示词发生变化：$($promptChanges.Models -join ', ')；未自动合并到 override。"
        $promptChangeDetails = @($promptChangeSummary, "官方提示词差异与前后原文：$(Join-Path $publishedReportRoot 'prompts/README.md')")
    }
    elseif (-not (Test-Path -LiteralPath $previousOfficialPath)) {
        $promptChangeDetails = @('没有上次官方目录，无法比较已有模型的官方提示词；成功刷新后建立比较基线。')
    }
    foreach ($detail in $promptChangeDetails) { Add-Log $detail }

    $oldModels = @{}
    $previousPath = Join-Path $backupRoot 'model-catalog.json'
    if (-not (Test-Path -LiteralPath $previousPath)) {
        $previousPath = Join-Path $backupRoot 'official-model-catalog.json'
    }
    if (Test-Path -LiteralPath $previousPath) {
        foreach ($model in (Get-Content -LiteralPath $previousPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable).models) {
            $oldModels[$model.slug] = $model
        }
    }

    $unboundVisible = @($upstream.models | Where-Object { -not $bindings.Contains($_.slug) -and $_.visibility -ne 'hide' } | ForEach-Object { $_.slug } | Sort-Object)
    $hiddenKept = @($upstream.models | Where-Object { -not $bindings.Contains($_.slug) -and $_.visibility -eq 'hide' } | ForEach-Object { $_.slug } | Sort-Object)
    $upstreamIds = @($upstream.models | ForEach-Object { $_.slug })
    $addedFromPrev = @($upstreamIds | Where-Object { -not $oldModels.ContainsKey($_) } | Sort-Object)
    $removedFromPrev = @($oldModels.Keys | Where-Object { $_ -notin $upstreamIds } | Sort-Object)

    if ($unboundVisible.Count -gt 0) {
        if ($addedFromPrev.Count) { Add-Log ("Added: " + ($addedFromPrev -join ', ')) }
        if ($removedFromPrev.Count) { Add-Log ("Removed from official catalog: " + ($removedFromPrev -join ', ')) }
        if ($hiddenKept.Count) { Add-Log ("Hidden official models kept as-is: " + ($hiddenKept -join ', ')) }
        Add-Log ("Unbound visible models (action required): " + ($unboundVisible -join ', '))
        $retainedSnapshot = if ($Check) { $nextPreview.snapshotPath } else { $officialPath }
        Add-Log "Fetched official snapshot: $retainedSnapshot"

        $details = [Collections.Generic.List[string]]::new()
        $details.Add("未绑定可见模型（需先处理 bindings.json）：$($unboundVisible -join ', ')")
        if ($addedFromPrev.Count) { $details.Add("新增官方模型：$($addedFromPrev -join ', ')") }
        if ($removedFromPrev.Count) { $details.Add("官方已移除模型：$($removedFromPrev -join ', ')") }
        if ($hiddenKept.Count) { $details.Add("隐藏模型原样保留：$($hiddenKept -join ', ')") }
        $details.Add("已保存官方目录快照：$retainedSnapshot")

        if ($Check) {
            Publish-CatalogReport -Slot 'latest-check'
            $summary = "发现未绑定的可见模型：$($unboundVisible -join ', ')；请先编辑 bindings.json 后再刷新目录。"
            if ($promptChangeSummary) { $summary += " $promptChangeSummary" }
            Add-Log $summary
            Add-Log 'Preview only; no Codex files changed.'
            Emit-JsonResult -State 'warning' -Summary $summary -Details $details
            return
        }
        $failureDetails = @($details)
        throw "已拦截刷新：存在未绑定的可见模型（$($unboundVisible -join ', ')），请先编辑 codex/instructions/base-instructions/bindings.json 后再试。"
    }

    $prepArgs = @{
        CodexRoot = $stagedHome
        SourceCatalog = $officialPath
        StatePath = (Join-Path $stagedHome 'model-catalog.state.json')
    }
    $prepOutput = & (Join-Path $PSScriptRoot 'Prepare-ModelCatalog.ps1') @prepArgs 3>&1
    foreach ($entry in $prepOutput) { Add-Log ($entry.ToString()) }

    $generatedPath = Join-Path $stagedHome 'model-catalog.json'
    $generated = Get-Content -LiteralPath $generatedPath -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
    $generatedChanges = @(Save-CatalogReport -PreviousPath $previousPath -CurrentPath $generatedPath -ReportRoot (Join-Path $reportRoot 'generated') -Title '生成目录字段差异（含仓库 override）' -FetchedAt $fetchedAt)
    [IO.File]::AppendAllText($reportPath, "`n[生成目录字段差异](generated/README.md)`n", [Text.UTF8Encoding]::new($false))
    $added = [Collections.Generic.List[string]]::new()
    $updated = [Collections.Generic.List[string]]::new()
    $removed = [Collections.Generic.List[string]]::new()
    $newIds = @($generated.models | ForEach-Object { $_.slug })
    foreach ($model in $generated.models) {
        if (-not $oldModels.ContainsKey($model.slug)) {
            $added.Add($model.slug)
            Add-Log "Added: $($model.slug)"
        }
        elseif ($model.slug -in $generatedChanges.model) {
            $updated.Add($model.slug)
            Add-Log "Updated: $($model.slug)"
        }
    }
    foreach ($slug in ($oldModels.Keys | Sort-Object)) {
        if ($slug -notin $newIds) {
            $removed.Add($slug)
            Add-Log "Removed from official catalog: $slug (any repository binding is retained)."
        }
    }
    foreach ($relative in $paths) {
        if ((Get-FileDigest $locations[$relative]) -ne $digests[$relative]) { throw "Local input changed during refresh: $relative. Retry after editing finishes." }
    }
    foreach ($name in $sourceDigests.Keys) {
        if ((Get-FileDigest (Join-Path $promptRoot $name)) -ne $sourceDigests[$name]) { throw "Repository input changed during refresh: $name. Retry after editing finishes." }
    }

    $changed = (Get-FileDigest $generatedPath) -ne $digests['model-catalog.json']
    $boundCount = @($generated.models | Where-Object { $bindings.Contains($_.slug) }).Count
    Add-Log "Result: $($generated.models.Count) models ($boundCount bound, $($hiddenKept.Count) hidden kept as-is); catalog changed=$changed."

    $changeParts = [Collections.Generic.List[string]]::new()
    if ($added.Count) { $changeParts.Add("新增 $($added.Count) 个") }
    if ($updated.Count) { $changeParts.Add("更新 $($updated.Count) 个") }
    if ($removed.Count) { $changeParts.Add("移除 $($removed.Count) 个") }
    if ($changed -and -not $changeParts.Count) { $changeParts.Add('目录内容有变更') }

    $details = [Collections.Generic.List[string]]::new()
    if ($added.Count) { $details.Add("新增模型：$($added -join ', ')") }
    if ($updated.Count) { $details.Add("更新模型：$($updated -join ', ')") }
    if ($removed.Count) { $details.Add("官方已移除：$($removed -join ', ')") }
    if ($hiddenKept.Count) { $details.Add("隐藏模型原样保留：$($hiddenKept -join ', ')") }

    if ($Check) {
        Publish-CatalogReport -Slot 'latest-check'
        if ($changed) {
            $state = 'warning'
            $summary = "检测到目录变更（$($changeParts -join '、')），当前仅检查未写入；确认后点击「刷新模型目录」生效。"
        }
        elseif ($promptChanges) {
            $state = 'warning'
            $summary = '自定义模型目录无需更新。'
        }
        else {
            $state = 'success'
            $summary = "已是最新（$($generated.models.Count) 个模型，$boundCount 个已绑定，$($hiddenKept.Count) 个隐藏模型原样保留）。"
        }
        if ($promptChangeSummary) { $summary += " $promptChangeSummary" }
        Add-Log 'Preview only; no Codex files changed.'
        Emit-JsonResult -State $state -Summary $summary -Details $details
        return
    }

    $summary = if ($changed) {
        "模型目录已更新（$($changeParts -join '、')），重启 Codex 后生效。"
    }
    else {
        "模型目录已是最新（$($generated.models.Count) 个模型），无需重启 Codex。"
    }
    $state = 'success'
    if ($promptChangeSummary) {
        $state = 'warning'
        $summary += " $promptChangeSummary"
    }
    [IO.File]::AppendAllText($reportPath, "`n刷新结果：$summary`n", [Text.UTF8Encoding]::new($false))

    $publications = [ordered]@{
        'official-model-catalog.json' = $officialPath
        'model-catalog.state.json' = (Join-Path $stagedHome 'model-catalog.state.json')
        'model-catalog.json' = $generatedPath
    }
    $published = [Collections.Generic.List[string]]::new()
    try {
        foreach ($relative in $publications.Keys) {
            if ((Get-FileDigest $publications[$relative]) -eq $digests[$relative]) { continue }
            Publish-File $publications[$relative] $locations[$relative]
            $published.Add($relative)
        }
        Publish-CatalogReport -Slot 'last-refresh'
    }
    catch {
        $publishError = $_.Exception.Message
        $restoreErrors = [Collections.Generic.List[string]]::new()
        for ($index = $published.Count - 1; $index -ge 0; $index--) {
            $relative = $published[$index]
            $backup = Join-Path $backupRoot $relative
            $destination = $locations[$relative]
            try {
                if (Test-Path -LiteralPath $backup) { Publish-File $backup $destination }
                else { Remove-Item -LiteralPath $destination }
            }
            catch { $restoreErrors.Add("${relative}: $($_.Exception.Message)") }
        }
        if ($restoreErrors.Count) {
            throw "Publishing failed: $publishError. Restore incomplete: $($restoreErrors -join '; '). Backups: $backupRoot"
        }
        throw "Publishing failed: $publishError. Prior files restored. Backups: $backupRoot"
    }

    Add-Log $summary
    Emit-JsonResult -State $state -Summary $summary -Details $details
}
catch {
    $msg = $_.Exception.Message
    if ($reportRoot -and (Test-Path -LiteralPath $reportRoot) -and $publishedReportRoot) {
        # Failed operations keep their draft report; the fixed slots still describe prior successes.
        $snapshotDetails = @($snapshotDetails | ForEach-Object { $_.Replace($publishedReportRoot, $reportRoot) })
        $promptChangeDetails = @($promptChangeDetails | ForEach-Object { $_.Replace($publishedReportRoot, $reportRoot) })
        $failureDetails = @($failureDetails | ForEach-Object { $_.Replace($publishedReportRoot, $reportRoot) })
        for ($index = 0; $index -lt $logs.Count; $index++) {
            $logs[$index] = $logs[$index].Replace($publishedReportRoot, $reportRoot)
        }
    }
    if ($stage -and $fetchedOfficial) {
        $keepStage = $true
        $alreadyMentioned = ($msg -like "*$stage*") -or (@($logs | Where-Object { $_ -like "*$stage*" }).Count -gt 0)
        if (-not $alreadyMentioned) {
            $retainedLine = "Retained staging artifacts for diagnosis: $stage"
            $logs.Add($retainedLine)
            if (-not $Json) { [Console]::Error.WriteLine($retainedLine) }
        }
    }
    $logs.Add("Model catalog refresh failed: $msg")
    if ($Json) {
        if (-not $jsonEmitted) {
            Emit-JsonResult -State 'failed' -Summary $msg -Details $failureDetails
        }
    }
    else {
        [Console]::Error.WriteLine("Model catalog refresh failed: $msg")
    }
    exit 1
}
finally {
    if ($stage -and -not $keepStage -and (Test-Path -LiteralPath $stage)) {
        try { Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction Stop }
        catch {}
    }
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
