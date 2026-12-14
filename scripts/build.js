#!/usr/bin/env node
/* ============================================================
 * scripts/build.js —— 一键打包成单文件 exe（Node SEA + C# 启动器）
 * ------------------------------------------------------------
 * 产物：dist/<产品名>.exe
 *
 * 流程：
 *   1. scripts/bundle.js 把应用和前端资源打成 build/app.cjs
 *   2. node --build-sea 生成 build/fig-studio.exe（控制台程序）
 *   3. 画一个图标（纯 JS 画 RGBA → ICO），生成 C# 启动器源码
 *   4. 用系统自带 csc.exe 把 fig-studio.exe 作为资源嵌进启动器，
 *      编译成 GUI 程序（无控制台窗口）
 *
 * 只依赖本机 Node 22+ 和 Windows 自带的 .NET Framework 4.x 编译器，
 * 不需要联网、不需要 npm install。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const DIST = path.join(ROOT, 'dist');
const PRODUCT = 'Figma解析工作台';
const VERSION = '1.0.0';
const CSC = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';

function log(msg) { console.log('[build] ' + msg); }
function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

/* ---------- 1. 打包 JS ---------- */
log('打包 JS…');
execFileSync(process.execPath, [path.join(__dirname, 'bundle.js')], { cwd: ROOT, stdio: 'inherit' });

/* ---------- 2. Node SEA ---------- */
log('生成单文件运行时（Node SEA）…');
const seaConfig = {
  main: path.join(BUILD, 'app.cjs'),
  output: path.join(BUILD, 'fig-studio.exe'),
  disableExperimentalSEAWarning: true,
  useCodeCache: false
};
const seaConfigPath = path.join(BUILD, 'sea-config.json');
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));
execFileSync(process.execPath, ['--build-sea=' + seaConfigPath], { cwd: ROOT, stdio: 'inherit' });

const runnerPath = path.join(BUILD, 'fig-studio.exe');
const runnerSize = fs.statSync(runnerPath).size;
const runnerHash = crypto.createHash('sha256').update(fs.readFileSync(runnerPath)).digest('hex').slice(0, 16);
log('运行时 ' + (runnerSize / 1048576).toFixed(1) + ' MB，版本指纹 ' + runnerHash);

/* ---------- 3. 画图标（纯 JS 栅格化 → ICO/BMP） ---------- */
function buildIcon(file) {
  const S = 256;
  const px = new Uint8Array(S * S * 4); /* RGBA，用于判断，最后写 BGRA */
  function set(x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (y * S + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
  }
  /* 圆角方块 + 对角渐变 */
  const radius = 56;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = Math.max(radius - x, x - (S - 1 - radius), 0);
      const dy = Math.max(radius - y, y - (S - 1 - radius), 0);
      if (dx * dx + dy * dy > radius * radius) { set(x, y, 0, 0, 0, 0); continue; }
      const t = (x + y) / (2 * S);
      set(x, y, Math.round(139 - t * 55), Math.round(92 - t * 20), Math.round(246 + t * 9), 255);
    }
  }
  /* 白色大写 F */
  const F = { x: 78, y: 60, w: 26, h: 136, bar1: 74, bar2: 56, barW: 74, barH: 24, y2: 146 };
  for (let y = F.y; y < F.y + F.h; y++) for (let x = F.x; x < F.x + F.w; x++) set(x, y, 255, 255, 255, 255);
  for (let y = F.y; y < F.y + F.barH; y++) for (let x = F.x; x < F.x + F.barW; x++) set(x, y, 255, 255, 255, 255);
  for (let y = F.y2; y < F.y2 + F.barH; y++) for (let x = F.x; x < F.x + F.bar2; x++) set(x, y, 255, 255, 255, 255);

  /* BMP 格式 ICO（csc 对带 PNG 的 ico 支持不稳，BMP 最保险） */
  const xorSize = S * S * 4;
  const andRow = Math.ceil(S / 32) * 4;
  const andSize = andRow * S;
  const imgSize = 40 + xorSize + andSize;
  const ico = Buffer.alloc(6 + 16 + imgSize);
  ico.writeUInt16LE(0, 0);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(1, 4);
  ico.writeUInt8(0, 6);  /* 256 → 0 */
  ico.writeUInt8(0, 7);
  ico.writeUInt8(0, 8);
  ico.writeUInt8(0, 9);
  ico.writeUInt16LE(1, 10);
  ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(imgSize, 14);
  ico.writeUInt32LE(22, 18);

  let o = 22;
  ico.writeUInt32LE(40, o); o += 4;
  ico.writeInt32LE(S, o); o += 4;
  ico.writeInt32LE(S * 2, o); o += 4; /* XOR + AND 的总高度 */
  ico.writeUInt16LE(1, o); o += 2;
  ico.writeUInt16LE(32, o); o += 2;
  ico.writeUInt32LE(0, o); o += 4;
  ico.writeUInt32LE(xorSize, o); o += 4;
  ico.writeInt32LE(0, o); o += 4;
  ico.writeInt32LE(0, o); o += 4;
  ico.writeUInt32LE(0, o); o += 4;
  ico.writeUInt32LE(0, o); o += 4;
  /* XOR 位图：自下而上，BGRA */
  for (let y = S - 1; y >= 0; y--) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      ico[o++] = px[i + 2];
      ico[o++] = px[i + 1];
      ico[o++] = px[i];
      ico[o++] = px[i + 3];
    }
  }
  /* AND 掩码：全 0（不透明由 alpha 决定） */
  ico.fill(0, o, o + andSize);
  fs.writeFileSync(file, ico);
  log('图标 ' + path.relative(ROOT, file) + '（' + S + '×' + S + '）');
}
const iconPath = path.join(BUILD, 'app.ico');
buildIcon(iconPath);

/* ---------- 4. C# 启动器 ---------- */
log('生成启动器并编译成 GUI exe…');
const csPath = path.join(BUILD, 'Launcher.cs');
const cs = `using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("${PRODUCT}")]
[assembly: AssemblyProduct("${PRODUCT}")]
[assembly: AssemblyDescription("本地解析 Figma .fig 的图形工作台")]
[assembly: AssemblyFileVersion("${VERSION}.0")]

class Launcher
{
    const string RunnerVersion = "${runnerHash}";
    const string LogFile = "server.log";
    const string DiagFile = "launcher.log";
    static readonly object LogLock = new object();

    [STAThread]
    static int Main(string[] args)
    {
        string baseDir = AppDomain.CurrentDomain.BaseDirectory;
        string runtimeDir = Path.Combine(baseDir, ".runtime");
        string runner = Path.Combine(runtimeDir, "fig-studio.exe");
        string stamp = Path.Combine(runtimeDir, "runner.version");
        string logPath = Path.Combine(runtimeDir, LogFile);
        string diagPath = Path.Combine(runtimeDir, DiagFile);
        Diag(diagPath, "启动：baseDir=" + baseDir + " args=" + string.Join("|", args));

        try
        {
            Directory.CreateDirectory(runtimeDir);
            string current = File.Exists(stamp) ? File.ReadAllText(stamp).Trim() : "";
            if (current != RunnerVersion || !File.Exists(runner))
            {
                try
                {
                    using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("runner.exe"))
                    {
                        if (s == null) throw new Exception("内置运行时缺失");
                        using (FileStream f = new FileStream(runner, FileMode.Create, FileAccess.Write, FileShare.None))
                        {
                            s.CopyTo(f);
                        }
                    }
                    File.WriteAllText(stamp, RunnerVersion);
                    Diag(diagPath, "已解压运行时 " + runner);
                }
                catch (IOException)
                {
                    /* 旧实例还在跑、文件被占用：继续用已有的运行时 */
                    if (!File.Exists(runner)) throw;
                }
            }
        }
        catch (Exception ex)
        {
            Diag(diagPath, "解压失败：" + ex.ToString());
            MessageBox.Show("启动失败：无法解压运行时。\\n\\n" + ex.Message, "${PRODUCT}",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        try { File.WriteAllText(logPath, ""); } catch { }
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(runner);
            psi.WorkingDirectory = baseDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            if (args.Length > 0) psi.Arguments = JoinArgs(args);

            Diag(diagPath, "启动子进程：" + runner + " 参数=" + psi.Arguments);
            Process p = null;
            /* 多个实例同时启动时，exe 可能正被另一个实例解压/占用，重试几次 */
            for (int attempt = 0; p == null; attempt++)
            {
                Process candidate = new Process();
                candidate.StartInfo = psi;
                candidate.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) AppendLog(logPath, e.Data);
                };
                candidate.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) AppendLog(logPath, e.Data);
                };
                try
                {
                    candidate.Start();
                    p = candidate;
                }
                catch (Exception ex)
                {
                    candidate.Dispose();
                    if (attempt >= 20) throw;
                    Diag(diagPath, "启动重试 " + (attempt + 1) + "：" + ex.Message);
                    Thread.Sleep(300);
                }
            }
            Diag(diagPath, "子进程 pid=" + p.Id);
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            p.WaitForExit();
            Diag(diagPath, "子进程退出 code=" + p.ExitCode);
            if (p.ExitCode != 0)
            {
                MessageBox.Show("程序异常退出（代码 " + p.ExitCode + "）。\\n\\n日志：" + logPath +
                    "\\n\\n常见原因：文件被占用、端口异常、或 .fig 文件损坏。",
                    "${PRODUCT}", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            return p.ExitCode;
        }
        catch (Exception ex)
        {
            Diag(diagPath, "启动失败：" + ex.ToString());
            MessageBox.Show("启动失败：" + ex.Message + "\\n\\n日志：" + logPath, "${PRODUCT}",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static void Diag(string file, string line)
    {
        try
        {
            File.AppendAllText(file, DateTime.Now.ToString("HH:mm:ss.fff") + "  " + line + Environment.NewLine, Encoding.UTF8);
        }
        catch { }
    }

    static void AppendLog(string file, string line)
    {
        lock (LogLock)
        {
            try { File.AppendAllText(file, line + Environment.NewLine, Encoding.UTF8); } catch { }
        }
    }

    static string JoinArgs(string[] args)
    {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < args.Length; i++)
        {
            if (i > 0) sb.Append(' ');
            sb.Append('"').Append(args[i].Replace("\\"", "\\\\\\"")).Append('"');
        }
        return sb.ToString();
    }
}
`;
fs.writeFileSync(csPath, cs, 'utf8');

ensureDir(DIST);
const outExe = process.env.OUT_EXE ? path.resolve(process.env.OUT_EXE) : path.join(DIST, PRODUCT + '.exe');
for (const f of [outExe]) { try { fs.unlinkSync(f); } catch (e) { } }
execFileSync(CSC, [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/platform:anycpu',
  '/out:' + outExe,
  '/win32icon:' + iconPath,
  '/resource:' + runnerPath + ',runner.exe',
  '/reference:System.dll',
  '/reference:System.Windows.Forms.dll',
  csPath
], { cwd: ROOT, stdio: 'inherit' });

/* 构建信息 */
const info = [
  PRODUCT + ' ' + VERSION,
  '构建时间：' + new Date().toISOString(),
  '运行时指纹：' + runnerHash,
  '运行时大小：' + (runnerSize / 1048576).toFixed(1) + ' MB',
  'exe 大小：' + (fs.statSync(outExe).size / 1048576).toFixed(1) + ' MB',
  '',
  '首次启动会把内部运行时解压到本目录 .runtime\\，之后直接复用。',
  '删除 .runtime\\ 不影响使用，下次启动会重新解压。',
  ''
].join('\r\n');
fs.writeFileSync(path.join(DIST, '构建信息.txt'), info, 'utf8');

log('✅ 完成：' + path.relative(ROOT, outExe) + '（' + (fs.statSync(outExe).size / 1048576).toFixed(1) + ' MB）');
