$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'launcher-icon.ps1')
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$nodeVersion = '24.22.3'
$nodeSha256 = '86FC4785327DB5F5C7558DC6156C543B433C313E813A222E088086222AB4AFA6'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) {
    throw 'The Windows .NET Framework C# compiler is required to build the launcher.'
}

function Copy-RuntimeLicenses($Package, [string]$Destination, $Seen) {
    foreach ($map in @($Package.dependencies, $Package.optionalDependencies)) {
        foreach ($item in $map.PSObject.Properties) {
            $dependency = $item.Value
            if ($dependency.path -and $Seen.Add($dependency.path) -and (Test-Path -LiteralPath $dependency.path -PathType Container)) {
                $name = $item.Name.Replace('/', '-')
                $notices = Get-ChildItem -LiteralPath $dependency.path -File |
                    Where-Object { $_.Name -match '^(licen[sc]e|copying|notice|copyright)(\.|$)' }
                foreach ($notice in $notices) {
                    Copy-Item -LiteralPath $notice.FullName -Destination (Join-Path $Destination "$name-$($dependency.version)-$($notice.Name)")
                }
            }
            Copy-RuntimeLicenses $dependency $Destination $Seen
        }
    }
}

Push-Location -LiteralPath $project
$stage = $null
try {
    & pnpm build
    if ($LASTEXITCODE -ne 0) { throw 'PaperLens build failed.' }
    $projectVersion = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
    $cache = (New-Item -ItemType Directory -Force -Path '.local\packaging').FullName
    $nodeCache = (New-Item -ItemType Directory -Force -Path (Join-Path $cache "node-v$nodeVersion")).FullName
    $nodeExe = Join-Path $nodeCache 'node.exe'
    if (-not (Test-Path -LiteralPath $nodeExe -PathType Leaf) -or (Get-FileHash -LiteralPath $nodeExe).Hash -ne $nodeSha256) {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 180 -Uri "https://nodejs.org/dist/v$nodeVersion/win-x64/node.exe" -OutFile $nodeExe
    }
    if ((Get-FileHash -LiteralPath $nodeExe).Hash -ne $nodeSha256) { throw 'The Node.js executable does not match the official SHA-256.' }
    $nodeLicense = Join-Path $nodeCache 'LICENSE.txt'
    if (-not (Test-Path -LiteralPath $nodeLicense -PathType Leaf)) {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 45 -Uri "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE" -OutFile $nodeLicense
    }

    $stage = (New-Item -ItemType Directory -Path (Join-Path $cache ('build-' + [Guid]::NewGuid().ToString('N')))).FullName
    $app = (New-Item -ItemType Directory -Path (Join-Path $stage 'PaperLens')).FullName
    $source = (New-Item -ItemType Directory -Path (Join-Path $stage 'PaperLens-source')).FullName
    $runtime = (New-Item -ItemType Directory -Path (Join-Path $app 'runtime')).FullName
    $licenses = (New-Item -ItemType Directory -Path (Join-Path $app 'licenses')).FullName
    $release = (New-Item -ItemType Directory -Force -Path 'release').FullName

    Copy-Item -LiteralPath $nodeExe -Destination $runtime
    Copy-Item -LiteralPath $nodeLicense -Destination (Join-Path $licenses "Node.js-$nodeVersion-LICENSE.txt")
    Copy-Item -LiteralPath 'dist','server' -Destination $app -Recurse
    Copy-Item -LiteralPath 'scripts\portable-readme.txt' -Destination (Join-Path $app 'README.txt')
    Copy-Item -LiteralPath 'LICENSE','NOTICE','THIRD_PARTY_NOTICES.md' -Destination $licenses

    $graphJson = & pnpm list --prod --depth Infinity --json
    if ($LASTEXITCODE -ne 0) { throw 'Could not list production dependency licenses.' }
    $graph = $graphJson -join [Environment]::NewLine | ConvertFrom-Json
    Copy-RuntimeLicenses (@($graph)[0]) $licenses (New-Object 'System.Collections.Generic.HashSet[string]')

    $icon = Join-Path $stage 'PaperLens.ico'
    New-LauncherIcon (Join-Path $project 'public\paperlens.png') $icon
    $exe = Join-Path $app 'PaperLens.exe'
    $compilerArgs = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
        "/win32icon:$icon", "/out:$exe", (Join-Path $PSScriptRoot 'PaperLensLauncher.cs'),
        (Join-Path $PSScriptRoot 'DesktopCapture.cs'))
    & $compiler @compilerArgs
    if ($LASTEXITCODE -ne 0) { throw 'The Windows launcher could not be compiled.' }

    Copy-Item -LiteralPath 'src','server','scripts','tests','docs' -Destination $source -Recurse
    Copy-Item -LiteralPath '.env.example','.gitignore','.gitattributes','README.md','LICENSE','NOTICE','CONTRIBUTING.md','THIRD_PARTY_NOTICES.md','index.html','package.json','pnpm-lock.yaml',
        'pnpm-workspace.yaml','playwright.config.ts','tsconfig.json','vite.config.ts' -Destination $source
    $publicSource = (New-Item -ItemType Directory -Path (Join-Path $source 'public')).FullName
    Copy-Item -LiteralPath 'public\paperlens.png','public\paperlens.svg','public\reading-sample.pdf' -Destination $publicSource

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $name = "PaperLens-$projectVersion"
    while ((Test-Path -LiteralPath (Join-Path $release "$name-windows-x64.zip")) -or
           (Test-Path -LiteralPath (Join-Path $release "$name-source.zip"))) {
        $name = "PaperLens-$projectVersion-$([Guid]::NewGuid().ToString('N').Substring(0, 8))"
    }
    $portableZip = "$name-windows-x64.zip"
    $sourceZip = "$name-source.zip"
    $compression = [IO.Compression.CompressionLevel]::Optimal
    [IO.Compression.ZipFile]::CreateFromDirectory($app, (Join-Path $stage $portableZip), $compression, $true)
    [IO.Compression.ZipFile]::CreateFromDirectory($source, (Join-Path $stage $sourceZip), $compression, $true)
    Move-Item -LiteralPath (Join-Path $stage $portableZip),(Join-Path $stage $sourceZip) -Destination $release
    Get-Item -LiteralPath (Join-Path $release $portableZip),(Join-Path $release $sourceZip) | Select-Object FullName,Length
} finally {
    Pop-Location
    if ($stage -and (Test-Path -LiteralPath $stage -PathType Container)) {
        $verifiedStage = (Resolve-Path -LiteralPath $stage).Path
        if ((Split-Path -Parent $verifiedStage) -eq $cache -and (Split-Path -Leaf $verifiedStage) -match '^build-[a-f0-9]{32}$') {
            Remove-Item -LiteralPath $verifiedStage -Recurse -Force
        }
    }
}
