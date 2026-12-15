# Copy the documented screenshots from a visual review run into docs/screenshots.
# Run from the repository root after: MEMVAULT_VISUAL=1 npm --prefix frontend run test:e2e -- visual.spec.ts
$ErrorActionPreference = 'Stop'
$shotPath = Resolve-Path -LiteralPath 'frontend/test-results/visual'
$docPath = Resolve-Path -LiteralPath 'docs/screenshots'
$shots = [ordered]@{
    '1920x1080-light-sign-in' = 'sign-in'
    '1440x900-light-overview' = 'overview'
    '1440x900-dark-memory-detail' = 'memory-detail'
    '390x844-light-memories' = 'memories-mobile'
    '1440x900-light-projects' = 'projects'
    '1280x720-dark-project-detail' = 'project-detail'
    '1440x900-light-checkpoints' = 'checkpoints'
    '390x844-dark-checkpoint-detail' = 'checkpoint-mobile'
    '1440x900-light-connections' = 'connections'
    '768x1024-dark-playground' = 'playground'
    '1280x720-dark-transfer' = 'transfer'
    '1440x900-light-health' = 'health'
    '390x844-dark-settings' = 'settings'
    '1440x900-light-docs' = 'docs'
    '1440x900-dark-docs-api' = 'docs-api'
}
foreach ($shot in $shots.GetEnumerator()) {
    Copy-Item -LiteralPath (Join-Path $shotPath "$($shot.Key).png") -Destination (Join-Path $docPath "$($shot.Value).png")
}
tar.exe -a -cf frontend/test-results/memvault-visual-review.zip -C frontend/test-results visual
if ($LASTEXITCODE) { exit $LASTEXITCODE }
Get-ChildItem -LiteralPath $docPath | Select-Object Name,Length
