[CmdletBinding()]
param(
    [ValidateRange(1, [int]::MaxValue)]
    [int]$VersionCode = 4,
    [switch]$SkipWebBuild,
    [switch]$CreateSigning
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'android-tooling-policy.ps1')

function Resolve-ToolchainPath {
    param(
        [string]$EnvironmentValue,
        [string]$DefaultValue,
        [string]$DisplayName
    )

    $value = if ($EnvironmentValue) { $EnvironmentValue } else { $DefaultValue }
    if (-not (Test-Path -LiteralPath $value -PathType Container)) {
        throw "$DisplayName directory was not found: $value"
    }
    return (Resolve-Path -LiteralPath $value).Path
}

function Invoke-Checked {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string[]]$Arguments,
        [Parameter(Mandatory = $true)][string]$FailureMessage
    )

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw $FailureMessage
    }
}

function Assert-SigningPathIgnored {
    param([string]$RepositoryRoot, [string]$RelativePath)

    & git -C $RepositoryRoot check-ignore --quiet $RelativePath
    if ($LASTEXITCODE -ne 0) {
        throw "Signing path is not ignored by Git: $RelativePath"
    }
}

function New-LocalSigningMaterial {
    param(
        [string]$RepositoryRoot,
        [string]$SigningDirectory,
        [string]$KeystorePath,
        [string]$PropertiesPath,
        [string]$KeytoolPath
    )

    if ((Test-Path -LiteralPath $KeystorePath) -or (Test-Path -LiteralPath $PropertiesPath)) {
        throw 'Refusing to overwrite existing signing material. Restore the missing file from your secure local backup.'
    }
    Assert-SigningPathIgnored -RepositoryRoot $RepositoryRoot -RelativePath '.local-signing/studyhtml-release.jks'
    Assert-SigningPathIgnored -RepositoryRoot $RepositoryRoot -RelativePath '.local-signing/signing.properties'
    $null = New-Item -ItemType Directory -Path $SigningDirectory -Force

    $randomBytes = [byte[]]::new(48)
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($randomBytes) }
    finally { $rng.Dispose() }
    $password = [Convert]::ToBase64String($randomBytes)
    $environmentName = 'STUDYHTML_LOCAL_KEYSTORE_PASSWORD'
    $previousPassword = [Environment]::GetEnvironmentVariable($environmentName, 'Process')
    try {
        [Environment]::SetEnvironmentVariable($environmentName, $password, 'Process')
        Invoke-Checked -FilePath $KeytoolPath -Arguments @(
            '-genkeypair',
            '-keystore', $KeystorePath,
            '-storetype', 'JKS',
            '-alias', 'studyhtml',
            '-keyalg', 'RSA',
            '-keysize', '4096',
            '-validity', '10000',
            '-dname', 'CN=StudyHTML, OU=Local Release, O=StudyHTML, L=Unknown, ST=Unknown, C=Unknown',
            '-storepass:env', $environmentName,
            '-keypass:env', $environmentName
        ) -FailureMessage 'keytool could not create the local release keystore.'
    }
    finally {
        [Environment]::SetEnvironmentVariable($environmentName, $previousPassword, 'Process')
    }

    $properties = @(
        'storeFile=../.local-signing/studyhtml-release.jks',
        "storePassword=$password",
        'keyAlias=studyhtml',
        "keyPassword=$password"
    ) -join "`n"
    [System.IO.File]::WriteAllText($PropertiesPath, "$properties`n", [System.Text.ASCIIEncoding]::new())
    Write-Host 'Created local signing material under .local-signing. Back it up securely; it is ignored by Git and review packages.'
}

function Get-TemporaryDriveRoot {
    param([string]$RepositoryRoot)

    if (-not [regex]::IsMatch($RepositoryRoot, '[^\x00-\x7F]')) {
        return $null
    }

    $used = @(Get-PSDrive -PSProvider FileSystem | ForEach-Object { $_.Name })
    foreach ($letter in @('S', 'R', 'Q', 'P', 'O', 'N', 'M', 'L', 'K', 'J', 'Z', 'Y', 'X', 'W', 'V', 'U', 'T')) {
        if ($used -notcontains $letter) {
            return $letter
        }
    }
    throw 'No free temporary drive letter is available for the non-ASCII repository path.'
}

function Get-SigningProperty {
    param([string]$Path, [string]$Name)

    foreach ($line in Get-Content -LiteralPath $Path) {
        if ($line.StartsWith("$Name=", [System.StringComparison]::Ordinal)) {
            return $line.Substring($Name.Length + 1)
        }
    }
    throw "Signing property is missing: $Name"
}

function Get-LocalSigningCertificateSha256 {
    param(
        [string]$KeystorePath,
        [string]$PropertiesPath,
        [string]$KeytoolPath
    )

    $password = Get-SigningProperty -Path $PropertiesPath -Name 'storePassword'
    $environmentName = 'STUDYHTML_LOCAL_KEYSTORE_PASSWORD'
    $previousPassword = [Environment]::GetEnvironmentVariable($environmentName, 'Process')
    $previousErrorAction = $ErrorActionPreference
    try {
        [Environment]::SetEnvironmentVariable($environmentName, $password, 'Process')
        $ErrorActionPreference = 'Continue'
        $output = & $KeytoolPath -list -v -keystore $KeystorePath -alias studyhtml -storepass:env $environmentName 2>&1
        if ($LASTEXITCODE -ne 0) {
            throw 'keytool could not read the local release signing certificate.'
        }
        return ConvertFrom-KeytoolCertificateOutput -Output (($output | ForEach-Object { $_.ToString() }) -join "`n")
    }
    finally {
        $ErrorActionPreference = $previousErrorAction
        [Environment]::SetEnvironmentVariable($environmentName, $previousPassword, 'Process')
    }
}

$repositoryRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$androidRoot = Join-Path $repositoryRoot 'android'
$signingDirectory = Join-Path $repositoryRoot '.local-signing'
$keystorePath = Join-Path $signingDirectory 'studyhtml-release.jks'
$propertiesPath = Join-Path $signingDirectory 'signing.properties'
$artifactDirectory = Join-Path $repositoryRoot 'artifacts\android'
$apkName = 'StudyHTML-0.8.0-alpha.apk'
$artifactApk = Join-Path $artifactDirectory $apkName
$metadataPath = Join-Path $artifactDirectory 'StudyHTML-0.8.0-alpha.json'
$verifyScript = Join-Path $PSScriptRoot 'verify-apk.ps1'

$gitStatus = ConvertTo-TrimmedOutput -Output (& git -C $repositoryRoot status --porcelain)
if ($LASTEXITCODE -ne 0) {
    throw 'Could not inspect the source worktree.'
}
if ($gitStatus) {
    throw 'Source worktree is dirty. Commit or stash changes before building a release APK.'
}
$sourceHead = ConvertTo-TrimmedOutput -Output (& git -C $repositoryRoot rev-parse HEAD)
$sourceHeadShort = ConvertTo-TrimmedOutput -Output (& git -C $repositoryRoot rev-parse --short HEAD)
if ($LASTEXITCODE -ne 0 -or -not $sourceHead -or -not $sourceHeadShort) {
    throw 'Could not read the source HEAD.'
}
$sourceFingerprint = ConvertTo-TrimmedOutput -Output (& node --input-type=module -e "import { pathToFileURL } from 'node:url'; const { sourceFingerprint } = await import(pathToFileURL(process.argv[1] + '/scripts/build-identity.mjs').href); process.stdout.write(sourceFingerprint(process.argv[1]));" $repositoryRoot)
if ($LASTEXITCODE -ne 0 -or $sourceFingerprint -notmatch '^[0-9a-f]{12}$') {
    throw 'Could not compute the current Web source fingerprint.'
}

$jdkHome = Resolve-ToolchainPath -EnvironmentValue $env:JAVA_HOME `
    -DefaultValue 'D:\Android\Toolchain\jdk-17.0.21.1+2' -DisplayName 'JDK'
$androidHome = Resolve-ToolchainPath -EnvironmentValue $env:ANDROID_HOME `
    -DefaultValue 'D:\Android\Sdk' -DisplayName 'Android SDK'
$keytool = Join-Path $jdkHome 'bin\keytool.exe'
$java = Join-Path $jdkHome 'bin\java.exe'
foreach ($tool in @($keytool, $java)) {
    if (-not (Test-Path -LiteralPath $tool -PathType Leaf)) {
        throw "Required JDK tool was not found: $tool"
    }
}

if ($CreateSigning) {
    New-LocalSigningMaterial -RepositoryRoot $repositoryRoot -SigningDirectory $signingDirectory `
        -KeystorePath $keystorePath -PropertiesPath $propertiesPath -KeytoolPath $keytool
}
if (-not (Test-Path -LiteralPath $keystorePath -PathType Leaf)) {
    throw 'Local release keystore is missing. Run .\scripts\build-android.ps1 -CreateSigning, then back up .local-signing securely.'
}
if (-not (Test-Path -LiteralPath $propertiesPath -PathType Leaf)) {
    throw 'Local signing.properties is missing. Restore it with the keystore from your secure local backup.'
}
Assert-SigningPathIgnored -RepositoryRoot $repositoryRoot -RelativePath '.local-signing/studyhtml-release.jks'
Assert-SigningPathIgnored -RepositoryRoot $repositoryRoot -RelativePath '.local-signing/signing.properties'
$expectedCertificateSha256 = Get-LocalSigningCertificateSha256 -KeystorePath $keystorePath `
    -PropertiesPath $propertiesPath -KeytoolPath $keytool

$env:JAVA_HOME = $jdkHome
$env:ANDROID_HOME = $androidHome

if (-not $SkipWebBuild) {
    Invoke-Checked -FilePath 'npm.cmd' -Arguments @('--prefix', $repositoryRoot, 'run', 'build:android') `
        -FailureMessage 'Android Web asset build failed.'
}
$assetRoot = Join-Path $androidRoot 'app\src\main\assets\www'
if (-not (Test-Path -LiteralPath (Join-Path $assetRoot 'index.html') -PathType Leaf)) {
    throw 'Android Web assets are missing. Run without -SkipWebBuild or run npm.cmd run build:android first.'
}

$buildIdentities = @{}
foreach ($asset in Get-ChildItem -LiteralPath (Join-Path $assetRoot 'assets') -Filter '*.js' -File) {
    $source = [System.IO.File]::ReadAllText($asset.FullName)
    $match = [regex]::Match($source, '[0-9a-f]{7,12}(?:-dirty)?-[0-9a-f]{12}')
    if ($match.Success) {
        $buildIdentities[$match.Value] = $true
    }
}
if ($buildIdentities.Count -ne 1) {
    throw 'Could not find the StudyHTML build identity in Android Web assets.'
}
$buildIdentity = @($buildIdentities.Keys)[0]
Assert-StudyHtmlBuildIdentity -Actual $buildIdentity -HeadShort $sourceHeadShort -SourceFingerprint $sourceFingerprint

$temporaryDrive = Get-TemporaryDriveRoot -RepositoryRoot $repositoryRoot
$mappedRoot = $repositoryRoot
$mappingCreated = $false
try {
    if ($temporaryDrive) {
        $driveRoot = "$($temporaryDrive):\"
        $substCreateArguments = Get-SubstCreateArguments -DriveLetter $temporaryDrive -RepositoryRoot $repositoryRoot
        Invoke-Checked -FilePath 'subst.exe' -Arguments $substCreateArguments `
            -FailureMessage 'Could not create a temporary drive mapping for the Android build.'
        $mappingCreated = $true
        $mappedRoot = $driveRoot
        $mappedGitTopLevel = ConvertTo-TrimmedOutput -Output (& git -C $mappedRoot rev-parse --show-toplevel)
        $repositoryGitTopLevel = ConvertTo-TrimmedOutput -Output (& git -C $repositoryRoot rev-parse --show-toplevel)
        if ($LASTEXITCODE -ne 0 -or -not $mappedGitTopLevel -or -not $repositoryGitTopLevel) {
            throw 'Could not verify the temporary drive mapping target.'
        }
        Assert-SubstRepositoryTarget -MappedGitTopLevel $mappedGitTopLevel -RepositoryGitTopLevel $repositoryGitTopLevel
    }

    $mappedAndroid = Join-Path $mappedRoot 'android'
    $gradlew = Join-Path $mappedAndroid 'gradlew.bat'
    Invoke-Checked -FilePath $gradlew -Arguments @(
        '-p', $mappedAndroid,
        'clean',
        'assembleRelease',
        "-PversionCode=$VersionCode",
        '--no-daemon',
        '--console=plain'
    ) -FailureMessage 'Gradle release build failed.'
}
finally {
    if ($mappingCreated) {
        $substRemoveArguments = Get-SubstRemoveArguments -DriveLetter $temporaryDrive
        & subst.exe @substRemoveArguments
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "Could not remove temporary drive mapping $($temporaryDrive):. Remove it manually with subst."
        }
    }
}

$releaseApk = Join-Path $androidRoot 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path -LiteralPath $releaseApk -PathType Leaf)) {
    throw "Signed release APK was not produced: $releaseApk"
}
$null = New-Item -ItemType Directory -Path $artifactDirectory -Force
Copy-Item -LiteralPath $releaseApk -Destination $artifactApk -Force

& $verifyScript -ApkPath $artifactApk -MetadataPath $metadataPath -ExpectedCertificateSha256 $expectedCertificateSha256
if ($LASTEXITCODE -ne 0) {
    throw 'APK verification failed.'
}

$metadata = Get-Content -LiteralPath $metadataPath -Raw | ConvertFrom-Json
Set-ObjectNoteProperty -Object $metadata -Name 'buildIdentity' -Value $buildIdentity
Set-ObjectNoteProperty -Object $metadata -Name 'sourceHead' -Value $sourceHead
Set-ObjectNoteProperty -Object $metadata -Name 'expectedCertificateSha256' -Value $expectedCertificateSha256
Set-ObjectNoteProperty -Object $metadata -Name 'signingMaterial' -Value ([ordered]@{
    keystore = '.local-signing/studyhtml-release.jks'
    properties = '.local-signing/signing.properties'
    storage = 'local-only; excluded from Git and review packages'
})
$metadataJson = $metadata | ConvertTo-Json -Depth 6
[System.IO.File]::WriteAllText($metadataPath, "$metadataJson`n", [System.Text.UTF8Encoding]::new($false))

Write-Host "Delivered APK: $artifactApk"
Write-Host "Metadata: $metadataPath"
