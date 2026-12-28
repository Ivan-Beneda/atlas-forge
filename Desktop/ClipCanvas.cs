using System.Drawing.Drawing2D;
using System.Drawing.Imaging;

namespace AtlasForge;

internal enum Surface { Preview, Contact, Strip, Scrub }

internal sealed class ClipCanvas : Control
{
    internal static readonly Color Ink = Color.FromArgb(238, 245, 253);
    internal static readonly Color Pale = Color.FromArgb(186, 203, 221);
    internal static readonly Color Aqua = Color.FromArgb(123, 236, 235);
    internal static readonly Color Amber = Color.FromArgb(255, 205, 127);
    internal static readonly Color Night = Color.FromArgb(17, 26, 37);
    internal static readonly Color Rack = Color.FromArgb(26, 36, 48);
    internal static readonly Color Tile = Color.FromArgb(37, 51, 67);
    internal static readonly Color Selected = Color.FromArgb(30, 65, 77);
    internal static readonly Color Line = Color.FromArgb(63, 81, 99);
    private readonly ClipSession edit;
    private readonly Surface kind;
    private readonly List<(Rectangle Area, int Index)> markers = [];
    private readonly Font mono = new("Consolas", 9.5f);
    internal Action<int, bool>? Pick;
    internal Action<int>? Jump;
    internal int Matte;
    internal bool Ghost;
    private Rectangle target;

    internal ClipCanvas(ClipSession state, Surface purpose)
    {
        edit = state;
        kind = purpose;
        Dock = DockStyle.Fill;
        Margin = Padding.Empty;
        TabStop = false;
        DoubleBuffered = ResizeRedraw = true;
        Cursor = purpose switch
        {
            Surface.Preview => Cursors.Default, Surface.Contact => Cursors.Cross, _ => Cursors.Hand
        };
        AccessibleRole = purpose == Surface.Scrub ? AccessibleRole.Slider : AccessibleRole.Graphic;
    }

    private int D(int n) => LogicalToDeviceUnits(n);
    private static void Fill(Graphics g, Color color, Rectangle area)
    {
        using var brush = new SolidBrush(color);
        g.FillRectangle(brush, area);
    }

    private void Label(Graphics g, string value, Rectangle area, Color color,
        TextFormatFlags flags = TextFormatFlags.Left)
    {
        TextRenderer.DrawText(g, value, mono, area, color,
            flags | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding);
    }

    internal static void SpriteAt(Graphics g, Bitmap image, Frame f, Rectangle area, bool ghost = false)
    {
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        if (ghost)
        {
            using var attributes = new ImageAttributes();
            attributes.SetColorMatrix(new ColorMatrix { Matrix33 = .35f });
            g.DrawImage(image, area, f.X, f.Y, f.W, f.H, GraphicsUnit.Pixel, attributes);
        }
        else g.DrawImage(image, area, f.X, f.Y, f.W, f.H, GraphicsUnit.Pixel);
    }

    internal static Rectangle Contain(int w, int h, Rectangle area)
    {
        float s = Math.Max(.001f, Math.Min(area.Width / (float)w, area.Height / (float)h));
        int width = Math.Max(1, (int)Math.Round(w * s)), height = Math.Max(1, (int)Math.Round(h * s));
        return new(area.X + (area.Width - width) / 2, area.Y + (area.Height - height) / 2, width, height);
    }

    private void Preview(Graphics g)
    {
        bool light = Matte == 2;
        g.Clear(light ? Color.FromArgb(230, 233, 233) : Matte == 0 ? Color.FromArgb(43, 60, 79) : Night);
        int step = D(Matte == 0 ? 20 : 13);
        if (!light)
        {
            using var brush = new SolidBrush(Matte == 0 ? Color.FromArgb(85, 109, 134) : Tile);
            for (int y = 0; y < Height; y += step)
                for (int x = 0; x < Width; x += step)
                {
                    if (Matte == 0) g.FillRectangle(brush, x, y, D(2), D(2));
                    else if ((x / step + y / step) % 2 == 0) g.FillRectangle(brush, x, y, step, step);
                }
        }
        using var line = new Pen(Color.FromArgb(44, 188, 218, 253));
        g.DrawLine(line, Width / 2, 0, Width / 2, Height);
        g.DrawLine(line, 0, Height / 2, Width, Height / 2);
        var sheet = edit.Current.Sheet;
        double scale = Math.Max(.001, Math.Min((Width - D(50)) / (double)sheet.Frames.Max(f => f.W),
            (Height - D(48)) / (double)sheet.Frames.Max(f => f.H)));
        if (scale >= 1) scale = Math.Floor(scale);
        Rectangle Area(Frame f)
        {
            int w = Math.Max(1, (int)Math.Round(f.W * scale)), h = Math.Max(1, (int)Math.Round(f.H * scale));
            return new((Width - w) / 2, (Height - h) / 2, w, h);
        }
        if (Ghost && edit.Beats.Length > 1)
        {
            var neighbors = new HashSet<int>();
            foreach (int i in new[] {edit.Current.Index - 1, edit.Current.Index + 1})
            {
                if (edit.Current.Clip.Mode == "once" && (i < 0 || i >= edit.Beats.Length)) continue;
                neighbors.Add(edit.Beats[(i + edit.Beats.Length) % edit.Beats.Length].Frame);
            }
            foreach (int i in neighbors)
            {
                var cell = edit.Rect(i);
                SpriteAt(g, edit.Current.Source.Image, cell, Area(cell), true);
            }
        }
        var active = edit.Rect(edit.Frame);
        var box = Area(active);
        SpriteAt(g, edit.Current.Source.Image, active, box);
        var text = light ? Night : Pale;
        using var rule = new Pen(text, D(1));
        foreach (int u in new[] {-1, 1})
            foreach (int v in new[] {-1, 1})
            {
                int x = (u < 0 ? box.Right : box.Left) - u * D(4);
                int y = (v < 0 ? box.Bottom : box.Top) - v * D(4);
                g.DrawLine(rule, x, y, x + u * D(10), y);
                g.DrawLine(rule, x, y, x, y + v * D(10));
            }
        var top = new Rectangle(D(12), D(4), Width - D(24), D(22));
        var bottom = top with { Y = Height - D(26) };
        Label(g, $"{scale * 100:0}%", top, text);
        Label(g, $"#{edit.Frame:000}", top, light ? Night : Amber, TextFormatFlags.Right);
        Label(g, $"{active.W} × {active.H} px", bottom, text);
        Label(g, $"X {active.X}   Y {active.Y}", bottom, text, TextFormatFlags.Right);
    }

    private void Contact(Graphics g)
    {
        g.Clear(Tile);
        var sheet = edit.Current.Sheet;
        var cut = edit.Current.Clip;
        target = Contain(sheet.W, sheet.H, Rectangle.Inflate(ClientRectangle, -D(3), -D(3)));
        var source = edit.Current.Source.Image;
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        g.DrawImage(source, target, 0, 0, source.Width, source.Height, GraphicsUnit.Pixel);
        var cells = sheet.Frames;
        var scaleX = target.Width / (double)sheet.W;
        var scaleY = target.Height / (double)sheet.H;
        Rectangle Cell(int n)
        {
            var f = cells[n - 1];
            return new(target.X + (int)Math.Round(f.X * scaleX), target.Y + (int)Math.Round(f.Y * scaleY),
                Math.Max(1, (int)Math.Round(f.W * scaleX)), Math.Max(1, (int)Math.Round(f.H * scaleY)));
        }
        using var active = new Pen(Amber, D(2));
        using var border = new Pen(Line);
        using var range = new Pen(Color.FromArgb(151, Aqua), D(1));
        for (int i = 1; i <= cells.Count; i++)
        {
            var area = Cell(i);
            bool inside = i >= cut.First && i <= cut.Last;
            if (!inside) Fill(g, Color.FromArgb(94, Night), area);
            g.DrawRectangle(inside ? range : border, area);
        }
        g.DrawRectangle(active, Cell(edit.Frame));
    }

    private void Strip(Graphics g)
    {
        g.Clear(Night);
        markers.Clear();
        int count = edit.Beats.Length, pos = edit.Current.Index;
        int visible = Math.Clamp(Width / D(66), 1, count);
        int first = Math.Clamp(pos / visible * visible, 0, count - visible);
        int units = edit.Beats.Skip(first).Take(visible).Sum(b => b.Hold);
        int baseWidth = Math.Min(D(53), Width / visible);
        int slack = Width - visible * baseWidth;
        int x = 0, cumulative = 0;
        using var outline = new Pen(Amber, D(1));
        using var border = new Pen(Line);
        for (int n = 0; n < visible; n++)
        {
            int i = first + n;
            var beat = edit.Beats[i];
            var cell = edit.Rect(beat.Frame);
            cumulative += beat.Hold;
            int right = baseWidth * (n + 1) + slack * cumulative / units;
            var area = new Rectangle(x + D(2), D(2), Math.Max(1, right - x - D(5)), Height - D(5));
            bool active = i == pos;
            markers.Add((area, i));
            Fill(g, active ? Color.FromArgb(51, 67, 68) : Tile, area);
            g.DrawRectangle(active ? outline : border, area);
            var box = Rectangle.Inflate(area, -D(4), -D(8));
            box.Y += D(14);
            box.Height -= D(14);
            SpriteAt(g, edit.Current.Source.Image, cell, Contain(cell.W, cell.H, box));
            var top = new Rectangle(area.X + D(5), area.Y, area.Width - D(10), D(21));
            Label(g, beat.Frame.ToString("00"), top, active ? Amber : Ink);
            Label(g, beat.Hold + "×", top, active ? Amber : Pale, TextFormatFlags.Right);
            for (int j = 0; j < beat.Hold; j++)
            {
                int unit = area.Width * j / beat.Hold;
                int width = area.Width * (j + 1) / beat.Hold - unit;
                Fill(g, active ? Amber : Pale, new Rectangle(area.X + unit + 1, area.Bottom - D(5),
                    Math.Max(1, width - D(2)), D(2)));
            }
            x = right;
        }
    }

    private void Scrub(Graphics g)
    {
        g.Clear(Night);
        int pad = D(6), length = Width - 2 * pad;
        int fill = edit.Total <= 1 ? 0 : length * edit.Tick / (edit.Total - 1);
        var line = new Rectangle(pad, Height / 2 - D(2), length, D(4));
        Fill(g, Line, line);
        Fill(g, Aqua, line with { Width = fill });
        Fill(g, Ink, new Rectangle(pad + fill - D(4), Height / 2 - D(9), D(8), D(18)));
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (Width < 10 || Height < 10) return;
        switch (kind)
        {
            case Surface.Preview: Preview(e.Graphics); break;
            case Surface.Contact: Contact(e.Graphics); break;
            case Surface.Strip: Strip(e.Graphics); break;
            case Surface.Scrub: Scrub(e.Graphics); break;
        }
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        if (kind == Surface.Strip)
        {
            foreach (var (area, index) in markers)
                if (area.Contains(e.Location)) { Jump?.Invoke(index); break; }
        }
        if (kind == Surface.Contact && target.Contains(e.Location))
        {
            var sheet = edit.Current.Sheet;
            int x = (e.X - target.X) * sheet.W / target.Width;
            int y = (e.Y - target.Y) * sheet.H / target.Height;
            int n = sheet.Frames.FindIndex(f => x >= f.X && x < f.X + f.W && y >= f.Y && y < f.Y + f.H);
            if (n >= 0) Pick?.Invoke(n + 1, (ModifierKeys & Keys.Shift) != 0);
        }
        if (kind == Surface.Scrub) Seek(e.X);
    }

    private void Seek(int x)
    {
        int pad = D(6), width = Math.Max(1, Width - 2 * pad);
        Jump?.Invoke((int)Math.Round(Math.Clamp(x - pad, 0, width) * (edit.Total - 1d) / width));
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (kind == Surface.Scrub && e.Button == MouseButtons.Left && Capture) Seek(e.X);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) mono.Dispose();
        base.Dispose(disposing);
    }
}
