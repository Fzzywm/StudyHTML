[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ApkPath,
    [string]$MetadataPath,
    [Parameter(Mandatory = $true)]
    [string]$ExpectedCertificateSha256,
    [string]$ExpectedVersionName = '0.7.0-alpha',
    [int]$ExpectedVersionCode = 3
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'android-tooling-policy.ps1')

$expectedCertificate = Normalize-CertificateFingerprint -Fingerprint $ExpectedCertificateSha256

function Resolve-AndroidHome {
    if ($env:ANDROID_HOME) { return $env:ANDROID_HOME }
    if ($env:ANDROID_SDK_ROOT) { return $env:ANDROID_SDK_ROOT }
    return 'D:\Android\Sdk'
}

function Get-BuildTools {
    param([string]$AndroidHome)

    $buildToolsRoot = Join-Path $AndroidHome 'build-tools'
    if (-not (Test-Path -LiteralPath $buildToolsRoot -PathType Container)) {
        throw "Android build-tools directory was not found: $buildToolsRoot"
    }

    $preferred = Join-Path $buildToolsRoot '35.0.0'
    if (Test-Path -LiteralPath $preferred -PathType Container) {
        return $preferred
    }

    $candidate = Get-ChildItem -LiteralPath $buildToolsRoot -Directory |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' } |
        Sort-Object { [version]$_.Name } -Descending |
        Select-Object -First 1
    if (-not $candidate) {
        throw "No Android build-tools version was found under $buildToolsRoot"
    }
    return $candidate.FullName
}

function Invoke-CheckedTool {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [Parameter(Mandatory = $true)][string]$FailureMessage
    )

    $output = & $FilePath @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        $details = ($output | ForEach-Object { $_.ToString() }) -join "`n"
        throw "$FailureMessage`n$details"
    }
    return ($output | ForEach-Object { $_.ToString() }) -join "`n"
}

function Get-ZipEntries {
    param([string]$Path)

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($Path)
    try {
        return @($archive.Entries | ForEach-Object { $_.FullName })
    }
    finally {
        $archive.Dispose()
    }
}

$sourceApk = (Resolve-Path -LiteralPath $ApkPath).Path
if (-not (Test-Path -LiteralPath $sourceApk -PathType Leaf)) {
    throw "APK was not found: $sourceApk"
}
$sourceApkName = [System.IO.Path]::GetFileName($sourceApk)
$verificationRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("studyhtml-apk-verify-" + [guid]::NewGuid().ToString('N'))
$resolvedApk = Join-Path $verificationRoot $sourceApkName
$null = New-Item -ItemType Directory -Path $verificationRoot -Force
try {
    Copy-Item -LiteralPath $sourceApk -Destination $resolvedApk -Force

    $androidHome = Resolve-AndroidHome
    $buildTools = Get-BuildTools -AndroidHome $androidHome
    $aapt = Join-Path $buildTools 'aapt.exe'
    $apksigner = Join-Path $buildTools 'apksigner.bat'
    $zipalign = Join-Path $buildTools 'zipalign.exe'
    foreach ($tool in @($aapt, $apksigner, $zipalign)) {
        if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) {
            throw "Required Android build tool was not found: $tool"
        }
    }

    $badging = Invoke-CheckedTool -FilePath $aapt -Arguments @('dump', 'badging', $resolvedApk) `
        -FailureMessage 'aapt could not read the APK.'
    $packageMatch = [regex]::Match($badging, "package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'")
    if (-not $packageMatch.Success) {
        throw 'APK package metadata could not be parsed.'
    }
    $packageName = $packageMatch.Groups[1].Value
    $versionCode = [int]$packageMatch.Groups[2].Value
    $versionName = $packageMatch.Groups[3].Value
    if ($packageName -ne 'com.studyhtml.app') {
        throw "Unexpected package name: $packageName"
    }
    if ($versionName -ne $ExpectedVersionName) {
        throw "Unexpected version name: $versionName"
    }
    if ($versionCode -ne $ExpectedVersionCode) {
        throw "Unexpected version code: $versionCode; expected $ExpectedVersionCode"
    }
    if (Test-DebuggableBadging -Badging $badging) {
        throw 'APK must not be application-debuggable.'
    }

    $permissionOutput = Invoke-CheckedTool -FilePath $aapt -Arguments @('dump', 'permissions', $resolvedApk) `
        -FailureMessage 'aapt could not inspect APK permissions.'
    $permissions = @([regex]::Matches($permissionOutput, "uses-permission: name='([^']+)'") |
        ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
    if ($permissions -contains 'android.permission.INTERNET') {
        throw 'APK must not request android.permission.INTERNET.'
    }
    $allowedPermissions = @('com.studyhtml.app.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION')
    $unexpectedPermissions = @($permissions | Where-Object { $allowedPermissions -notcontains $_ })
    if ($unexpectedPermissions.Count -gt 0) {
        throw "APK requests unexpected permissions: $($unexpectedPermissions -join ', ')"
    }

    $signatureOutput = Invoke-CheckedTool -FilePath $apksigner `
        -Arguments @('verify', '--verbose', '--print-certs', $resolvedApk) `
        -FailureMessage 'APK signature verification failed.'
    $certificateMatch = [regex]::Match($signatureOutput, 'Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F]{64})')
    if (-not $certificateMatch.Success) {
        throw 'Signer certificate SHA-256 fingerprint could not be parsed.'
    }
    $certificateSha256 = $certificateMatch.Groups[1].Value.ToLowerInvariant()
    Assert-CertificateFingerprint -Actual $certificateSha256 -Expected $expectedCertificate

    $null = Invoke-CheckedTool -FilePath $zipalign -Arguments @('-c', '-v', '4', $resolvedApk) `
        -FailureMessage 'APK zipalign verification failed.'

    $entries = Get-ZipEntries -Path $resolvedApk
    $requiredIndex = 'assets/www/index.html'
    if ($entries -notcontains $requiredIndex) {
        throw "APK is missing $requiredIndex."
    }
    $assetEntries = @($entries | Where-Object { $_ -like 'assets/www/assets/*' })
    $scriptEntries = @($assetEntries | Where-Object { $_.EndsWith('.js', [System.StringComparison]::OrdinalIgnoreCase) })
    $styleEntries = @($assetEntries | Where-Object { $_.EndsWith('.css', [System.StringComparison]::OrdinalIgnoreCase) })
    if ($scriptEntries.Count -eq 0 -or $styleEntries.Count -eq 0) {
        throw 'APK is missing packaged JavaScript or CSS assets.'
    }
    $forbiddenEntries = @($entries | Where-Object { Test-ForbiddenApkEntry -EntryName $_ })
    if ($forbiddenEntries.Count -gt 0) {
        throw "APK contains forbidden signing material: $($forbiddenEntries -join ', ')"
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($resolvedApk)
    try {
        $indexEntry = $archive.GetEntry($requiredIndex)
        $reader = [System.IO.StreamReader]::new($indexEntry.Open())
        try { $indexHtml = $reader.ReadToEnd() }
        finally { $reader.Dispose() }
    }
    finally {
        $archive.Dispose()
    }
    $referencedAssets = @([regex]::Matches($indexHtml, '(?:src|href)="(?:\./)?assets/([^"]+)"') |
        ForEach-Object { "assets/www/assets/$($_.Groups[1].Value)" })
    foreach ($entry in $referencedAssets) {
        if ($entries -notcontains $entry) {
            throw "APK index references a missing asset: $entry"
        }
    }

    $sha256 = (Get-FileHash -LiteralPath $resolvedApk -Algorithm SHA256).Hash.ToLowerInvariant()
    $metadata = [ordered]@{
        schemaVersion = 1
        apkFileName = $sourceApkName
        sha256 = $sha256
        packageName = $packageName
        versionCode = $versionCode
        versionName = $versionName
        permissions = $permissions
        certificateSha256 = $certificateSha256
        expectedCertificateSha256 = $expectedCertificate
        signatureVerified = $true
        zipAligned = $true
        assetCount = $assetEntries.Count
        indexedAssets = $referencedAssets
    }

    if ($MetadataPath) {
        $metadataDirectory = Split-Path -Parent $MetadataPath
        if ($metadataDirectory) {
            $null = New-Item -ItemType Directory -Path $metadataDirectory -Force
        }
        $metadataJson = $metadata | ConvertTo-Json -Depth 5
        [System.IO.File]::WriteAllText($MetadataPath, "$metadataJson`n", [System.Text.UTF8Encoding]::new($false))
    }

    Write-Host "APK: $sourceApk"
    Write-Host "Package: $packageName ($versionName), versionCode=$versionCode"
    Write-Host "SHA-256: $sha256"
    Write-Host "Certificate SHA-256: $certificateSha256"
    Write-Host "Expected certificate SHA-256: $expectedCertificate"
    Write-Host "Permissions: $($permissions.Count); assets: $($assetEntries.Count); signature and alignment verified."
}
finally {
    if (Test-Path -LiteralPath $resolvedApk -PathType Leaf) {
        Remove-Item -LiteralPath $resolvedApk -Force
    }
    if (Test-Path -LiteralPath $verificationRoot -PathType Container) {
        Remove-Item -LiteralPath $verificationRoot -Force
    }
}
