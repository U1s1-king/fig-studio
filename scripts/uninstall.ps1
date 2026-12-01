# 卸载：删除快捷方式和安装目录（不会删除你的 .fig 文件）
$ErrorActionPreference = 'SilentlyContinue'
$product = 'Figma解析工作台'

$targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) ($product + '.lnk')),
    (Join-Path ([Environment]::GetFolderPath('StartMenu')) ('Programs\' + $product + '.lnk'))
)
foreach ($lnk in $targets) {
    if (Test-Path $lnk) {
        Remove-Item -LiteralPath $lnk -Force
        Write-Host ('  已删除：' + $lnk)
    }
}

$targetDir = Join-Path $env:LOCALAPPDATA ('Programs\' + $product)
if (Test-Path $targetDir) {
    Remove-Item -LiteralPath $targetDir -Recurse -Force
    Write-Host ('  已删除安装目录：' + $targetDir)
}

Write-Host ''
Write-Host '  ✅ 卸载完成（你的 .fig 和解析结果如果放在别处，不受影响）' -ForegroundColor Green
