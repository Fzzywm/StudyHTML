function ConvertTo-TrimmedOutput {
    param([object[]]$Output)

    if ($null -eq $Output) {
        return ''
    }
    return (($Output | ForEach-Object { [string]$_ }) -join "`n").Trim()
}

function Set-ObjectNoteProperty {
    param(
        [Parameter(Mandatory = $true)][object]$Object,
        [Parameter(Mandatory = $true)][string]$Name,
        [object]$Value
    )

    $Object | Add-Member -NotePropertyName $Name -NotePropertyValue $Value -Force
}

function Get-SubstCreateArguments {
    param(
        [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z]$')][string]$DriveLetter,
        [Parameter(Mandatory = $true)][string]$RepositoryRoot
    )

    return @("${DriveLetter}:", $RepositoryRoot)
}

function Get-SubstRemoveArguments {
    param([Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z]$')][string]$DriveLetter)

    return @("${DriveLetter}:", '/d')
}

function Normalize-RepositoryPath {
    param([Parameter(Mandatory = $true)][string]$Path)

    $normalized = $Path.Trim().Replace('/', '\').TrimEnd('\')
    return [System.IO.Path]::GetFullPath($normalized)
}

function Assert-SubstRepositoryTarget {
    param(
        [Parameter(Mandatory = $true)][string]$MappedGitTopLevel,
        [Parameter(Mandatory = $true)][string]$RepositoryGitTopLevel
    )

    $mapped = Normalize-RepositoryPath -Path $MappedGitTopLevel
    $expected = Normalize-RepositoryPath -Path $RepositoryGitTopLevel
    if (-not $mapped.Equals($expected, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Temporary drive mapping does not resolve to the current repository: $mapped != $expected"
    }
}

function Assert-StudyHtmlBuildIdentity {
    param(
        [Parameter(Mandatory = $true)][string]$Actual,
        [Parameter(Mandatory = $true)][string]$HeadShort,
        [Parameter(Mandatory = $true)][string]$SourceFingerprint
    )

    $expected = "$HeadShort-$SourceFingerprint"
    if ($Actual -cne $expected) {
        throw "Android Web asset build identity does not match the current clean source: $Actual != $expected"
    }
}

function Normalize-CertificateFingerprint {
    param([Parameter(Mandatory = $true)][string]$Fingerprint)

    $normalized = ($Fingerprint -replace '[\s:]', '').ToLowerInvariant()
    if ($normalized -notmatch '^[0-9a-f]{64}$') {
        throw "Invalid SHA-256 certificate fingerprint: $Fingerprint"
    }
    return $normalized
}

function ConvertFrom-KeytoolCertificateOutput {
    param([Parameter(Mandatory = $true)][string]$Output)

    $match = [regex]::Match($Output, 'SHA256:\s*((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})')
    if (-not $match.Success) {
        throw 'Could not parse the SHA-256 certificate fingerprint from keytool output.'
    }
    return Normalize-CertificateFingerprint -Fingerprint $match.Groups[1].Value
}

function Assert-CertificateFingerprint {
    param(
        [Parameter(Mandatory = $true)][string]$Actual,
        [Parameter(Mandatory = $true)][string]$Expected
    )

    $actualNormalized = Normalize-CertificateFingerprint -Fingerprint $Actual
    $expectedNormalized = Normalize-CertificateFingerprint -Fingerprint $Expected
    if ($actualNormalized -cne $expectedNormalized) {
        throw "APK certificate does not match the expected signing identity: $actualNormalized != $expectedNormalized"
    }
}

function Test-DebuggableBadging {
    param([Parameter(Mandatory = $true)][string]$Badging)

    return [regex]::IsMatch($Badging, '(?m)^application-debuggable(?:[:\s]|$)')
}

function Test-ForbiddenApkEntry {
    param([Parameter(Mandatory = $true)][string]$EntryName)

    return $EntryName -match '(?i)(^|/)(\.local-signing|signing\.properties|.*\.(jks|keystore|p12|pfx|pem|key))(/|$)'
}
