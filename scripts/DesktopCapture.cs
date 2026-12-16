using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal sealed class DesktopCapture : NativeWindow, IDisposable
{
    private const int Hotkey = 1;
    private const int HotkeyMessage = 0x0312;
    private const uint AltControlNoRepeat = 0x4003;
    private readonly Timer delay = new Timer { Interval = 180 };
    private readonly List<PinnedScreenshot> pins = new List<PinnedScreenshot>();
    private bool selecting;

    [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] private static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] private static extern bool SetProcessDPIAware();

    internal bool HotkeyAvailable { get; private set; }

    internal static void EnableDpiAwareness()
    {
        try
        {
            if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
        }
        catch (EntryPointNotFoundException) { }
        SetProcessDPIAware();
    }

    internal DesktopCapture()
    {
        CreateHandle(new CreateParams { Parent = new IntPtr(-3) });
        HotkeyAvailable = RegisterHotKey(Handle, Hotkey, AltControlNoRepeat, (uint)Keys.P);
        delay.Tick += (sender, args) => { delay.Stop(); Capture(); };
    }

    internal void Request()
    {
        if (!selecting && !delay.Enabled) delay.Start();
    }

    protected override void WndProc(ref Message message)
    {
        if (message.Msg == HotkeyMessage && message.WParam.ToInt32() == Hotkey) Request();
        else base.WndProc(ref message);
    }

    internal static Bitmap ReadScreen(Rectangle bounds)
    {
        var snapshot = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppRgb);
        try
        {
            using (var graphics = Graphics.FromImage(snapshot))
                graphics.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size, CopyPixelOperation.SourceCopy);
            return snapshot;
        }
        catch
        {
            snapshot.Dispose();
            throw;
        }
    }

    private void Capture()
    {
        selecting = true;
        try
        {
            var bounds = SystemInformation.VirtualScreen;
            using (var snapshot = ReadScreen(bounds))
            using (var picker = new ScreenshotSelection(snapshot, bounds))
            {
                if (picker.ShowDialog() != DialogResult.OK) return;
                var location = new Point(bounds.X + picker.Selection.X, bounds.Y + picker.Selection.Y);
                using (var image = snapshot.Clone(picker.Selection, PixelFormat.Format32bppRgb))
                {
                    switch (picker.Action)
                    {
                        case ScreenshotAction.Pin:
                            Pin(image, location);
                            break;
                        case ScreenshotAction.Copy:
                            Clipboard.SetImage(image);
                            break;
                        case ScreenshotAction.Save:
                            SaveImage(image, null);
                            break;
                    }
                }
            }
        }
        catch (Exception error)
        {
            ShowError("无法完成截图。", error);
        }
        finally { selecting = false; }
    }

    private void Pin(Bitmap image, Point location)
    {
        var copy = (Bitmap)image.Clone();
        PinnedScreenshot pin = null;
        try
        {
            pin = new PinnedScreenshot(copy, location);
            pins.Add(pin);
            pin.FormClosed += (sender, args) => pins.Remove(pin);
            pin.Show();
        }
        catch
        {
            if (pin == null) copy.Dispose();
            else
            {
                pins.Remove(pin);
                pin.Dispose();
            }
            throw;
        }
    }

    internal static void SaveImage(Bitmap image, IWin32Window owner)
    {
        using (var dialog = new SaveFileDialog
        {
            Filter = "PNG 图片 (*.png)|*.png",
            DefaultExt = "png",
            FileName = "PaperLens-" + DateTime.Now.ToString("yyyy-MM-dd-HHmmss") + ".png"
        })
        {
            if ((owner == null ? dialog.ShowDialog() : dialog.ShowDialog(owner)) == DialogResult.OK)
                image.Save(dialog.FileName, ImageFormat.Png);
        }
    }

    internal static void ShowError(string message, Exception error)
    {
        PaperLensLauncher.ShowError(message + Environment.NewLine + error.Message);
    }

    public void Dispose()
    {
        delay.Dispose();
        if (HotkeyAvailable) UnregisterHotKey(Handle, Hotkey);
        DestroyHandle();
        foreach (var pin in pins.ToArray()) pin.Close();
    }
}

internal enum ScreenshotAction { Pin, Copy, Save }

internal sealed class ScreenshotSelection : Form
{
    private static readonly Color Accent = Color.FromArgb(78, 134, 255);
    private readonly Bitmap snapshot;
    private readonly Rectangle screenBounds;
    private readonly FlowLayoutPanel actions;
    private readonly Rectangle hintBounds;
    private Point origin;
    private bool dragging;

    internal Rectangle Selection { get; private set; }
    internal ScreenshotAction Action { get; private set; }

    internal ScreenshotSelection(Bitmap snapshot, Rectangle bounds)
    {
        this.snapshot = snapshot;
        screenBounds = bounds;
        var screen = Screen.FromPoint(Cursor.Position).Bounds;
        var hintWidth = Math.Min(screen.Width - 24, 320);
        hintBounds = new Rectangle(screen.Left - bounds.Left + (screen.Width - hintWidth) / 2,
            screen.Top - bounds.Top + 28, hintWidth, 38);
        Text = "PaperLens 区域截图";
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        Bounds = bounds;
        TopMost = true;
        ShowInTaskbar = false;
        DoubleBuffered = true;
        Cursor = Cursors.Cross;

        actions = new FlowLayoutPanel
        {
            AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(5),
            WrapContents = false, BackColor = Color.FromArgb(29, 35, 48), Cursor = Cursors.Default,
            Visible = false
        };
        AddAction("钉到桌面", ScreenshotAction.Pin, Accent);
        AddAction("复制", ScreenshotAction.Copy, actions.BackColor);
        AddAction("保存 PNG", ScreenshotAction.Save, actions.BackColor);
        Controls.Add(actions);
    }

    private void AddAction(string label, ScreenshotAction action, Color background)
    {
        var button = new Button
        {
            Text = label, AutoSize = true, MinimumSize = new Size(56, 30), FlatStyle = FlatStyle.Flat,
            ForeColor = Color.White, BackColor = background, Margin = new Padding(2)
        };
        button.FlatAppearance.BorderSize = 0;
        button.Click += (sender, args) => Finish(action);
        actions.Controls.Add(button);
    }

    private void Finish(ScreenshotAction action)
    {
        if (dragging || Selection.Width < 3 || Selection.Height < 3) return;
        Action = action;
        DialogResult = DialogResult.OK;
    }

    protected override bool ProcessCmdKey(ref Message message, Keys key)
    {
        if (key == Keys.Escape) { DialogResult = DialogResult.Cancel; return true; }
        if (key == Keys.Enter && !actions.ContainsFocus) { Finish(ScreenshotAction.Pin); return true; }
        return base.ProcessCmdKey(ref message, key);
    }

    protected override void OnMouseDown(MouseEventArgs args)
    {
        base.OnMouseDown(args);
        if (args.Button == MouseButtons.Right) { DialogResult = DialogResult.Cancel; return; }
        if (args.Button != MouseButtons.Left) return;
        actions.Hide();
        origin = args.Location;
        Selection = Rectangle.Empty;
        dragging = true;
        Capture = true;
        Invalidate();
    }

    protected override void OnMouseMove(MouseEventArgs args)
    {
        base.OnMouseMove(args);
        if (dragging) UpdateRegion(args.Location);
    }

    protected override void OnMouseUp(MouseEventArgs args)
    {
        base.OnMouseUp(args);
        if (!dragging || args.Button != MouseButtons.Left) return;
        UpdateRegion(args.Location);
        dragging = false;
        Capture = false;
        if (Selection.Width < 3 || Selection.Height < 3)
        {
            Selection = Rectangle.Empty;
            Invalidate();
            return;
        }

        var screen = Screen.FromPoint(new Point(screenBounds.X + args.X, screenBounds.Y + args.Y)).Bounds;
        screen.Offset(-screenBounds.X, -screenBounds.Y);
        screen.Intersect(ClientRectangle);
        var size = actions.GetPreferredSize(Size.Empty);
        int x = Math.Max(screen.Left + 4, Math.Min(screen.Right - size.Width - 4, Selection.Right - size.Width));
        int below = Selection.Bottom + 6;
        int y = below + size.Height <= screen.Bottom ? below : Selection.Top - size.Height - 6;
        actions.Location = new Point(x, Math.Max(screen.Top + 4, y));
        actions.Show();
    }

    protected override void OnMouseCaptureChanged(EventArgs args)
    {
        base.OnMouseCaptureChanged(args);
        if (!dragging || Capture) return;
        dragging = false;
        Selection = Rectangle.Empty;
        Invalidate();
    }

    private void UpdateRegion(Point target)
    {
        var previous = Selection;
        target.X = Math.Max(0, Math.Min(ClientSize.Width, target.X));
        target.Y = Math.Max(0, Math.Min(ClientSize.Height, target.Y));
        Selection = Rectangle.FromLTRB(Math.Min(origin.X, target.X), Math.Min(origin.Y, target.Y),
            Math.Max(origin.X, target.X), Math.Max(origin.Y, target.Y));
        Invalidate(Rectangle.Inflate(previous.IsEmpty ? Selection : Rectangle.Union(previous, Selection), 3, 3));
    }

    protected override void OnPaintBackground(PaintEventArgs args) { }

    protected override void OnPaint(PaintEventArgs args)
    {
        var graphics = args.Graphics;
        graphics.DrawImageUnscaled(snapshot, Point.Empty);
        var state = graphics.Save();
        if (Selection.Width > 0 && Selection.Height > 0) graphics.ExcludeClip(Selection);
        using (var shade = new SolidBrush(Color.FromArgb(112, Color.Black)))
            graphics.FillRectangle(shade, args.ClipRectangle);
        graphics.Restore(state);

        if (Selection.Width > 0 && Selection.Height > 0)
        {
            using (var border = new Pen(Accent, 2))
                graphics.DrawRectangle(border, Selection.X, Selection.Y, Selection.Width - 1, Selection.Height - 1);
        }
        else if (!dragging)
        {
            using (var background = new SolidBrush(Color.FromArgb(29, 35, 48))) graphics.FillRectangle(background, hintBounds);
            TextRenderer.DrawText(graphics, "拖动框选截图区域 · Esc 取消", Font, hintBounds, Color.White,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }
}

internal sealed class PinnedScreenshot : Form
{
    private const int GripSize = 22;
    private const int CloseSize = 24;
    private const int CloseInset = 6;
    private const int SizingFrameStyle = 0x00040000;
    private readonly Bitmap image;
    private readonly Button closeButton;
    private readonly ContextMenuStrip menu = new ContextMenuStrip();
    private readonly ImageAttributes edges = new ImageAttributes();
    private readonly Timer resizeFrame = new Timer { Interval = 16 };
    private readonly Timer wheelSettle = new Timer { Interval = 140 };
    private Point? grab;
    private bool resizing;
    private Point? pendingResize;
    private double resizeStartScale;
    private Point resizePointer;
    private Point resizeAnchor;
    private Rectangle resizeScreen;
    private double scale;

    [StructLayout(LayoutKind.Sequential)]
    private struct FrameMargins { internal int Left, Right, Top, Bottom; }

    [DllImport("dwmapi.dll")]
    private static extern int DwmExtendFrameIntoClientArea(IntPtr window, ref FrameMargins margins);

    internal PinnedScreenshot(Bitmap image, Point location)
    {
        this.image = image;
        Text = "PaperLens 置顶贴图";
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        DoubleBuffered = true;
        SetStyle(ControlStyles.Opaque | ControlStyles.ResizeRedraw, true);
        BackColor = Color.FromArgb(29, 35, 48);
        Cursor = Cursors.SizeAll;
        edges.SetWrapMode(WrapMode.TileFlipXY);
        resizeFrame.Tick += (sender, args) => ApplyResizeFrame();
        wheelSettle.Tick += (sender, args) => { wheelSettle.Stop(); Invalidate(); };
        ZoomTo(1, Screen.FromPoint(location).WorkingArea, location, Point.Empty);
        closeButton = new Button
        {
            Text = "×", AccessibleName = "关闭贴图", Size = new Size(CloseSize, CloseSize),
            FlatStyle = FlatStyle.Flat, Cursor = Cursors.Default,
            ForeColor = Color.White, BackColor = BackColor, TabStop = false
        };
        closeButton.FlatAppearance.BorderSize = 0;
        closeButton.Click += (sender, args) => Close();
        Controls.Add(closeButton);
        PositionCloseButton();
        menu.Items.Add("复制图片", null, (sender, args) => RunAction(() => Clipboard.SetImage(image)));
        menu.Items.Add("保存 PNG", null, (sender, args) => RunAction(() => DesktopCapture.SaveImage(image, this)));
        menu.Items.Add("关闭贴图", null, (sender, args) => Close());
        ContextMenuStrip = menu;
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var style = base.CreateParams;
            style.Style |= SizingFrameStyle;
            return style;
        }
    }

    protected override void WndProc(ref Message message)
    {
        const int CalculateClientArea = 0x0083;
        const int HitTest = 0x0084;
        if (message.Msg == CalculateClientArea && message.WParam != IntPtr.Zero)
        {
            // Keep the DWM frame and shadow, with the whole window available for our image.
            message.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref message);
        if (message.Msg == HitTest && message.Result.ToInt32() >= 10 && message.Result.ToInt32() <= 17)
            message.Result = new IntPtr(1);
    }

    protected override void OnHandleCreated(EventArgs args)
    {
        base.OnHandleCreated(args);
        // Let the Windows compositor retain the shadow as the window moves or resizes.
        var margins = new FrameMargins { Left = 1, Right = 1, Top = 1, Bottom = 1 };
        DwmExtendFrameIntoClientArea(Handle, ref margins);
    }

    protected override void OnShown(EventArgs args)
    {
        base.OnShown(args);
        PositionCloseButton();
    }

    protected override void OnClientSizeChanged(EventArgs args)
    {
        base.OnClientSizeChanged(args);
        PositionCloseButton();
    }

    private void PositionCloseButton()
    {
        if (closeButton == null) return;
        // The DWM frame affects the outer bounds. Place child controls in the actual client area.
        closeButton.Location = new Point(Math.Max(0, ClientSize.Width - CloseSize - CloseInset), CloseInset);
    }

    private Size ScaledImageSize()
    {
        return new Size(Math.Max(1, (int)Math.Round(image.Width * scale)), Math.Max(1, (int)Math.Round(image.Height * scale)));
    }

    private Rectangle ResizeGrip()
    {
        return new Rectangle(ClientSize.Width - GripSize, ClientSize.Height - GripSize, GripSize, GripSize);
    }

    private void ZoomTo(double requested, Rectangle workingArea, Point anchor, Point cursor)
    {
        double maximum = Math.Min(4.0, Math.Min((double)workingArea.Width / image.Width, (double)workingArea.Height / image.Height));
        scale = Math.Max(Math.Min(.1, maximum), Math.Min(maximum, requested));
        var picture = ScaledImageSize();
        // Leave enough room for the controls even when a very thin image is scaled down.
        const int minimumSize = CloseSize + 2 * CloseInset;
        var size = new Size(Math.Max(minimumSize, picture.Width), Math.Max(minimumSize, picture.Height));
        int x = anchor.X + cursor.X - (int)Math.Round(cursor.X * ((double)size.Width / Math.Max(1, ClientSize.Width)));
        int y = anchor.Y + cursor.Y - (int)Math.Round(cursor.Y * ((double)size.Height / Math.Max(1, ClientSize.Height)));
        var destination = new Rectangle(
            Math.Max(workingArea.Left, Math.Min(workingArea.Right - size.Width, x)),
            Math.Max(workingArea.Top, Math.Min(workingArea.Bottom - size.Height, y)), size.Width, size.Height);
        if (destination != Bounds) Bounds = destination;
    }

    private void RunAction(Action action)
    {
        try { action(); }
        catch (Exception error) { DesktopCapture.ShowError("无法处理贴图。", error); }
    }

    protected override bool ProcessCmdKey(ref Message message, Keys key)
    {
        if (key == Keys.Escape) { Close(); return true; }
        return base.ProcessCmdKey(ref message, key);
    }

    protected override void OnPaint(PaintEventArgs args)
    {
        var size = ScaledImageSize();
        var box = new Rectangle((ClientSize.Width - size.Width) / 2, (ClientSize.Height - size.Height) / 2, size.Width, size.Height);
        args.Graphics.Clear(BackColor);
        if (size == image.Size) args.Graphics.DrawImageUnscaled(image, box.Location);
        else
        {
            args.Graphics.InterpolationMode = resizing || wheelSettle.Enabled ?
                InterpolationMode.Bilinear : InterpolationMode.HighQualityBicubic;
            args.Graphics.DrawImage(image, box, 0, 0, image.Width, image.Height, GraphicsUnit.Pixel, edges);
        }
        var grip = ResizeGrip();
        using (var shade = new SolidBrush(Color.FromArgb(195, BackColor)))
            args.Graphics.FillRectangle(shade, grip);
        using (var line = new Pen(Color.White, 1.4F))
        {
            for (int length = 5; length <= 13; length += 4)
                args.Graphics.DrawLine(line, grip.Right - 4 - length, grip.Bottom - 4, grip.Right - 4, grip.Bottom - 4 - length);
        }
    }

    protected override void OnMouseDown(MouseEventArgs args)
    {
        base.OnMouseDown(args);
        if (args.Button != MouseButtons.Left) return;
        grab = args.Location;
        resizing = ResizeGrip().Contains(args.Location);
        if (resizing)
        {
            resizeStartScale = scale;
            resizePointer = PointToScreen(args.Location);
            resizeAnchor = Location;
            resizeScreen = Screen.FromControl(this).WorkingArea;
            Cursor = Cursors.SizeNWSE;
        }
        Capture = true;
    }

    protected override void OnMouseMove(MouseEventArgs args)
    {
        base.OnMouseMove(args);
        if (!grab.HasValue)
        {
            Cursor = ResizeGrip().Contains(args.Location) ? Cursors.SizeNWSE : Cursors.SizeAll;
            return;
        }
        if (resizing)
        {
            pendingResize = PointToScreen(args.Location);
            // Sample the newest pointer position once per frame instead of resizing on every message.
            if (!resizeFrame.Enabled) resizeFrame.Start();
            return;
        }
        var point = PointToScreen(args.Location);
        Location = new Point(point.X - grab.Value.X, point.Y - grab.Value.Y);
    }

    private void ApplyResizeFrame()
    {
        resizeFrame.Stop();
        if (!pendingResize.HasValue) return;
        var pointer = pendingResize.Value;
        pendingResize = null;
        double width = image.Width;
        double height = image.Height;
        int dx = pointer.X - resizePointer.X;
        int dy = pointer.Y - resizePointer.Y;
        ZoomTo(resizeStartScale + (dx * width + dy * height) / (width * width + height * height),
            resizeScreen, resizeAnchor, Point.Empty);
    }

    protected override void OnMouseUp(MouseEventArgs args)
    {
        base.OnMouseUp(args);
        if (args.Button == MouseButtons.Left) Capture = false;
    }

    protected override void OnMouseCaptureChanged(EventArgs args)
    {
        base.OnMouseCaptureChanged(args);
        if (Capture || Disposing || IsDisposed) return;
        grab = null;
        if (resizing)
        {
            resizing = false;
            ApplyResizeFrame();
            Invalidate();
        }
        Cursor = ResizeGrip().Contains(PointToClient(Cursor.Position)) ? Cursors.SizeNWSE : Cursors.SizeAll;
    }

    protected override void OnMouseWheel(MouseEventArgs args)
    {
        base.OnMouseWheel(args);
        if (args.Delta == 0 || grab.HasValue) return;
        wheelSettle.Stop();
        wheelSettle.Start();
        ZoomTo(scale * Math.Pow(1.15, args.Delta / 120.0), Screen.FromControl(this).WorkingArea, Location, args.Location);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            resizeFrame.Dispose();
            wheelSettle.Dispose();
            edges.Dispose();
            menu.Dispose();
            image.Dispose();
        }
        base.Dispose(disposing);
    }
}
