# 安装到当前用户（不需要管理员权限）
# 1) 把单文件 exe 复制到 %LOCALAPPDATA%\Programs\Figma解析工作台\
# 2) 在桌面和开始菜单创建快捷方式
$ErrorActionPreference = 'Stop'

$product = 'Figma解析工作台'
$here = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $here 'dist\Figma解析工作台.exe'

if (-not (Test-Path $exe)) {
    Write-Host ''
    Write-Host '  没找到 dist\Figma解析工作台.exe' -ForegroundColor Yellow
    Write-Host '  请先双击 生成exe.cmd 打包，再运行本安装脚本。'
    exit 1
}

$targetDir = Join-Path $env:LOCALAPPDATA ('Programs\' + $product)
New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
$targetExe = Join-Path $targetDir ($product + '.exe')
Copy-Item -LiteralPath $exe -Destination $targetExe -Force

# 快捷方式把导出目录放到「文档\Figma解析结果」，避免藏在程序目录里
$outDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Figma解析结果'
$shell = New-Object -ComObject WScript.Shell
$targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) ($product + '.lnk')),
    (Join-Path ([Environment]::GetFolderPath('StartMenu')) ('Programs\' + $product + '.lnk'))
)
foreach ($lnk in $targets) {
    $parent = Split-Path -Parent $lnk
    if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $sc = $shell.CreateShortcut($lnk)
    $sc.TargetPath = $targetExe
    $sc.Arguments = '--out "' + $outDir + '"'
    $sc.WorkingDirectory = $targetDir
    $sc.IconLocation = $targetExe + ',0'
    $sc.Description = '本地解析 Figma .fig 文件：设计标准 / 组件 / 页面预览 / 导出'
    $sc.Save()
    Write-Host ('  已创建快捷方式：' + $lnk)
}

Write-Host ''
Write-Host ('  ✅ 安装完成：' + $targetDir) -ForegroundColor Green
Write-Host '  以后从桌面或开始菜单点「Figma解析工作台」即可。'
Write-Host ('  解析结果默认输出到：' + $outDir)
