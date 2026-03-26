param(
    [Parameter(Mandatory = $true)]
    [string]$RepoUrl,

    [string]$CommitMessage = 'Publish dashboard to GitHub Pages'
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw 'Git is not installed or not available in PATH.'
}

$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $repoRoot

if (-not (Test-Path -LiteralPath '.git')) {
    git init | Out-Null
}

$currentRemote = ''
try {
    $currentRemote = (git remote get-url origin 2>$null).Trim()
} catch {
    $currentRemote = ''
}

if ([string]::IsNullOrWhiteSpace($currentRemote)) {
    git remote add origin $RepoUrl
} elseif ($currentRemote -ne $RepoUrl) {
    git remote set-url origin $RepoUrl
}

git checkout -B main
git add .

try {
    git commit -m $CommitMessage
} catch {
    Write-Host 'No new commit created. Continuing to push current state...'
}

git push -u origin main

Write-Host ''
Write-Host 'Repository pushed.'
Write-Host 'Next step: enable GitHub Pages in Settings > Pages and choose main / root.'
