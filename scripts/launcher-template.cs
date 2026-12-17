using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("@@PRODUCT@@")]
[assembly: AssemblyProduct("@@PRODUCT@@")]
[assembly: AssemblyDescription("本地解析 Figma .fig 的图形工作台（无边框窗口）")]
[assembly: AssemblyFileVersion("@@VERSION@@.0")]

class Launcher
{
    const string RunnerVersion = "@@RUNNER_HASH@@";
    const string LogFile = "server.log";
    const string DiagFile = "launcher.log";

    static readonly object LogLock = new object();
    static string BaseDir;
    static string RuntimeDir;
    static string DiagPath;

    [DllImport("user32.dll")]
    static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    static extern IntPtr SendMessage(IntPtr hWnd, int Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool SetDllDirectory(string lpPathName);
    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll", PreserveSig = true)]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    [STAThread]
    static int Main(string[] args)
    {
        /* 先声明 DPI 感知：否则在 125%/150% 缩放下窗口会被系统虚拟化放大/裁切 */
        try { SetProcessDPIAware(); } catch { }
        BaseDir = AppDomain.CurrentDomain.BaseDirectory;
        RuntimeDir = Path.Combine(BaseDir, ".runtime");
        DiagPath = Path.Combine(RuntimeDir, DiagFile);
        string nodeExe = Path.Combine(RuntimeDir, "node.exe");
        string appCjs = Path.Combine(RuntimeDir, "app.cjs");
        string stamp = Path.Combine(RuntimeDir, "runtime.version");
        string logPath = Path.Combine(RuntimeDir, LogFile);
        string webviewDir = Path.Combine(RuntimeDir, "webview2");
        Diag("启动：baseDir=" + BaseDir + " args=" + string.Join("|", args));

        try
        {
            Directory.CreateDirectory(RuntimeDir);
            Directory.CreateDirectory(webviewDir);
        }
        catch (Exception ex)
        {
            Diag("创建目录失败：" + ex);
            MessageBox.Show("启动失败：无法创建运行时目录。\n\n" + ex.Message, "@@PRODUCT@@",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        try
        {
            ExtractWebView2(webviewDir);

            /* 先装好程序集解析器：WebView2 的托管 DLL 是从 exe 里解压出来的 */
            AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e)
            {
                try
                {
                    string simple = new AssemblyName(e.Name).Name;
                    if (simple == "Microsoft.Web.WebView2.Core" || simple == "Microsoft.Web.WebView2.WinForms")
                    {
                        /* 直接从 exe 资源里按字节加载，避免「从网络位置加载程序集」的 CAS 限制 */
                        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("webview2/" + simple + ".dll"))
                        {
                            if (s != null)
                            {
                                byte[] buf = new byte[s.Length];
                                int off = 0;
                                while (off < buf.Length)
                                {
                                    int r = s.Read(buf, off, buf.Length - off);
                                    if (r <= 0) break;
                                    off += r;
                                }
                                return Assembly.Load(buf);
                            }
                        }
                    }
                }
                catch { }
                return null;
            };
            try { SetDllDirectory(webviewDir); } catch { }

            string current = File.Exists(stamp) ? File.ReadAllText(stamp).Trim() : "";
            if (current != RunnerVersion || !File.Exists(nodeExe) || !File.Exists(appCjs))
            {
                try
                {
                    ExtractRuntimeZip(RuntimeDir);
                    File.WriteAllText(stamp, RunnerVersion);
                    Diag("已解压运行时到 " + RuntimeDir);
                }
                catch (IOException)
                {
                    /* 旧实例还在跑、文件被占用：继续用已有的运行时 */
                    if (!File.Exists(nodeExe) || !File.Exists(appCjs)) throw;
                }
                catch (Exception)
                {
                    if (!File.Exists(nodeExe) || !File.Exists(appCjs)) throw;
                }
            }
        }
        catch (Exception ex)
        {
            Diag("解压失败：" + ex);
            MessageBox.Show("启动失败：无法解压运行时。\n\n" + ex.Message, "@@PRODUCT@@",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        try { File.WriteAllText(logPath, ""); } catch { }

        string portFile = Path.Combine(RuntimeDir, "server-" + Process.GetCurrentProcess().Id + ".port");
        try { if (File.Exists(portFile)) File.Delete(portFile); } catch { }

        Process child = null;
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(nodeExe);
            psi.WorkingDirectory = BaseDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            string[] childArgs = new string[args.Length + 3];
            childArgs[0] = appCjs;
            for (int ai = 0; ai < args.Length; ai++) childArgs[ai + 1] = args[ai];
            childArgs[args.Length + 1] = "--port-file";
            childArgs[args.Length + 2] = portFile;
            psi.Arguments = JoinArgs(childArgs);

            Diag("启动子进程：" + nodeExe + " 参数=" + psi.Arguments);
            for (int attempt = 0; child == null; attempt++)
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
                    child = candidate;
                }
                catch (Exception ex)
                {
                    candidate.Dispose();
                    if (attempt >= 20) throw;
                    Diag("启动重试 " + (attempt + 1) + "：" + ex.Message);
                    Thread.Sleep(300);
                }
            }
            Diag("子进程 pid=" + child.Id);
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
        }
        catch (Exception ex)
        {
            Diag("启动失败：" + ex);
            MessageBox.Show("启动失败：" + ex.Message + "\n\n日志：" + logPath, "@@PRODUCT@@",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        string openUrl = WaitForPort(portFile, 25.0);
        try { if (File.Exists(portFile)) File.Delete(portFile); } catch { }
        if (openUrl == null)
        {
            openUrl = "http://127.0.0.1:7788/";
            Diag("等待端口文件超时，使用默认地址 " + openUrl);
        }

        Diag("端口/地址：" + openUrl);
        bool shellStarted = false;
        try
        {
            Diag("开始检测 WebView2…");
            bool wvReady = WebView2Available();
            if (!wvReady)
            {
                /* 本机没有 WebView2 运行时：联网自动补装，不要求用户手动装环境 */
                Diag("WebView2 不可用，尝试联网自动安装…");
                wvReady = TryInstallWebView2();
                Diag("自动安装结果：" + wvReady);
            }
            if (wvReady && WebView2Available())
            {
                RunShell(openUrl, child, logPath);
                shellStarted = true;
            }
            else
            {
                Diag("WebView2 运行时不可用，回退到 Edge --app 模式");
            }
        }
        catch (Exception ex)
        {
            Diag("无边框窗口启动失败，回退到 Edge --app：" + ex);
        }

        if (!shellStarted)
        {
            OpenInBrowser(openUrl);
            try { child.WaitForExit(); } catch { }
            return 0;
        }

        /* 无边框窗口关闭后，结束子进程 */
        try
        {
            if (child != null && !child.HasExited)
            {
                try { child.Kill(); } catch { }
            }
        }
        catch { }
        Diag("窗口关闭，进程退出");
        return 0;
    }

    /* ---------- 等待 Node 服务写入端口 ---------- */
    static string WaitForPort(string portFile, double seconds)
    {
        DateTime end = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < end)
        {
            try
            {
                if (File.Exists(portFile))
                {
                    string text = File.ReadAllText(portFile).Trim();
                    if (text.Length > 0)
                    {
                        /* 文件内容是 {"port":7788,"url":"http://..."}，够用就行，直接取 url 字段 */
                        int ui = text.IndexOf("\"url\":\"", StringComparison.Ordinal);
                        if (ui >= 0)
                        {
                            int start = ui + 7;
                            int endQuote = text.IndexOf('"', start);
                            if (endQuote > start) return text.Substring(start, endQuote - start);
                        }
                        int pi = text.IndexOf("\"port\":", StringComparison.Ordinal);
                        if (pi >= 0)
                        {
                            int ps = pi + 7;
                            int pe = ps;
                            while (pe < text.Length && char.IsDigit(text[pe])) pe++;
                            if (pe > ps) return "http://127.0.0.1:" + text.Substring(ps, pe - ps) + "/";
                        }
                    }
                }
            }
            catch { }
            Thread.Sleep(120);
        }
        return null;
    }

    static bool WebView2Available()
    {
        try
        {
            Diag("调用 GetAvailableBrowserVersionString…");
            string v = CoreWebView2Environment.GetAvailableBrowserVersionString();
            Diag("WebView2 运行时版本：" + v);
            return !string.IsNullOrEmpty(v);
        }
        catch (Exception ex)
        {
            Diag("检测 WebView2 失败：" + ex.Message);
            return false;
        }
    }

    /* ---------- 无边框窗口 + WebView2 ---------- */
    static void RunShell(string url, Process child, string logPath)
    {
        ShellForm form = new ShellForm();
        form.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Rectangle wa = Screen.PrimaryScreen.WorkingArea;
        int winW = (int)(wa.Width * 0.92);
        int winH = (int)(wa.Height * 0.92);
        if (winW < 1024) winW = Math.Min(wa.Width, 1024);
        if (winH < 680) winH = Math.Min(wa.Height, 680);
        form.Size = new Size(winW, winH);
        form.MinimumSize = new Size(Math.Min(1024, wa.Width), Math.Min(680, wa.Height));
        form.StartPosition = FormStartPosition.Manual;
        form.Location = new Point(wa.Left + (wa.Width - winW) / 2, wa.Top + (wa.Height - winH) / 2);
        form.BackColor = Color.FromArgb(15, 15, 18);
        form.Text = "@@PRODUCT@@";

        WebView2 web = new WebView2();
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = Color.FromArgb(15, 15, 18);
        form.Controls.Add(web);

        form.Shown += delegate
        {
            try { form.Activate(); } catch { }
            StartWebView(form, web, url);
        };
        form.FormClosed += delegate
        {
            if (child != null && !child.HasExited)
            {
                try { child.Kill(); } catch { }
            }
        };
        /* 子进程退出 → 关闭窗口 */
        Thread watcher = new Thread(delegate()
        {
            try { child.WaitForExit(); } catch { }
            try
            {
                if (form != null && !form.IsDisposed)
                    form.BeginInvoke(new Action(delegate { try { form.Close(); } catch { } }));
            }
            catch { }
        });
        watcher.IsBackground = true;
        watcher.Start();

        Application.Run(form);
    }

    static async void StartWebView(ShellForm form, WebView2 web, string url)
    {
        try
        {
            string userData = Path.Combine(RuntimeDir, "webview-data");
            Directory.CreateDirectory(userData);
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userData, null);
            await web.EnsureCoreWebView2Async(env);

            web.CoreWebView2.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs e)
            {
                string msg = null;
                try { msg = e.TryGetWebMessageAsString(); } catch { }
                if (msg == null) return;
                HandleWindowMessage(form, web, msg);
            };
            web.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
            {
                if (!e.IsSuccess) Diag("页面加载失败：" + e.WebErrorStatus);
            };
            web.CoreWebView2.Navigate(url);
        }
        catch (Exception ex)
        {
            Diag("WebView2 初始化失败：" + ex);
            try
            {
                MessageBox.Show("内置窗口初始化失败，已改用普通窗口显示。\n\n" + ex.Message, "@@PRODUCT@@",
                    MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
            catch { }
            try { form.Close(); } catch { }
            OpenInBrowser(url);
        }
    }

    static void HandleWindowMessage(ShellForm form, WebView2 web, string msg)
    {
        try
        {
            if (msg == "win-drag")
            {
                ReleaseCapture();
                SendMessage(form.Handle, 0xA1, (IntPtr)2, IntPtr.Zero); /* WM_NCLBUTTONDOWN, HTCAPTION */
                return;
            }
            if (msg == "win-min")
            {
                form.WindowState = FormWindowState.Minimized;
                return;
            }
            if (msg == "win-max")
            {
                if (form.WindowState == FormWindowState.Maximized) form.WindowState = FormWindowState.Normal;
                else form.WindowState = FormWindowState.Maximized;
                PostState(web, form);
                return;
            }
            if (msg == "win-close")
            {
                form.Close();
                return;
            }
        }
        catch (Exception ex) { Diag("处理窗口消息失败：" + ex.Message); }
    }

    static void PostState(WebView2 web, ShellForm form)
    {
        try
        {
            if (web.CoreWebView2 == null) return;
            web.CoreWebView2.PostWebMessageAsString(
                form.WindowState == FormWindowState.Maximized ? "state:max" : "state:normal");
        }
        catch { }
    }

    /* ---------- 自动安装 WebView2 运行时（官方 Evergreen 引导包，约 2MB） ---------- */
    static bool TryInstallWebView2()
    {
        string marker = Path.Combine(RuntimeDir, "webview2-install-failed");
        try
        {
            if (File.Exists(marker))
            {
                DateTime t = File.GetLastWriteTime(marker);
                if ((DateTime.Now - t).TotalDays < 7)
                {
                    Diag("7 天内安装失败过，跳过自动安装");
                    return false;
                }
            }
        }
        catch { }

        SplashForm splash = new SplashForm("首次运行：正在准备界面运行环境…");
        bool ok = false;
        try
        {
            splash.Show();
            splash.Refresh();
            Application.DoEvents();

            string setup = Path.Combine(RuntimeDir, "webview2setup.exe");
            if (!File.Exists(setup))
            {
                splash.SetText("正在下载 WebView2 运行环境（约 2 MB，首次运行需要联网）…");
                Application.DoEvents();
                try
                {
                    ServicePointManager.SecurityProtocol =
                        ServicePointManager.SecurityProtocol | SecurityProtocolType.Tls12;
                }
                catch { }
                WebClient wc = new WebClient();
                wc.Headers.Add("User-Agent", "fig-studio launcher");
                wc.DownloadFileAsync(new Uri("https://go.microsoft.com/fwlink/p/?LinkId=2124703"), setup);
                DateTime end = DateTime.UtcNow.AddMinutes(4);
                while (wc.IsBusy && DateTime.UtcNow < end)
                {
                    Application.DoEvents();
                    Thread.Sleep(50);
                }
                if (wc.IsBusy)
                {
                    try { wc.CancelAsync(); } catch { }
                    throw new Exception("下载超时");
                }
            }

            splash.SetText("正在安装 WebView2 运行环境（如果系统弹权限提示，请选择允许）…");
            Application.DoEvents();
            ProcessStartInfo psi = new ProcessStartInfo(setup, "/silent /install");
            psi.UseShellExecute = false;
            Process p = Process.Start(psi);
            while (!p.HasExited)
            {
                Application.DoEvents();
                Thread.Sleep(50);
            }
            ok = WebView2Available();
            if (ok)
            {
                try { File.Delete(marker); } catch { }
            }
            else
            {
                try { File.WriteAllText(marker, DateTime.Now.ToString("s")); } catch { }
            }
        }
        catch (Exception ex)
        {
            Diag("自动安装 WebView2 失败：" + ex.Message);
            try { File.WriteAllText(marker, DateTime.Now.ToString("s")); } catch { }
        }
        finally
        {
            try { splash.Close(); splash.Dispose(); } catch { }
            Application.DoEvents();
        }
        return ok;
    }

    /* ---------- 回退：Edge --app / 默认浏览器 ---------- */
    static void OpenInBrowser(string url)
    {
        try
        {
            string[] edges = new string[]
            {
                @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                @"C:\Program Files\Microsoft\Edge\Application\msedge.exe"
            };
            foreach (string edge in edges)
            {
                if (File.Exists(edge))
                {
                    Process.Start(edge, "--app=" + url + " --window-size=1500,960");
                    return;
                }
            }
        }
        catch { }
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo(url);
            psi.UseShellExecute = true;
            Process.Start(psi);
        }
        catch { }
    }

    /* ---------- 从 exe 资源里解压整包运行时（node.exe + 应用 + OpenPencil 引擎） ---------- */
    static void ExtractRuntimeZip(string dir)
    {
        string tmp = Path.Combine(dir, "runtime.zip.tmp");
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("runtime.zip"))
        {
            if (s == null) throw new Exception("内置运行时缺失");
            using (FileStream f = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                s.CopyTo(f);
            }
        }
        try
        {
            using (ZipArchive zip = ZipFile.OpenRead(tmp))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (entry.Name.Length == 0) continue; /* 目录项 */
                    string dest = Path.Combine(dir, entry.FullName.Replace('/', Path.DirectorySeparatorChar));
                    string parent = Path.GetDirectoryName(dest);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    entry.ExtractToFile(dest, true);
                }
            }
        }
        finally
        {
            try { File.Delete(tmp); } catch { }
        }
    }

    /* ---------- 从 exe 资源里解压 WebView2 DLL ---------- */
    static void ExtractWebView2(string dir)
    {
        /* 托管 DLL 直接从资源按字节加载；只有原生 loader 需要落盘（按进程位数选 x86/x64） */
        bool is64 = IntPtr.Size == 8;
        string name = is64 ? "webview2/WebView2Loader.x64.dll" : "webview2/WebView2Loader.x86.dll";
        Diag("提取 WebView2Loader（" + (is64 ? "x64" : "x86") + "）");
        ExtractResource(name, Path.Combine(dir, "WebView2Loader.dll"));
    }

    static void ExtractResource(string name, string dest)
    {
        try
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (s == null) { Diag("缺少内置资源：" + name); return; }
                using (FileStream f = new FileStream(dest, FileMode.Create, FileAccess.Write, FileShare.Read))
                {
                    s.CopyTo(f);
                }
            }
        }
        catch (IOException)
        {
            /* 文件正被另一个实例占用：直接复用 */
        }
        catch (Exception ex)
        {
            Diag("解压资源失败 " + name + "：" + ex.Message);
        }
    }

    static void Diag(string line)
    {
        try
        {
            File.AppendAllText(DiagPath, DateTime.Now.ToString("HH:mm:ss.fff") + "  " + line + Environment.NewLine, Encoding.UTF8);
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
            sb.Append('"').Append(args[i].Replace("\"", "\\\"")).Append('"');
        }
        return sb.ToString();
    }
}

/* 无边框、可拖动、可缩放的主窗口 */
class ShellForm : Form
{
    [DllImport("dwmapi.dll", PreserveSig = true)]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    const int WM_NCHITTEST = 0x0084;
    const int WM_GETMINMAXINFO = 0x0024;
    const int WM_NCCALCSIZE = 0x0083;
    const int WM_NCPAINT = 0x0085;
    const int WM_NCACTIVATE = 0x0086;

    [DllImport("user32.dll")]
    static extern IntPtr GetWindowDC(IntPtr hWnd);
    [DllImport("user32.dll")]
    static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")]
    static extern IntPtr CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse);
    [DllImport("user32.dll")]
    static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

    public ShellForm()
    {
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        ApplyDwmChrome(Handle);
        ApplyRoundRegion();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        ApplyRoundRegion();
    }

    /* Win11：保留 DWM 圆角/阴影，关闭系统描边；Win10 没有 DWM 圆角，用窗口 Region 做圆角并关闭 NC 渲染 */
    static void ApplyDwmChrome(IntPtr h)
    {
        try
        {
            int dark = 1;
            DwmSetWindowAttribute(h, 20, ref dark, sizeof(int)); /* DWMWA_USE_IMMERSIVE_DARK_MODE */
            int none = unchecked((int)0xFFFFFFFE);
            DwmSetWindowAttribute(h, 34, ref none, sizeof(int)); /* DWMWA_BORDER_COLOR = NONE */
            int round = 2;
            DwmSetWindowAttribute(h, 33, ref round, sizeof(int)); /* DWMWA_WINDOW_CORNER_PREFERENCE = ROUND */
            if (Environment.OSVersion.Version.Build < 22000)
            {
                int ncrp = 1;
                DwmSetWindowAttribute(h, 2, ref ncrp, sizeof(int)); /* Win10：关掉 DWM 非客户区渲染（否则有 1px 描边） */
            }
        }
        catch { }
    }

    /* Win10 圆角兜底（Win11 交给 DWM，避免 Region 造成锯齿） */
    void ApplyRoundRegion()
    {
        if (!IsHandleCreated) return;
        if (Environment.OSVersion.Version.Build >= 22000) return;
        try
        {
            if (WindowState == FormWindowState.Maximized)
            {
                SetWindowRgn(Handle, IntPtr.Zero, true);
                return;
            }
            int r = 14;
            IntPtr rgn = CreateRoundRectRgn(0, 0, Width + 1, Height + 1, r, r);
            SetWindowRgn(Handle, rgn, true);
        }
        catch { }
    }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            /* WS_POPUP | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU */
            cp.Style = unchecked((int)0x80000000) | 0x00040000 | 0x00020000 | 0x00010000 | 0x00080000;
            cp.ClassStyle |= 0x00020000; /* CS_DROPSHADOW */
            return cp;
        }
    }

    protected override void WndProc(ref Message m)
    {
        /* 客户区覆盖整个窗口：去掉 WS_THICKFRAME 带来的系统非客户区（窗口边框/标题栏残留） */
        if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
        {
            m.Result = IntPtr.Zero;
            return;
        }
        if (m.Msg == WM_NCHITTEST)
        {
            base.WndProc(ref m);
            if (m.Result.ToInt64() == 1 /* HTCLIENT */ && WindowState != FormWindowState.Maximized)
            {
                int screenX = (short)(m.LParam.ToInt64() & 0xFFFF);
                int screenY = (short)((m.LParam.ToInt64() >> 16) & 0xFFFF);
                Point p = PointToClient(new Point(screenX, screenY));
                int grip = 6;
                bool left = p.X <= grip;
                bool right = p.X >= ClientSize.Width - grip;
                bool top = p.Y <= grip;
                bool bottom = p.Y >= ClientSize.Height - grip;
                int ht = 0;
                if (top && left) ht = 13;
                else if (top && right) ht = 14;
                else if (bottom && left) ht = 16;
                else if (bottom && right) ht = 17;
                else if (left) ht = 10;
                else if (right) ht = 11;
                else if (top) ht = 12;
                else if (bottom) ht = 15;
                if (ht > 0) m.Result = (IntPtr)ht;
            }
            return;
        }
        if (m.Msg == WM_GETMINMAXINFO)
        {
            base.WndProc(ref m);
            try
            {
                MINMAXINFO mmi = (MINMAXINFO)Marshal.PtrToStructure(m.LParam, typeof(MINMAXINFO));
                Rectangle wa = Screen.FromHandle(Handle).WorkingArea;
                mmi.ptMaxPosition.x = wa.X;
                mmi.ptMaxPosition.y = wa.Y;
                mmi.ptMaxSize.x = wa.Width;
                mmi.ptMaxSize.y = wa.Height;
                Marshal.StructureToPtr(mmi, m.LParam, true);
                m.Result = IntPtr.Zero;
            }
            catch { }
            return;
        }
        base.WndProc(ref m);
    }

    [StructLayout(LayoutKind.Sequential)]
    struct MINMAXINFO
    {
        public POINT ptReserved;
        public POINT ptMaxSize;
        public POINT ptMaxPosition;
        public POINT ptMinTrackSize;
        public POINT ptMaxTrackSize;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct POINT
    {
        public int x;
        public int y;
    }
}

/* 安装/等待时的小提示窗（无边框、置顶） */
class SplashForm : Form
{
    [DllImport("dwmapi.dll", PreserveSig = true)]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    Label label;
    public SplashForm(string text)
    {
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(460, 120);
        BackColor = Color.FromArgb(22, 22, 28);
        ShowInTaskbar = false;
        TopMost = true;
        label = new Label();
        label.ForeColor = Color.FromArgb(230, 230, 235);
        label.BackColor = Color.Transparent;
        label.Font = new Font("Microsoft YaHei UI", 9.5f);
        label.TextAlign = ContentAlignment.MiddleCenter;
        label.Dock = DockStyle.Fill;
        label.Text = text;
        Controls.Add(label);
        try
        {
            int round = 2;
            DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int));
            int none = unchecked((int)0xFFFFFFFE);
            DwmSetWindowAttribute(Handle, 34, ref none, sizeof(int));
        }
        catch { }
    }
    public void SetText(string text)
    {
        label.Text = text;
        Refresh();
    }
}
