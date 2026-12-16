using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Linq;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class DesktopCaptureSmoke
{
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr word, IntPtr coordinates);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
    [DllImport("dwmapi.dll")] private static extern int DwmFlush();

    [STAThread]
    private static int Main()
    {
        try
        {
            Run();
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            return 1;
        }
    }

    private static void Run()
    {
        DesktopCapture.EnableDpiAwareness();
        Application.EnableVisualStyles();
        var area = Screen.PrimaryScreen.WorkingArea;
        var bounds = new Rectangle(area.Right - 350, area.Bottom - 250, 320, 220);
        using (var snapshot = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppRgb))
        {
            using (var painter = Graphics.FromImage(snapshot)) painter.Clear(Color.MediumVioletRed);
            foreach (ScreenshotAction action in Enum.GetValues(typeof(ScreenshotAction)))
                CheckSelection(snapshot, bounds, action);
            using (var picker = new ScreenshotSelection(snapshot, bounds))
            {
                picker.Show();
                var escape = Message.Create(picker.Handle, 0x0100, new IntPtr((int)Keys.Escape), IntPtr.Zero);
                Check(picker.PreProcessMessage(ref escape) && picker.DialogResult == DialogResult.Cancel,
                    "Escape did not cancel screen selection.");
            }
            CheckPin(snapshot, bounds.Location);
            CheckShadow(snapshot);
        }
        Console.WriteLine("Selection, crop, screen capture, topmost window, move, coalesced resize, full frame, shadow, zoom and close passed.");
    }

    private static void CheckSelection(Bitmap snapshot, Rectangle bounds, ScreenshotAction action)
    {
        using (var picker = new ScreenshotSelection(snapshot, bounds))
        {
            picker.Show();
            SendMouse(picker, 0x0201, 1, 180, 150);
            SendMouse(picker, 0x0200, 1, 60, 70);
            SendMouse(picker, 0x0202, 0, 60, 70);
            Check(picker.Selection == new Rectangle(60, 70, 120, 80), "Reverse selection geometry changed.");
            var actions = picker.Controls.OfType<FlowLayoutPanel>().Single();
            actions.Controls.OfType<Button>().ElementAt((int)action).PerformClick();
            Check(picker.DialogResult == DialogResult.OK && picker.Action == action, "Selection command failed.");
            using (var crop = snapshot.Clone(picker.Selection, PixelFormat.Format32bppRgb))
            {
                Check(crop.Size == new Size(120, 80) && crop.GetPixel(0, 0).ToArgb() == Color.MediumVioletRed.ToArgb(), "Crop changed source pixels.");
                using (var output = new MemoryStream())
                {
                    crop.Save(output, ImageFormat.Png);
                    output.Position = 0;
                    using (var png = new Bitmap(output))
                        Check(png.Size == crop.Size && png.GetPixel(0, 0).ToArgb() == crop.GetPixel(0, 0).ToArgb(), "PNG changed the original crop.");
                }
            }
            picker.Close();
        }
    }

    private static void CheckPin(Bitmap snapshot, Point at)
    {
        var image = (Bitmap)snapshot.Clone();
        using (var painter = Graphics.FromImage(image))
        {
            painter.FillRectangle(Brushes.DeepSkyBlue, image.Width / 2, 0, image.Width / 2, image.Height / 2);
            painter.FillRectangle(Brushes.SeaGreen, 0, image.Height / 2, image.Width / 2, image.Height / 2);
            painter.FillRectangle(Brushes.Orange, image.Width / 2, image.Height / 2, image.Width / 2, image.Height / 2);
        }
        using (var pin = new PinnedScreenshot(image, at))
        {
            pin.Show();
            pin.Refresh();
            DwmFlush();
            Check((GetWindowLong(pin.Handle, -20) & 0x00000008) != 0, "Windows did not mark the pin topmost.");
            CheckCloseButton(pin, "opening the pin");
            using (var captured = DesktopCapture.ReadScreen(new Rectangle(pin.Left + 30, pin.Top + 30, 4, 4)))
                Check(captured.GetPixel(1, 1).ToArgb() == Color.MediumVioletRed.ToArgb(), "Desktop screenshot did not contain the fixture.");
            var origin = pin.Location;
            SendMouse(pin, 0x0201, 1, 45, 55);
            SendMouse(pin, 0x0200, 1, 29, 32);
            SendMouse(pin, 0x0202, 0, 45, 55);
            Check(pin.Location == new Point(origin.X - 16, origin.Y - 23), "Pin did not follow a drag.");
            var screen = Screen.FromControl(pin).WorkingArea;
            pin.Location = new Point(screen.Left + 40, screen.Top + 40);
            var anchor = pin.Location;
            var initial = pin.ClientSize;
            SendMouse(pin, 0x0200, 0, initial.Width - 7, initial.Height - 7);
            Check(pin.Cursor == Cursors.SizeNWSE, "Corner did not show the resize cursor.");
            ResizePin(pin, 80, 55);
            Check(pin.Location == anchor && pin.ClientSize == new Size(initial.Width + 80, initial.Height + 55),
                "Corner drag did not resize proportionally around the fixed top-left anchor.");
            CheckFullImage(pin, "enlarging");
            CheckCloseButton(pin, "enlarging");
            ResizePin(pin, -80, -55);
            Check(pin.Location == anchor && pin.ClientSize == initial, "Corner drag did not shrink the pinned image.");
            CheckFullImage(pin, "shrinking");
            CheckCloseButton(pin, "shrinking");
            var size = pin.Size;
            SendMouse(pin, 0x020A, 120 << 16, pin.Left + 80, pin.Top + 80);
            Check(pin.Width > size.Width && pin.Height > size.Height, "Pin did not zoom with the wheel.");
            CheckFullImage(pin, "wheel zooming");
            CheckCloseButton(pin, "wheel zooming");
            pin.Location = new Point(screen.Right - pin.Width, screen.Bottom - pin.Height);
            size = pin.Size;
            ResizePin(pin, 80, 55);
            Check(pin.Width > size.Width && pin.Height > size.Height && screen.Contains(pin.Bounds),
                "Pin by the screen edge could not expand as a whole within the work area.");
            CheckFullImage(pin, "fitting a larger image at the screen edge");
            pin.Location = new Point(screen.Left + 40, screen.Top + 40);
            CheckResizeQueue(pin);
            var close = CheckCloseButton(pin, "settling the drag");
            var click = new Point(close.Width / 2, close.Height / 2);
            SendMouse(close, 0x0201, 1, click.X, click.Y);
            SendMouse(close, 0x0202, 0, click.X, click.Y);
            Check(!pin.Visible, "Pin close button left the window visible.");
        }
    }

    private static Button CheckCloseButton(Form pin, string action)
    {
        Application.DoEvents();
        DwmFlush();
        var close = pin.Controls.OfType<Button>().Single();
        var bounds = close.RectangleToScreen(close.ClientRectangle);
        var window = pin.RectangleToScreen(pin.ClientRectangle);
        Check(window.Contains(bounds) && window.Right - bounds.Right <= 12 && bounds.Top - window.Top <= 12,
            "Close button was clipped or moved away from the top right after " + action +
            ". Window: " + window + ", button: " + bounds);
        var center = new Point(bounds.Left + bounds.Width / 2, bounds.Top + bounds.Height / 2);
        Check(WindowFromPoint(center) == close.Handle, "Close button did not receive mouse hits after " + action + ".");
        using (var frame = DesktopCapture.ReadScreen(new Rectangle(bounds.Left + 3, bounds.Top + 3, bounds.Width - 6, bounds.Height - 6)))
        {
            bool foundGlyph = false;
            for (int y = 0; y < frame.Height && !foundGlyph; y++)
                for (int x = 0; x < frame.Width && !foundGlyph; x++)
                {
                    var pixel = frame.GetPixel(x, y);
                    foundGlyph = pixel.R > 225 && pixel.G > 225 && pixel.B > 225;
                }
            Check(foundGlyph, "Close button glyph was covered after " + action + ".");
        }
        return close;
    }

    private static void CheckResizeQueue(Form pin)
    {
        var initial = pin.ClientSize;
        int x = initial.Width - 7;
        int y = initial.Height - 7;
        int changes = 0;
        pin.SizeChanged += (sender, args) => changes++;
        SendMouse(pin, 0x0201, 1, x, y);
        for (int i = 1; i <= 12; i++) SendMouse(pin, 0x0200, 1, x + i * 4, y + i * 3);
        Check(changes == 0, "A burst of mouse moves resized the window before the next frame.");
        var clock = Stopwatch.StartNew();
        while (changes == 0 && clock.ElapsedMilliseconds < 1000)
        {
            Application.DoEvents();
            Thread.Sleep(4);
        }
        Check(changes == 1 && pin.Width > initial.Width, "The next frame did not apply the latest pointer position.");
        CheckFullImage(pin, "the live drag preview");
        var preview = pin.ClientSize;
        SendMouse(pin, 0x0200, 1, x + 80, y + 55);
        SendMouse(pin, 0x0202, 0, x + 80, y + 55);
        Check(changes == 2 && pin.Width > preview.Width, "Releasing the mouse lost the final resize input.");
        CheckFullImage(pin, "settling the drag");
    }

    private static void CheckShadow(Bitmap snapshot)
    {
        var work = Screen.PrimaryScreen.WorkingArea;
        var at = new Point(work.Left + 85, work.Top + 85);
        var background = new Rectangle(at, snapshot.Size);
        background.Inflate(60, 60);
        using (var backdrop = new Form())
        using (var pin = new PinnedScreenshot((Bitmap)snapshot.Clone(), at))
        {
            backdrop.StartPosition = FormStartPosition.Manual;
            backdrop.FormBorderStyle = FormBorderStyle.None;
            backdrop.Bounds = background;
            backdrop.BackColor = Color.White;
            backdrop.TopMost = true;
            backdrop.Show();
            backdrop.Refresh();
            pin.Show();
            pin.Refresh();
            CheckShadowPixels(pin, background);
            ResizePin(pin, 32, 22);
            pin.Location = new Point(pin.Left - 12, pin.Top + 8);
            CheckShadowPixels(pin, background);
        }
    }

    private static void CheckShadowPixels(Form pin, Rectangle background)
    {
        Application.DoEvents();
        DwmFlush();
        using (var frame = DesktopCapture.ReadScreen(background))
        {
            int left = pin.Left - background.Left;
            int top = pin.Top - background.Top;
            int right = left + pin.Width;
            int bottom = top + pin.Height;
            int x = left + pin.Width / 2;
            int y = top + pin.Height / 2;
            var samples = new[] { frame.GetPixel(left - 3, y), frame.GetPixel(right + 2, y),
                frame.GetPixel(x, top - 3), frame.GetPixel(x, bottom + 2) };
            Check(frame.GetPixel(2, 2).R >= 250 && samples.All(pixel => pixel.R < 249),
                "The pinned window did not show a visible shadow on all four sides: " +
                string.Join(", ", samples.Select(pixel => pixel.R)));
        }
    }

    private static void CheckFullImage(Form pin, string action)
    {
        // Let Windows handle the resize paint instead of forcing a refresh.
        Application.DoEvents();
        DwmFlush();
        using (var frame = DesktopCapture.ReadScreen(new Rectangle(pin.Location, pin.ClientSize)))
        {
            int left = (int)(frame.Width * .43);
            int right = (int)(frame.Width * .57);
            int top = (int)(frame.Height * .43);
            int bottom = (int)(frame.Height * .57);
            Check(frame.GetPixel(left, top).ToArgb() == Color.MediumVioletRed.ToArgb() &&
                  frame.GetPixel(right, top).ToArgb() == Color.DeepSkyBlue.ToArgb() &&
                  frame.GetPixel(left, bottom).ToArgb() == Color.SeaGreen.ToArgb() &&
                  frame.GetPixel(right, bottom).ToArgb() == Color.Orange.ToArgb() &&
                  frame.GetPixel(frame.Width - 12, frame.Height / 3).ToArgb() == Color.DeepSkyBlue.ToArgb() &&
                  frame.GetPixel(frame.Width / 3, frame.Height - 12).ToArgb() == Color.SeaGreen.ToArgb(),
                  "The resized window did not repaint the complete scaled image after " + action + ".");
        }
    }

    private static void ResizePin(Form pin, int dx, int dy)
    {
        int x = pin.ClientSize.Width - 7;
        int y = pin.ClientSize.Height - 7;
        SendMouse(pin, 0x0201, 1, x, y);
        SendMouse(pin, 0x0200, 1, x + dx, y + dy);
        SendMouse(pin, 0x0202, 0, x + dx, y + dy);
    }

    private static void SendMouse(Control target, uint message, int word, int x, int y)
    {
        SendMessage(target.Handle, message, new IntPtr(word), new IntPtr((y << 16) | (x & 0xffff)));
    }

    private static void Check(bool condition, string error)
    {
        if (!condition) throw new InvalidOperationException(error);
    }
}
