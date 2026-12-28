using System.Diagnostics;
using System.Drawing.Drawing2D;

namespace AtlasForge;

// A sprite is drawn from the untouched source, always using the exact same
// rectangle as its exported AtlasTexture. One shared bitmap backs all frames.
internal sealed class FilmView : Control
{
    internal Sprite? Source;
    internal Sheet? Sheet;
    internal int[] Order = [];
    internal int Position;
    internal int Matte;
    internal Action<int>? Jump;
    private readonly bool strip;
    private int start;
    private int visible;

    internal FilmView(bool filmstrip)
    {
        strip = filmstrip;
        Dock = DockStyle.Fill;
        DoubleBuffered = ResizeRedraw = true;
        TabStop = false;
        AccessibleName = strip ? "Animation thumbnails" : "Frame preview";
        Cursor = strip ? Cursors.Hand : Cursors.Default;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.Clear(!strip && Matte == 2 ? Color.FromArgb(242, 240, 230) : Color.FromArgb(17, 21, 31));
        if (!strip && Matte != 2)
        {
            using var brush = new SolidBrush(Color.FromArgb(45, 50, 64));
            int step = LogicalToDeviceUnits(Matte == 0 ? 18 : 12);
            for (int y = 0; y < Height; y += step)
                for (int x = 0; x < Width; x += step)
                {
                    if (Matte == 0) g.FillRectangle(brush, x, y, 2, 2);
                    else if ((y / step + x / step) % 2 == 0) g.FillRectangle(brush, x, y, step, step);
                }
        }
        if (Sheet == null || Source == null || Order.Length == 0) return;
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        void Draw(int i, Rectangle box)
        {
            var f = Sheet.Frames[Order[i]];
            float scale = Math.Max(.001f, Math.Min(box.Width / (float)f.W, box.Height / (float)f.H));
            int w = Math.Max(1, (int)(f.W * scale)), h = Math.Max(1, (int)(f.H * scale));
            var area = new Rectangle(box.Left + (box.Width - w) / 2, box.Top + (box.Height - h) / 2, w, h);
            g.DrawImage(Source.Image, area, f.X, f.Y, f.W, f.H, GraphicsUnit.Pixel);
        }
        if (!strip)
        {
            int pad = LogicalToDeviceUnits(22);
            Draw(Position, Rectangle.Inflate(ClientRectangle, -pad, -pad));
            return;
        }

        visible = Math.Clamp(Width / LogicalToDeviceUnits(80), 1, Order.Length);
        start = Math.Clamp(Position / visible * visible, 0, Order.Length - visible);
        int caption = LogicalToDeviceUnits(24), inset = LogicalToDeviceUnits(8);
        using var paint = new SolidBrush(Color.FromArgb(59, 47, 37));
        using var outline = new Pen(MotionDialog.Amber, 2);
        for (int i = start; i < start + visible; i++)
        {
            var rect = new Rectangle((i - start) * Width / visible + 2, 2, Width / visible - 4, Height - 5);
            bool active = i == Position;
            if (active)
            {
                g.FillRectangle(paint, rect);
                g.DrawRectangle(outline, rect);
            }
            var pic = new Rectangle(rect.Left + inset, inset, rect.Width - 2 * inset, rect.Height - caption - inset);
            Draw(i, pic);
            var label = new Rectangle(rect.Left, rect.Bottom - caption, rect.Width, caption);
            TextRenderer.DrawText(g, (Order[i] + 1).ToString("00"), Font, label,
                active ? MotionDialog.Amber : Color.Silver, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }

    protected override void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (!strip || visible <= 0 || Width <= 0 || e.X < 0 || e.X >= Width) return;
        Jump?.Invoke(start + e.X * visible / Width);
    }
}

internal sealed class MotionDialog : Form
{
    internal static readonly Color Amber = Color.FromArgb(255, 189, 97);
    private static readonly Color Dark = Color.FromArgb(28, 31, 39);
    private static readonly Color PanelColor = Color.FromArgb(45, 50, 61);
    private readonly FilmView preview = new(false), frames = new(true);
    internal readonly NumericUpDown Columns = Number("Columns", 128, 8), Rows = Number("Rows", 128, 1),
        Fps = Number("Frames per second", 30, 10);
    internal readonly CheckBox Ping = new() { Text = "Ping-pong", AutoSize = true, Dock = DockStyle.Fill };
    internal readonly Button Export, Play, ToClips;
    private readonly Label info = Caption("", true), count = Caption(""),
        note = Caption("Extract the ZIP into a new Godot folder. Set Sprite Frames to motion.tres on an AnimatedSprite2D.");
    private readonly TrackBar scrub = new() { Dock = DockStyle.Fill, Minimum = 0, TickStyle = TickStyle.None, AccessibleName = "Loop position" };
    private readonly System.Windows.Forms.Timer timer = new() { Interval = 16 };
    private readonly Stopwatch clock = new();
    private Sprite source = Packing.Samples("moth").Single();
    private Sheet? grid;
    private int[] order = [];
    private int anchor;
    private bool syncing;
    private Motion ReadClip() => new((int)Fps.Value, Ping.Checked);
    internal int Step => preview.Position;

    private static Label Caption(string text, bool bright = false) => new()
    {
        Text = text, AutoEllipsis = true, Dock = DockStyle.Fill,
        ForeColor = bright ? Amber : Color.FromArgb(207, 213, 227),
        TextAlign = ContentAlignment.MiddleLeft, UseMnemonic = false
    };
    private static NumericUpDown Number(string name, int maximum, int value) => new()
    {
        AccessibleName = name, Minimum = 1, Maximum = maximum, Value = value,
        Dock = DockStyle.Fill, ForeColor = Color.White, BackColor = Color.FromArgb(19, 22, 30)
    };
    private static TableLayoutPanel LayoutRow(params int[] sizes)
    {
        var row = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = sizes.Length, RowCount = 1, Margin = Padding.Empty };
        foreach (int size in sizes) row.ColumnStyles.Add(size > 0 ? new(SizeType.Absolute, size) : new(SizeType.Percent, -size));
        row.RowStyles.Add(new(SizeType.Percent, 100));
        return row;
    }
    private Button ActionButton(string name, Action run, bool primary = false)
    {
        var b = new Button
        {
            Text = name, Dock = DockStyle.Fill, Cursor = Cursors.Hand, FlatStyle = FlatStyle.Flat,
            BackColor = primary ? Amber : PanelColor, ForeColor = primary ? Dark : Color.White
        };
        b.FlatAppearance.BorderSize = 0;
        b.Click += (_, _) => Protect(run);
        return b;
    }
    private void Protect(Action run)
    {
        try { run(); }
        catch (Exception ex) { Stop(); MessageBox.Show(this, ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }

    internal MotionDialog()
    {
        SuspendLayout();
        Text = "Atlas Forge   /   Animation";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        ForeColor = Color.White;
        BackColor = Dark;
        StartPosition = FormStartPosition.CenterParent;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(920, 640);
        MinimumSize = new Size(790, 528);
        AllowDrop = true;
        var panel = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new(12), ColumnCount = 1, RowCount = 6 };
        panel.ColumnStyles.Add(new(SizeType.Percent, 100));
        foreach (int h in new[] { 48, 48, 0, 46, 98, 54 })
            panel.RowStyles.Add(h > 0 ? new(SizeType.Absolute, h) : new(SizeType.Percent, 100));
        Controls.Add(panel);

        var bar = LayoutRow(152, -100, 88, 98, 112);
        bar.Controls.Add(new Label { Text = "Animation", Dock = DockStyle.Fill, Font = new Font("Segoe UI", 16, FontStyle.Bold), ForeColor = Amber, TextAlign = ContentAlignment.MiddleLeft });
        bar.Controls.Add(info);
        bar.Controls.Add(ActionButton("Matte", () => { preview.Matte = (preview.Matte + 1) % 3; preview.Invalidate(); }));
        bar.Controls.Add(ActionButton("Moth", () => LoadSource(Packing.Samples("moth").Single(), 8, 1)));
        bar.Controls.Add(ActionButton("Open PNG", Open));
        panel.Controls.Add(bar, 0, 0);

        var setup = LayoutRow(76, 80, 52, 80, 42, 75, 120, -100);
        foreach (Control c in new Control[] { Caption("Columns"), Columns, Caption("Rows"), Rows, Caption("FPS"), Fps, Ping, count })
        {
            if (c is NumericUpDown) c.Margin = new Padding(3, 10, 8, 0);
            setup.Controls.Add(c);
        }
        panel.Controls.Add(setup, 0, 1);
        panel.Controls.Add(preview, 0, 2);
        var transport = LayoutRow(100, 88, 90, -100);
        Play = ActionButton("Play", Toggle, true);
        transport.Controls.Add(ActionButton("Previous", () => MoveTo(Step - 1)));
        transport.Controls.Add(Play);
        transport.Controls.Add(ActionButton("Next", () => MoveTo(Step + 1)));
        transport.Controls.Add(scrub);
        scrub.Scroll += (_, _) => MoveTo(scrub.Value);
        panel.Controls.Add(transport, 0, 3);
        panel.Controls.Add(frames, 0, 4);
        frames.Jump = MoveTo;
        var bottom = LayoutRow(-100, 110, 180);
        bottom.Controls.Add(note);
        ToClips = ActionButton("Edit clips…", () =>
        {
            Stop();
            using var desk = new ClipDesk();
            desk.EditSource(CaptureClip());
            desk.ShowDialog(this);
        });
        ToClips.ForeColor = ClipCanvas.Aqua;
        bottom.Controls.Add(ToClips);
        Export = ActionButton("Godot SpriteFrames", Save, true);
        bottom.Controls.Add(Export);
        panel.Controls.Add(bottom, 0, 5);
        foreach (var n in new[] { Columns, Rows }) n.ValueChanged += (_, _) => Rebuild();
        Fps.ValueChanged += (_, _) => Rebuild(false);
        Ping.CheckedChanged += (_, _) => Rebuild();
        timer.Tick += (_, _) =>
        {
            if (order.Length > 0) ShowFrame((int)((anchor + clock.ElapsedMilliseconds * (int)Fps.Value / 1000) % order.Length));
        };
        DragEnter += (_, e) => e.Effect = e.Data?.GetDataPresent(DataFormats.FileDrop) == true ? DragDropEffects.Copy : DragDropEffects.None;
        DragDrop += (_, e) => Protect(() =>
        {
            if (e.Data?.GetData(DataFormats.FileDrop) is string[] files && files.Length == 1) LoadFile(files[0]);
            else throw new InvalidDataException("Drop one PNG strip or grid.");
        });
        Deactivate += (_, _) => Stop();
        Rebuild();
        ResumeLayout(true);
    }

    private void Open()
    {
        using var dialog = new OpenFileDialog { Filter = "PNG strip or grid|*.png" };
        if (dialog.ShowDialog(this) == DialogResult.OK) LoadFile(dialog.FileName);
    }
    internal void LoadFile(string file)
    {
        var next = Packing.LoadPng(file);
        int large = Math.Max(next.W, next.H), small = Math.Min(next.W, next.H);
        if (large % small == 0 && large / small is >= 2 and <= Packing.Count)
            LoadSource(next, next.W / small, next.H / small);
        else LoadSource(next, (int)Columns.Value, (int)Rows.Value);
    }
    private void LoadSource(Sprite image, int columns, int rows)
    {
        Stop();
        source.Dispose();
        source = image;
        syncing = true;
        Columns.Value = columns;
        Rows.Value = rows;
        syncing = false;
        Rebuild();
    }
    private void Rebuild(bool reset = true)
    {
        if (syncing) return;
        int previous = Step;
        bool resume = timer.Enabled;
        Stop();
        try
        {
            grid = Motion.Grid(source.W, source.H, (int)Columns.Value, (int)Rows.Value);
            order = ReadClip().Cycle(grid.Frames.Count);
            var frame = grid.Frames[0];
            note.Text = "In Godot 4 set Sprite Frames to motion.tres on an AnimatedSprite2D. Use the default animation.";
            note.ForeColor = Color.LightGray;
            info.Text = $"{source.Name}.png   {source.W}×{source.H}   /   {frame.W}×{frame.H}";
        }
        catch (InvalidDataException ex)
        {
            grid = null;
            order = [];
            note.Text = ex.Message;
            note.ForeColor = Amber;
            info.Text = $"{source.Name}.png    {source.W} × {source.H}";
            count.Text = "—";
        }
        Play.Parent!.Enabled = Export.Enabled = ToClips.Enabled = grid != null;
        scrub.Maximum = Math.Max(0, order.Length - 1);
        foreach (var pane in new[] { preview, frames })
        {
            pane.Source = source; pane.Sheet = grid; pane.Order = order; pane.Position = 0;
            pane.Invalidate();
        }
        if (grid == null) return;
        ShowFrame(reset ? 0 : Math.Min(previous, order.Length - 1));
        if (resume) Toggle();
    }
    private void Toggle()
    {
        if (timer.Enabled) { Stop(); return; }
        if (grid == null) return;
        anchor = Step;
        Play.Text = "Pause";
        clock.Restart();
        timer.Start();
    }
    private void Stop()
    {
        clock.Stop();
        timer.Stop();
        Play.Text = "Play";
    }
    private void ShowFrame(int index)
    {
        if (grid == null) return;
        preview.Position = frames.Position = scrub.Value = index;
        count.Text = $"{index + 1:00} / {order.Length:00}      {order.Length / (double)Fps.Value:0.00} s";
        preview.Invalidate();
        frames.Invalidate();
    }
    internal void MoveTo(int index)
    {
        Stop();
        if (order.Length > 0) ShowFrame((index % order.Length + order.Length) % order.Length);
    }
    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape) { Close(); return true; }
        if (ActiveControl is not (NumericUpDown or TrackBar))
        {
            if (keyData == Keys.Left) { MoveTo(Step - 1); return true; }
            if (keyData == Keys.Right) { MoveTo(Step + 1); return true; }
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }
    private void Save()
    {
        if (grid == null) return;
        Stop();
        using var dialog = new SaveFileDialog { Filter = "Godot 4 assets|*.zip", FileName = "motion-godot.zip", DefaultExt = "zip", OverwritePrompt = false };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        SaveTo(dialog.FileName);
        note.Text = "Extract the ZIP as one folder in your Godot project. Assign motion.tres to AnimatedSprite2D.";
    }
    internal Selection CaptureClip()
    {
        if (grid == null) throw new InvalidDataException("Choose a valid grid.");
        var copy = new Sprite(source.Name, (Bitmap)source.Image.Clone());
        int count = grid.Frames.Count;
        var mode = Ping.Checked && count > 2 ? "pingpong" : "loop";
        var value = new Exchange.Cut("default", 1, count, (int)Fps.Value, mode, Enumerable.Repeat(1, count).ToArray());
        return new(copy, grid, [value], Index: Step);
    }
    internal void SaveTo(string path)
    {
        if (grid == null) throw new InvalidDataException("Choose a valid grid.");
        GodotArchive.Save(path, grid, source.Image, ReadClip());
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing) { timer.Dispose(); source.Dispose(); }
        base.Dispose(disposing);
    }
}
