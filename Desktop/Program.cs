using System.ComponentModel;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Text.Json;

namespace AtlasForge;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if (args.Length != 0)
        {
            try
            {
                if (args is ["--verify", var output]) Verify.Run(output);
                else if (args is ["--clips-demo", var clipsZip]) Selection.ExportDemo(clipsZip);
                else if (args is ["--reopen-clips", var atlasPng, var atlasJson, var resource, var copy])
                {
                    var value = Selection.Read([atlasPng, atlasJson, resource]);
                    using (value.Source) value.Save(copy);
                }
                else if (args is ["--clips"] or ["--clips-sk"]) Application.Run(new ClipDesk(args[0] == "--clips-sk"));
                else if (args.Length >= 6 && args[0] == "--clips") Selection.Export(args);
                else if (args is ["--animation", var file, var columns, var rows, var fps, var mode, var destinationZip])
                    Motion.ConvertStrip(file, columns, rows, fps, mode, destinationZip);
                else if (args is ["--godot", var json, var png, var target])
                    GodotArchive.ConvertPair(json, png, target);
                else if (args is ["--sample", var destination])
                {
                    List<Sprite> items = Packing.Samples();
                    try { Export(items, destination); }
                    finally { items.ForEach(s => s.Dispose()); }
                }
                else if (args.Length >= 3 && args[0] == "--pack")
                {
                    List<Sprite> items = [];
                    try { Load(items, args[2..]); Export(items, args[1]); }
                    finally { items.ForEach(s => s.Dispose()); }
                }
                else return 2;
                return 0;
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e);
                return 1;
            }
        }
        Application.Run(new Editor());
        return 0;
    }

    private static void Export(List<Sprite> items, string directory)
    {
        var layout = Packing.Pack(items, 1, false, true);
        using var bitmap = Packing.Paint(items, layout);
        WritePair(directory, layout, bitmap);
    }

    internal static void WritePair(string directory, Sheet sheet, Bitmap bitmap)
    {
        Directory.CreateDirectory(directory);
        string png = Path.Combine(directory, "atlas.png");
        string metadata = Path.Combine(directory, "atlas.json");
        if (File.Exists(png) || File.Exists(metadata))
            throw new IOException("Choose a folder without an existing atlas.png or atlas.json.");
        using var pixels = new FileStream(png, FileMode.CreateNew);
        using var placements = new FileStream(metadata, FileMode.CreateNew);
        bitmap.Save(pixels, ImageFormat.Png);
        JsonSerializer.Serialize(placements, sheet, Packing.Json);
    }

    internal static void Load(List<Sprite> list, string[] paths)
    {
        Packing.Require(paths.Length + list.Count <= Packing.Count, "Use up to 128 sprites.");
        foreach (var f in paths)
        {
            list.Add(Packing.LoadPng(f));
            Packing.Validate(list.Select(s => (s.Name, s.W, s.H)));
        }
    }
}

internal sealed class AtlasView : Control
{
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Bitmap? Image { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal Sheet? LayoutData { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal string? Selected { get; set; }
    [DesignerSerializationVisibility(DesignerSerializationVisibility.Hidden)]
    internal bool BoundsShown { get; set; } = true;
    internal Action<string>? Picked;
    private Rectangle target;

    internal AtlasView()
    {
        DoubleBuffered = true;
        ResizeRedraw = true;
        Cursor = Cursors.Cross;
        AccessibleName = "Atlas preview";
        Dock = DockStyle.Fill;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.Clear(Color.FromArgb(43, 46, 59));
        using var grid = new SolidBrush(Color.FromArgb(50, 54, 68));
        for (int y = 0; y < Height; y += 14)
            for (int x = y % 28 == 0 ? 0 : 14; x < Width; x += 28)
                g.FillRectangle(grid, x, y, 14, 14);
        if (Image == null || LayoutData == null) return;
        float scale = Math.Max(.001f, Math.Min((Width - 36f) / Image.Width, (Height - 36f) / Image.Height));
        int w = Math.Max(1, (int)(Image.Width * scale)), h = Math.Max(1, (int)(Image.Height * scale));
        target = new((Width - w) / 2, (Height - h) / 2, w, h);
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        g.DrawImage(Image, target, 0, 0, Image.Width, Image.Height, GraphicsUnit.Pixel);
        using var selected = new Pen(Editor.Lime, 2);
        using var normal = new Pen(Color.FromArgb(74, 199, 212, 247));
        g.DrawRectangle(normal, target);
        foreach (var f in LayoutData.Frames)
        {
            if (!BoundsShown && f.Name != Selected) continue;
            float sx = (float)w / Image.Width, sy = (float)h / Image.Height;
            g.DrawRectangle(f.Name == Selected ? selected : normal,
                target.Left + f.X * sx, target.Top + f.Y * sy, f.W * sx, f.H * sy);
        }
    }

    protected override void OnMouseClick(MouseEventArgs e)
    {
        base.OnMouseClick(e);
        if (LayoutData == null || !target.Contains(e.Location)) return;
        int x = (e.X - target.X) * LayoutData.W / target.Width;
        int y = (e.Y - target.Y) * LayoutData.H / target.Height;
        var hit = LayoutData.Frames.FirstOrDefault(f => x >= f.X && x < f.X + f.W && y >= f.Y && y < f.Y + f.H);
        if (hit != null) Picked?.Invoke(hit.Name);
    }
}

internal sealed class Editor : Form
{
    internal static readonly Color Lime = Color.FromArgb(210, 246, 109);
    private static readonly Color Bg = Color.FromArgb(28, 30, 37);
    private static readonly Color Dark = Color.FromArgb(39, 43, 54);
    private readonly ListBox names = new() { Dock = DockStyle.Fill, IntegralHeight = false, BorderStyle = BorderStyle.None, BackColor = Dark, ForeColor = Color.White, DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 32 };
    private readonly NumericUpDown gap = new() { Minimum = 0, Maximum = 8, Value = 1, Width = 56, BackColor = Dark, ForeColor = Color.White };
    private readonly CheckBox power = new() { Text = "Power of two", Checked = true, AutoSize = true };
    private readonly CheckBox bleed = new() { Text = "Extrude edges", AutoSize = true };
    private readonly CheckBox bounds = new() { Text = "Guides", Checked = true, AutoSize = true };
    private readonly Label info = new() { AutoSize = true, ForeColor = Lime, Padding = new(0, 7, 0, 0) };
    private readonly Label file = new() { AutoSize = false, Dock = DockStyle.Fill, AutoEllipsis = true, ForeColor = Color.LightGray, TextAlign = ContentAlignment.MiddleLeft };
    private readonly AtlasView view = new();
    private readonly Button engineExport;
    internal readonly TextBox FindSprite = new()
    {
        PlaceholderText = "Find a sprite", AccessibleName = "Find a sprite", MaxLength = 96,
        BackColor = Bg, ForeColor = Color.White, BorderStyle = BorderStyle.FixedSingle, Dock = DockStyle.Fill
    };
    private List<Sprite> items = [];
    private bool syncing, lastPower = true;
    private Sprite? Current => names.SelectedItem as Sprite;
    internal Editor()
    {
        SuspendLayout();
        Text = "Atlas Forge   /   Sprite tools";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96f, 96f);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1000, 608);
        MinimumSize = new Size(846, 440);
        Font = new Font("Segoe UI", 10);
        BackColor = Bg;
        ForeColor = Color.White;
        AllowDrop = true;
        var root = new TableLayoutPanel { Dock = DockStyle.Fill, Padding = new(12), ColumnCount = 2, RowCount = 4 };
        root.ColumnStyles.Add(new(SizeType.Absolute, 210));
        root.ColumnStyles.Add(new(SizeType.Percent, 100));
        root.RowStyles.Add(new(SizeType.Absolute, 62));
        root.RowStyles.Add(new(SizeType.Percent, 100));
        root.RowStyles.Add(new(SizeType.Absolute, 52));
        root.RowStyles.Add(new(SizeType.Absolute, 42));
        Controls.Add(root);
        var title = new Label { Text = "Atlas Forge", Font = new Font("Segoe UI", 17, FontStyle.Bold), ForeColor = Lime, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft };
        root.Controls.Add(title, 0, 0);
        var tools = Row();
        root.Controls.Add(tools, 1, 0);
        engineExport = Btn("Godot ZIP", ExportGodot);
        engineExport.AccessibleDescription = "Save PNG, metadata and a Godot 4 AtlasTexture for each frame.";
        tools.Controls.AddRange([
            Btn("Samples", () => LoadNew(Packing.Samples())),
            Btn("Clear", () => LoadNew([])),
            Btn("+ PNG", PickFiles), Btn("Open atlas", OpenSheet), engineExport, Btn("Save pair", Save, true),
            Btn("Clips…", OpenClips)
        ]);
        foreach (Control tool in tools.Controls) tool.Margin = new Padding(2, 3, 2, 3);
        tools.Controls[6].ForeColor = ClipCanvas.Aqua;
        tools.Controls[6].AccessibleDescription = "Time multiple clips for Godot and Unity.";
        names.DrawItem += DrawItem;
        names.SelectedIndexChanged += (_, _) => Selection();
        view.Picked = name =>
        {
            var target = items.Find(i => i.Name == name);
            if (target != null && !names.Items.Contains(target)) FindSprite.Clear();
            names.SelectedItem = target;
        };
        var sources = new TableLayoutPanel { Dock = DockStyle.Fill, Margin = Padding.Empty,
            RowCount = 2, ColumnCount = 1 };
        sources.ColumnStyles.Add(new(SizeType.Percent, 100));
        sources.RowStyles.Add(new(SizeType.Absolute, 33));
        sources.RowStyles.Add(new(SizeType.Percent, 100));
        FindSprite.TextChanged += (_, _) => Filter(Current?.Name);
        FindSprite.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Escape) { e.SuppressKeyPress = true; FindSprite.Clear(); }
            if (e.KeyCode == Keys.Enter && names.Items.Count > 0) { e.SuppressKeyPress = true; names.Focus(); }
        };
        var searchBox = new TableLayoutPanel { Dock = DockStyle.Fill, Margin = Padding.Empty,
            RowCount = 1, ColumnCount = 2 };
        searchBox.ColumnStyles.Add(new(SizeType.Absolute, 48));
        searchBox.ColumnStyles.Add(new(SizeType.Percent, 100));
        searchBox.RowStyles.Add(new(SizeType.Percent, 100));
        searchBox.Controls.AddRange([new Label { Text = "Find", TextAlign = ContentAlignment.MiddleLeft,
            Dock = DockStyle.Fill, ForeColor = Color.Silver }, FindSprite]);
        sources.Controls.AddRange([searchBox, names]);
        root.Controls.Add(sources, 0, 1);
        root.Controls.Add(view, 1, 1);
        var edit = Row(); root.Controls.Add(edit, 0, 2);
        edit.Controls.AddRange([Btn("Save PNG", One), Btn("Remove", Remove)]);
        var opts = Row(); root.Controls.Add(opts, 1, 2);
        opts.Controls.AddRange([new Label { Text = "Padding", AutoSize = true, Margin = new(3, 10, 4, 2) }, gap, power, bleed, bounds]);
        foreach (Control c in opts.Controls.Cast<Control>().Skip(1)) c.Margin = new Padding(3, 9, 3, 0);
        var animate = Btn("Animation…", () => { using var studio = new MotionDialog(); studio.ShowDialog(this); });
        animate.AccessibleDescription = "Slice a strip or regular grid for AnimatedSprite2D in Godot 4.";
        animate.ForeColor = MotionDialog.Amber;
        opts.Controls.Add(animate);
        root.Controls.Add(info, 0, 3);
        root.Controls.Add(file, 1, 3);
        gap.ValueChanged += (_, _) => Settings();
        bleed.CheckedChanged += (_, _) => Settings();
        power.CheckedChanged += (_, _) => Settings();
        bounds.CheckedChanged += (_, _) => { view.BoundsShown = bounds.Checked; view.Invalidate(); };
        DragEnter += (_, e) => e.Effect = e.Data?.GetDataPresent(DataFormats.FileDrop) == true ? DragDropEffects.Copy : DragDropEffects.None;
        DragDrop += (_, e) => Safe(() => { if (e.Data?.GetData(DataFormats.FileDrop) is string[] f) Append(f); });
        LoadNew(Packing.Samples());
        ResumeLayout(true);
        Load += (_, _) => names.ItemHeight = LogicalToDeviceUnits(32);
        DpiChanged += (_, _) => names.ItemHeight = LogicalToDeviceUnits(32);
    }

    private static FlowLayoutPanel Row() => new() { Dock = DockStyle.Fill, WrapContents = false, Margin = new(0), Padding = new(0, 3, 0, 0) };

    private Button Btn(string title, Action run, bool primary = false)
    {
        var b = new Button
        {
            Text = title, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Cursor = Cursors.Hand,
            FlatStyle = FlatStyle.Flat, BackColor = primary ? Lime : Dark, ForeColor = primary ? Bg : Color.White,
            Padding = new Padding(7, 4, 7, 4)
        };
        b.FlatAppearance.BorderSize = 0;
        b.Click += (_, _) => Safe(run);
        return b;
    }

    private void Safe(Action work)
    {
        try { work(); }
        catch (Exception e) { MessageBox.Show(this, e.Message, "Atlas Forge", MessageBoxButtons.OK, MessageBoxIcon.Warning); }
    }

    private void DrawItem(object? sender, DrawItemEventArgs e)
    {
        if (e.Index < 0 || e.Index >= names.Items.Count || names.Items[e.Index] is not Sprite s) return;
        bool active = (e.State & DrawItemState.Selected) != 0;
        var g = e.Graphics;
        using var brush = new SolidBrush(active ? Color.FromArgb(62, 72, 53) : Dark);
        g.FillRectangle(brush, e.Bounds);
        int margin = LogicalToDeviceUnits(4);
        int size = e.Bounds.Height - margin * 2;
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        float k = (float)size / Math.Max(s.W, s.H);
        g.DrawImage(s.Image, margin, e.Bounds.Y + margin, Math.Max(1, s.W * k), Math.Max(1, s.H * k));
        var rect = new Rectangle(size + margin * 4, e.Bounds.Y, e.Bounds.Width - size - margin * 4, e.Bounds.Height);
        TextRenderer.DrawText(g, s.Name, Font, rect, active ? Lime : Color.White, TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix);
    }

    private void Filter(string? selected)
    {
        string query = FindSprite.Text.Trim();
        var matches = items.Where(s => System.Globalization.CultureInfo.InvariantCulture.CompareInfo
            .IndexOf(s.Name, query, System.Globalization.CompareOptions.IgnoreCase |
                System.Globalization.CompareOptions.IgnoreNonSpace) >= 0).ToArray();
        names.BeginUpdate();
        names.Items.Clear();
        names.Items.AddRange(matches);
        if (matches.Length > 0) names.SelectedIndex = Math.Max(0, Array.FindIndex(matches, s => s.Name == selected));
        names.EndUpdate();
        Selection();
    }

    private void OpenClips()
    {
        using var desk = new ClipDesk(atlas: CaptureAtlas);
        desk.ShowDialog(this);
    }

    internal Selection? CaptureAtlas()
    {
        if (view.Image == null || view.LayoutData == null) return null;
        return AtlasForge.Selection.Whole(new Sprite("atlas", (Bitmap)view.Image.Clone()), view.LayoutData);
    }

    private void Selection()
    {
        view.Selected = Current?.Name;
        var f = view.LayoutData?.Frames.Find(s => s.Name == view.Selected);
        file.Text = f == null ? "Drop PNG files here or load the sample set." : $"{f.Name}      {f.W} × {f.H} px      @ {f.X}, {f.Y}";
        view.Invalidate();
    }

    private void Settings()
    {
        if (syncing) return;
        Safe(() =>
        {
            try { Set(items); }
            catch
            {
                if (view.LayoutData is Sheet previous) Setup(previous, lastPower);
                throw;
            }
        });
    }

    private void Setup(Sheet s, bool pot)
    {
        syncing = true;
        gap.Value = s.Gap;
        power.Checked = pot;
        bleed.Checked = s.Extrude;
        syncing = false;
    }

    private void Set(List<Sprite> next, Sheet? exact = null)
    {
        var layout = exact ?? (next.Count == 0 ? null : Packing.Pack(next, (int)gap.Value, bleed.Checked, power.Checked));
        var image = layout == null ? null : Packing.Paint(next, layout);
        var old = items;
        string? selected = Current?.Name;
        if (exact != null) Setup(exact, (exact.W & (exact.W - 1)) == 0 && (exact.H & (exact.H - 1)) == 0);
        lastPower = power.Checked;
        bleed.Enabled = gap.Value > 0;
        items = next;
        view.Image?.Dispose();
        view.Image = image;
        view.LayoutData = layout;
        engineExport.Enabled = layout != null;
        FindSprite.Clear();
        FindSprite.Enabled = items.Count > 0;
        Filter(selected);
        foreach (var s in old) if (!items.Contains(s)) s.Dispose();
        info.Text = layout == null ? "No sprites" : $"{next.Count}  /  {layout.W} × {layout.H} px";
        Selection();
    }

    private void LoadNew(List<Sprite> next, Sheet? exact = null)
    {
        try { Set(next, exact); }
        catch { foreach (var s in next) if (!items.Contains(s)) s.Dispose(); throw; }
    }

    private void Append(string[] paths)
    {
        List<Sprite> next = [.. items];
        try { Program.Load(next, paths); }
        catch { foreach (var s in next.Skip(items.Count)) s.Dispose(); throw; }
        LoadNew(next);
        names.SelectedIndex = items.Count - 1;
    }

    private void PickFiles()
    {
        using var dialog = new OpenFileDialog { Filter = "PNG images|*.png", Multiselect = true };
        if (dialog.ShowDialog(this) == DialogResult.OK) Append(dialog.FileNames);
    }

    private void OpenSheet()
    {
        using var dlg = new OpenFileDialog { Filter = "Atlas Forge metadata|*.json", Title = "Choose atlas JSON" };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        using var img = new OpenFileDialog { Filter = "Atlas image|*.png", Title = "Choose matching PNG", InitialDirectory = Path.GetDirectoryName(dlg.FileName) };
        if (img.ShowDialog(this) != DialogResult.OK) return;
        var data = Packing.Extract(img.FileName, dlg.FileName);
        LoadNew(data.Sprites, data.Layout);
    }

    private void Remove()
    {
        if (Current != null) LoadNew(items.Where(s => s != Current).ToList());
    }

    private void One()
    {
        if (Current is not Sprite sprite) return;
        using var dlg = new SaveFileDialog { Filter = "PNG|*.png", FileName = "sprite.png", OverwritePrompt = true };
        if (dlg.ShowDialog(this) == DialogResult.OK) sprite.Image.Save(dlg.FileName, ImageFormat.Png);
    }

    private void ExportGodot()
    {
        if (view.Image == null || view.LayoutData == null) return;
        using var dialog = new SaveFileDialog
        {
            Title = "Export Godot 4 textures to a new ZIP",
            Filter = "Godot 4 assets|*.zip", FileName = "atlas-godot.zip", DefaultExt = "zip",
            AddExtension = true, OverwritePrompt = false
        };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        if (File.Exists(dialog.FileName))
            throw new IOException("That ZIP already exists. Choose a new name to keep both versions.");
        GodotArchive.Save(dialog.FileName, view.LayoutData, view.Image);
        file.Text = $"Saved {items.Count} textures. Extract the ZIP into a new folder in your Godot project.";
    }

    private void Save()
    {
        if (view.Image == null || view.LayoutData == null) return;
        using var dialog = new FolderBrowserDialog { Description = "Save atlas.png and atlas.json in a new or empty folder" };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        Program.WritePair(dialog.SelectedPath, view.LayoutData, view.Image);
        file.Text = "Saved atlas.png and atlas.json";
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            view.Image?.Dispose();
            items.ForEach(i => i.Dispose());
        }
        base.Dispose(disposing);
    }
}
