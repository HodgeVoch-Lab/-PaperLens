using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("PaperLens")]
[assembly: AssemblyProduct("PaperLens")]

internal static class PaperLensLauncher
{
    private enum Site { Offline, PaperLens, Occupied }

    [STAThread]
    private static int Main(string[] args)
    {
        bool headless = args.Contains("--no-browser");
        try
        {
            DesktopCapture.EnableDpiAwareness();
            Application.EnableVisualStyles();
            string pdfPath;
            int port = ReadArguments(args, out pdfPath);
            string workspace = FindWorkspace(args);
            string address = "http://127.0.0.1:" + port.ToString(CultureInfo.InvariantCulture) + "/";
            string inbox = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "PaperLens", "OpenPdf", port.ToString(CultureInfo.InvariantCulture));
            using (var startup = new Mutex(false, @"Local\PaperLens." + port))
            {
                bool ownsMutex;
                try { ownsMutex = startup.WaitOne(0); }
                catch (AbandonedMutexException) { ownsMutex = true; }
                try
                {
                    Site site = CheckSite(address);
                    if (site == Site.PaperLens)
                    {
                        if (!headless) OpenRequestedDocument(address, inbox, pdfPath);
                        if (ownsMutex && !headless)
                        {
                            using (var tray = new PaperLensTray(null, address, false)) Application.Run(tray);
                        }
                        return 0;
                    }
                    if (site == Site.Occupied)
                    {
                        throw new InvalidOperationException("端口 " + port + " 已被其他应用使用。请释放端口后重新启动。");
                    }
                    if (!ownsMutex)
                    {
                        WaitForSite(address, null);
                        if (!headless) OpenRequestedDocument(address, inbox, pdfPath);
                        return 0;
                    }

                    string captureCommand = headless ? null : "PAPERLENS_CAPTURE:" + Guid.NewGuid().ToString("N");
                    using (Process server = StartServer(port, workspace, captureCommand, inbox))
                    {
                        try
                        {
                            WaitForSite(address, server);
                            using (var tray = new PaperLensTray(server, address, headless, captureCommand))
                            {
                                if (!headless) OpenRequestedDocument(address, inbox, pdfPath);
                                Application.Run(tray);
                            }
                        }
                        finally
                        {
                            if (!server.HasExited)
                            {
                                try { server.Kill(); }
                                catch (InvalidOperationException) { }
                                server.WaitForExit(2000);
                            }
                        }
                    }
                    return 0;
                }
                finally
                {
                    if (ownsMutex) startup.ReleaseMutex();
                }
            }
        }
        catch (Exception error)
        {
            if (!headless) ShowError(error.Message);
            return 1;
        }
    }

    private static int ReadArguments(string[] args, out string pdfPath)
    {
        int port = 4173;
        pdfPath = null;
        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--no-browser" || args[i] == "--workspace") continue;
            if (args[i] == "--port")
            {
                if (++i < args.Length && int.TryParse(args[i], NumberStyles.None, CultureInfo.InvariantCulture, out port) &&
                    port >= 1024 && port <= 65535) continue;
                throw new ArgumentException("本机端口参数无效。");
            }
            if (pdfPath != null || !Path.GetExtension(args[i]).Equals(".pdf", StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("请直接双击 PaperLens.exe，或传入一个 PDF 文件。");
            pdfPath = Path.GetFullPath(args[i]);
            if (!File.Exists(pdfPath)) throw new FileNotFoundException("找不到要打开的 PDF。请先在 Zotero 中下载该附件。");
        }
        return port;
    }

    private static string FindWorkspace(string[] args)
    {
        if (args.Contains("--workspace")) return Directory.GetCurrentDirectory();
        var launcher = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
        if (launcher.Name.Equals("desktop-launcher", StringComparison.OrdinalIgnoreCase) &&
            launcher.Parent != null && launcher.Parent.Name.Equals(".local", StringComparison.OrdinalIgnoreCase))
            return launcher.Parent.Parent.FullName;
        return null;
    }

    private static void OpenRequestedDocument(string address, string inbox, string pdfPath)
    {
        if (pdfPath == null)
        {
            OpenBrowser(address);
            return;
        }
        Directory.CreateDirectory(inbox);
        foreach (string stale in Directory.EnumerateFiles(inbox, "*.ticket"))
        {
            try
            {
                if (File.GetLastWriteTimeUtc(stale) < DateTime.UtcNow.AddMinutes(-5)) File.Delete(stale);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
        string token = Guid.NewGuid().ToString("N");
        string pending = Path.Combine(inbox, token + ".tmp");
        try
        {
            File.WriteAllText(pending, pdfPath);
            File.Move(pending, Path.Combine(inbox, token + ".ticket"));
        }
        finally
        {
            File.Delete(pending);
        }
        OpenBrowser(address + "#open-pdf=" + token);
    }

    private static Site CheckSite(string address)
    {
        var request = (HttpWebRequest)WebRequest.Create(address);
        request.Proxy = null;
        request.AllowAutoRedirect = false;
        request.Timeout = 800;
        request.ReadWriteTimeout = 800;
        try
        {
            using (var response = (HttpWebResponse)request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream()))
            {
                var buffer = new char[1536];
                int read = reader.ReadBlock(buffer, 0, buffer.Length);
                return response.StatusCode == HttpStatusCode.OK &&
                    new string(buffer, 0, read).Contains("<title>PaperLens") ? Site.PaperLens : Site.Occupied;
            }
        }
        catch (WebException error)
        {
            if (error.Response == null) return Site.Offline;
            error.Response.Close();
            return Site.Occupied;
        }
    }

    private static void WaitForSite(string address, Process server)
    {
        var clock = Stopwatch.StartNew();
        do
        {
            if (server != null && server.HasExited)
                throw new InvalidOperationException("PaperLens 服务启动失败。请确认程序包已完整解压，且端口可用。");
            Site site = CheckSite(address);
            if (site == Site.PaperLens) return;
            if (site == Site.Occupied)
                throw new InvalidOperationException("本机端口已被其他应用使用。");
            Thread.Sleep(150);
        }
        while (clock.Elapsed < TimeSpan.FromSeconds(15));
        throw new TimeoutException("等待 PaperLens 启动超时。请重新打开程序。");
    }

    private static Process StartServer(int port, string workspace, string captureCommand, string inbox)
    {
        string launcherDirectory = AppDomain.CurrentDomain.BaseDirectory;
        string directory = workspace ?? launcherDirectory;
        var start = new ProcessStartInfo(Path.Combine(launcherDirectory, "runtime", "node.exe"), @"server\index.mjs");
        start.WorkingDirectory = directory;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        if (!File.Exists(start.FileName) || !File.Exists(Path.Combine(directory, "dist", "index.html")) ||
            !File.Exists(Path.Combine(directory, "server", "index.mjs")))
            throw new FileNotFoundException(workspace != null
                ? "找不到 PaperLens 的项目文件或本地运行时。请检查快捷方式指定的项目目录。"
                : "请先解压整个 ZIP，然后双击 PaperLens.exe。");

        if (workspace == null)
        {
            foreach (string key in start.EnvironmentVariables.Keys.Cast<string>().ToArray())
            {
                if (key.StartsWith("DEEPSEEK_", StringComparison.OrdinalIgnoreCase) ||
                    key.StartsWith("OPENAI_", StringComparison.OrdinalIgnoreCase) ||
                    key.StartsWith("PAPERLENS_", StringComparison.OrdinalIgnoreCase) ||
                    key.Equals("NODE_OPTIONS", StringComparison.OrdinalIgnoreCase) ||
                    key.Equals("NODE_PATH", StringComparison.OrdinalIgnoreCase))
                    start.EnvironmentVariables.Remove(key);
            }
            start.EnvironmentVariables["PAPERLENS_HOST"] = "127.0.0.1";
            start.EnvironmentVariables["PAPERLENS_AI_SETTINGS_FILE"] =
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PaperLens", "ai-settings.json");
        }
        start.EnvironmentVariables["PAPERLENS_PORT"] = port.ToString(CultureInfo.InvariantCulture);
        start.EnvironmentVariables["PAPERLENS_OPEN_PDF_INBOX"] = inbox;
        start.EnvironmentVariables.Remove("PAPERLENS_CAPTURE_BRIDGE");
        if (captureCommand != null)
        {
            start.EnvironmentVariables["PAPERLENS_CAPTURE_BRIDGE"] = captureCommand;
            start.RedirectStandardOutput = true;
        }
        return Process.Start(start);
    }

    internal static void OpenBrowser(string address)
    {
        try { Process.Start(new ProcessStartInfo(address) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception)
        {
            MessageBox.Show("请在浏览器中打开 " + address, "PaperLens", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    internal static void ShowError(string message)
    {
        MessageBox.Show(message, "PaperLens", MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}

internal sealed class PaperLensTray : ApplicationContext
{
    private readonly ContextMenuStrip menu = new ContextMenuStrip();
    private readonly NotifyIcon tray = new NotifyIcon();
    private readonly System.Windows.Forms.Timer monitor = new System.Windows.Forms.Timer { Interval = 1000 };
    private readonly Icon icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    private readonly DesktopCapture capture;
    private readonly Process server;
    private readonly string captureCommand;
    private int captureRequested;

    internal PaperLensTray(Process server, string address, bool headless, string captureCommand = null)
    {
        this.server = server;
        this.captureCommand = captureCommand;
        menu.Items.Add("打开 PaperLens", null, (sender, eventArgs) => PaperLensLauncher.OpenBrowser(address));
        menu.Items.Add("退出 PaperLens", null, (sender, eventArgs) => ExitThread());
        if (!headless)
        {
            capture = new DesktopCapture();
            menu.Items.Add(capture.HotkeyAvailable ? "区域截图（Ctrl+Alt+P）" : "区域截图", null,
                (sender, eventArgs) => capture.Request());
            tray.Icon = icon ?? SystemIcons.Application;
            tray.Text = "PaperLens";
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += (sender, eventArgs) => PaperLensLauncher.OpenBrowser(address);
            tray.Visible = true;
        }
        monitor.Tick += (sender, eventArgs) =>
        {
            if (Interlocked.Exchange(ref captureRequested, 0) != 0) capture.Request();
            if (server == null || !server.HasExited) return;
            if (!headless) PaperLensLauncher.ShowError("PaperLens 服务已停止。请重新打开程序。");
            ExitThread();
        };
        if (captureCommand != null)
        {
            server.OutputDataReceived += ReadCaptureCommand;
            server.BeginOutputReadLine();
            monitor.Interval = 160;
        }
        if (server != null) monitor.Start();
    }

    private void ReadCaptureCommand(object sender, DataReceivedEventArgs args)
    {
        if (args.Data == captureCommand) Interlocked.Exchange(ref captureRequested, 1);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            monitor.Dispose();
            if (captureCommand != null) server.OutputDataReceived -= ReadCaptureCommand;
            if (capture != null) capture.Dispose();
            tray.Dispose();
            menu.Dispose();
            if (icon != null) icon.Dispose();
        }
        base.Dispose(disposing);
    }
}
