$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'android-tooling-policy.ps1')

function Assert-Equal {
    param($Actual, $Expected, [string]$Name)
    if ($Actual -cne $Expected) {
        throw "$Name failed: expected '$Expected', got '$Actual'."
    }
}

function Assert-Throws {
    param([scriptblock]$Action, [string]$Pattern, [string]$Name)
    $message = $null
    try { & $Action }
    catch { $message = $_.Exception.Message }
    if (-not $message -or $message -notmatch $Pattern) {
        throw "$Name failed: expected error matching '$Pattern', got '$message'."
    }
}

Assert-Equal (ConvertTo-TrimmedOutput -Output $null) '' 'null command output'
Assert-Equal (ConvertTo-TrimmedOutput -Output @()) '' 'empty command output'
Assert-Equal (ConvertTo-TrimmedOutput -Output @('value', '')) 'value' 'trimmed command output'

$metadata = [pscustomobject]@{ expectedCertificateSha256 = 'old' }
Set-ObjectNoteProperty -Object $metadata -Name 'expectedCertificateSha256' -Value 'new'
Assert-Equal $metadata.expectedCertificateSha256 'new' 'metadata property replacement'

$createArguments = @(Get-SubstCreateArguments -DriveLetter 'S' -RepositoryRoot 'D:\repo')
Assert-Equal $createArguments[0] 'S:' 'subst create drive argument'
Assert-Equal $createArguments[1] 'D:\repo' 'subst create target argument'
Assert-Equal $createArguments.Count 2 'subst create argument count'
$removeArguments = @(Get-SubstRemoveArguments -DriveLetter 'S')
Assert-Equal $removeArguments[0] 'S:' 'subst remove drive argument'
Assert-Equal $removeArguments[1] '/d' 'subst remove switch'
Assert-Equal $removeArguments.Count 2 'subst remove argument count'

Assert-SubstRepositoryTarget -MappedGitTopLevel 'D:/repo' -RepositoryGitTopLevel 'D:\repo'
Assert-Throws {
    Assert-SubstRepositoryTarget -MappedGitTopLevel 'D:\other-repository' -RepositoryGitTopLevel 'D:\repo'
} 'does not resolve' 'subst target mismatch'

Assert-StudyHtmlBuildIdentity -Actual '1234567-abcdef123456' -HeadShort '1234567' -SourceFingerprint 'abcdef123456'
Assert-Throws {
    Assert-StudyHtmlBuildIdentity -Actual '7654321-abcdef123456' -HeadShort '1234567' -SourceFingerprint 'abcdef123456'
} 'does not match' 'stale asset build identity'
Assert-Throws {
    Assert-StudyHtmlBuildIdentity -Actual '1234567-dirty-abcdef123456' -HeadShort '1234567' -SourceFingerprint 'abcdef123456'
} 'does not match' 'dirty asset build identity'

$keytoolOutput = @(
    'Certificate fingerprints:',
    '     SHA1: 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33',
    '     SHA256: AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD'
) -join "`n"
$certificate = ConvertFrom-KeytoolCertificateOutput -Output $keytoolOutput
Assert-Equal $certificate 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899' 'keytool certificate parser'
Assert-CertificateFingerprint -Actual $certificate -Expected 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99'
Assert-Throws {
    Assert-CertificateFingerprint -Actual $certificate -Expected ('0' * 64)
} 'does not match' 'certificate identity mismatch'

Assert-Equal (Test-DebuggableBadging -Badging "package: name='com.studyhtml.app'`napplication-debuggable`n") $true 'debuggable detection'
Assert-Equal (Test-DebuggableBadging -Badging "package: name='com.studyhtml.app'`napplication-label='StudyHTML'`n") $false 'non-debuggable detection'

foreach ($entry in @('META-INF/private.pem', 'assets/private.key', 'assets/signing.properties', 'assets/release.jks')) {
    Assert-Equal (Test-ForbiddenApkEntry -EntryName $entry) $true "forbidden APK entry $entry"
}
Assert-Equal (Test-ForbiddenApkEntry -EntryName 'assets/www/assets/index.js') $false 'ordinary APK asset'

$usedDrives = @(Get-PSDrive -PSProvider FileSystem | ForEach-Object { $_.Name })
$testDrive = $null
foreach ($letter in @('S', 'R', 'Q', 'P', 'O', 'N', 'M', 'L', 'K', 'J', 'Z', 'Y', 'X', 'W', 'V', 'U', 'T')) {
    if ($usedDrives -notcontains $letter) {
        $testDrive = $letter
        break
    }
}
if (-not $testDrive) {
    throw 'No free drive letter is available for the subst regression test.'
}
$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("studyhtml-subst-test-" + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $testRoot
$markerPath = Join-Path $testRoot 'marker.txt'
Set-Content -LiteralPath $markerPath -Value 'mapped' -Encoding ascii
$mappingCreated = $false
try {
    $create = Get-SubstCreateArguments -DriveLetter $testDrive -RepositoryRoot $testRoot
    & subst.exe @create
    if ($LASTEXITCODE -ne 0) {
        throw 'subst create command failed.'
    }
    $mappingCreated = $true
    Assert-Equal (Test-Path -LiteralPath "$($testDrive):\marker.txt" -PathType Leaf) $true 'subst round trip'
}
finally {
    if ($mappingCreated) {
        $remove = Get-SubstRemoveArguments -DriveLetter $testDrive
        & subst.exe @remove
        if ($LASTEXITCODE -ne 0) {
            throw "subst cleanup failed for $($testDrive):."
        }
    }
    if (Test-Path -LiteralPath $markerPath -PathType Leaf) {
        Remove-Item -LiteralPath $markerPath -Force
    }
    if (Test-Path -LiteralPath $testRoot -PathType Container) {
        Remove-Item -LiteralPath $testRoot -Force
    }
}

Write-Host 'Android tooling policy tests passed.'
