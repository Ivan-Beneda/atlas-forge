using System.Diagnostics;
using System.Drawing.Drawing2D;
using static AtlasForge.ClipCanvas;
using AtlasForge.Exchange;

namespace AtlasForge;

// Native disabled button text uses a dark system color on some themes. Keep the
// contrast explicit against the editor rack without changing keyboard behavior.
internal sealed class ClipCommand : Button
{
    protected override void OnPaint(PaintEventArgs e)
    {
        if (Enabled) { base.OnPaint(e); return; }
        e.Graphics.Clear(Tile);
        TextRenderer.DrawText(e.Graphics, Text, Font, ClientRectangle, Color.FromArgb(146, 162, 181),
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
    }
}

internal sealed class ClipDesk : Form
{
    internal readonly ClipSession Edit = new();
    private readonly ClipCanvas preview, contact, strip, scrub;
    private readonly ListBox library = new()
    {
        DrawMode = DrawMode.OwnerDrawFixed, IntegralHeight = false, Dock = DockStyle.Fill,
        BorderStyle = BorderStyle.None, BackColor = Rack, ForeColor = Ink, ItemHeight = 46,
        Margin = new(0, 3, 0, 3)
    };
    private readonly TextBox name = new()
    {
        MaxLength = 24, BackColor = Night, ForeColor = Ink, Dock = DockStyle.Fill, BorderStyle = BorderStyle.FixedSingle
    };
    private readonly NumericUpDown columns = Number(128), rows = Number(128),
        first = Number(128), last = Number(128), fps = Number(30), hold = Number(16);
    private readonly Label size = Caption(right: true), source = Caption(), cell = Caption(), slate = Caption(),
        duration = Caption(right: true), tick = Caption(right: true), summary = Caption(), milliseconds = Caption(),
        total = Caption(right: true), note = Caption(), hint = Caption();
    private readonly Font mono = new("Consolas", 10f);
    private readonly Font bold = new("Consolas", 11f, FontStyle.Bold);
    private readonly Font small = new("Segoe UI", 9f);
    private readonly Font heading = new("Segoe UI", 9f, FontStyle.Bold);
    private readonly Font title = new("Segoe UI", 15f, FontStyle.Bold);
    private readonly Dictionary<string, Button> buttons = [];
    private readonly Dictionary<Control, (string Sk, string En)> translations = [];
    private readonly System.Windows.Forms.Timer pulse = new() { Interval = 16 };
    private readonly Stopwatch timer = new();
    private readonly Func<Selection?>? currentAtlas;
    private bool slovak, syncing;
    private int start;
    private string T(string sk, string en) => slovak ? sk : en;
    internal Button ButtonNamed(string id) => buttons[id];
    internal bool Playing => pulse.Enabled;

    private static NumericUpDown Number(int maximum) => new()
    {
        Minimum = 1, Maximum = maximum, Value = 1, Dock = DockStyle.Fill, BorderStyle = BorderStyle.FixedSingle,
        BackColor = Night, ForeColor = Ink, TextAlign = HorizontalAlignment.Center
    };

    private static Label Caption(bool right = false) => new()
    {
        UseMnemonic = false, AutoEllipsis = true, Dock = DockStyle.Fill, TextAlign =
            right ? ContentAlignment.MiddleRight : ContentAlignment.MiddleLeft, ForeColor = Pale,
        Margin = new(3, 0, 3, 0)
    };

    private Label Title(string sk, string en, Font? font = null)
    {
        var label = Caption();
        label.Font = font ?? heading;
        label.ForeColor = Ink;
        translations.Add(label, (sk, en));
        return label;
    }

    private Button Command(string id, string sk, string en, Action action, bool bright = false)
    {
        var button = new ClipCommand
        {
            Dock = DockStyle.Fill, Cursor = Cursors.Hand, FlatStyle = FlatStyle.Flat, UseMnemonic = false,
            BackColor = bright ? Aqua : Tile, ForeColor = bright ? Night : Ink,
            Font = bright ? heading : small, TextAlign = ContentAlignment.MiddleCenter,
            Margin = new(3), TabStop = true, Name = id
        };
        button.FlatAppearance.BorderSize = 0;
        translations.Add(button, (sk, en));
        buttons.Add(id, button);
        button.Click += (_, _) => Protect(action);
        return button;
    }

    private static TableLayoutPanel Stack(bool vertical, Color color, params int[] sizes)
    {
        var grid = new TableLayoutPanel
        {
            RowCount = vertical ? sizes.Length : 1, ColumnCount = vertical ? 1 : sizes.Length,
            Dock = DockStyle.Fill, BackColor = color, Margin = Padding.Empty, Padding = Padding.Empty
        };
        if (vertical) grid.ColumnStyles.Add(new(SizeType.Percent, 100));
        else grid.RowStyles.Add(new(SizeType.Percent, 100));
        foreach (int side in sizes)
        {
            var type = side > 0 ? SizeType.Absolute : SizeType.Percent;
            if (vertical) grid.RowStyles.Add(new(type, Math.Abs(side)));
            else grid.ColumnStyles.Add(new(type, Math.Abs(side)));
        }
        return grid;
    }

    private static TableLayoutPanel Row(Color color, params int[] sizes) => Stack(false, color, sizes);
    private static TableLayoutPanel Column(Color color, params int[] sizes) => Stack(true, color, sizes);
    private static TableLayoutPanel Pad(TableLayoutPanel panel, int x, int y = 0)
    {
        panel.Padding = new(x, y, x, y);
        return panel;
    }

    internal ClipDesk(bool sk = false, Func<Selection?>? atlas = null)
    {
        slovak = sk;
        currentAtlas = atlas;
        preview = new(Edit, Surface.Preview);
        contact = new(Edit, Surface.Contact);
        strip = new(Edit, Surface.Strip);
        scrub = new(Edit, Surface.Scrub);
        SuspendLayout();
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1170, 742);
        MinimumSize = new Size(924, 674);
        Font = new Font("Segoe UI", 10f);
        BackColor = Night;
        ForeColor = Ink;
        AllowDrop = true;
        KeyPreview = true;
        var body = Column(Night, 54, -1, 142, 52);
        Controls.Add(body);
        var bar = Pad(Row(Rack, -1, 76, 105, 118, 65, 65, 48, 40), 10, 7);
        bar.Controls.AddRange([
            Title("Atlas Forge   /   Klipy", "Atlas Forge   /   Clips", title),
            Command("demo", "Rivet", "Rivet", () => Change(() => Edit.Commit(Selection.Demo()))),
            Command("atlas", "Z atlasu", "From atlas", FromAtlas),
            Command("open", "Otvoriť súbory", "Open files", Open),
            Command("undo", "Späť", "Undo", () => Change(() => Edit.Back())),
            Command("redo", "Znova", "Redo", () => Change(() => Edit.Back(true))),
            Command("language", "EN", "SK", ToggleLanguage),
            Command("help", "?", "?", Help)
        ]);
        body.Controls.Add(bar);
        var station = Row(Line, 225, -1, 257);
        body.Controls.Add(station);
        var left = Pad(Column(Rack, 30, 30, -1, 29, 23, 35, 40, 27, 38, 38), 11, 6);
        station.Controls.Add(left);
        var leftTitle = Row(Rack, -1, 100);
        leftTitle.Controls.AddRange([Title("ZDROJ", "SOURCE"), size]);
        var names = Row(Rack, -1, -1, 65);
        names.Controls.AddRange([Title("Stĺpce", "Columns", small), Title("Riadky", "Rows", small)]);
        var split = Row(Rack, -1, -1, 65);
        split.Controls.AddRange([columns, rows, Command("slice", "Deliť", "Slice",
            () => Change(() => Edit.Slice((int)columns.Value, (int)rows.Value)))]);
        left.Controls.AddRange([leftTitle, source, contact, cell, names, split, hint, Title("NÁHĽAD", "PREVIEW"),
            Command("ghost", "Susedné polohy  ·  O", "Onion skin  ·  O", () =>
            {
                preview.Ghost = !preview.Ghost;
                Highlight("ghost", preview.Ghost);
                preview.Invalidate();
            }),
            Command("matte", "Zmeniť pozadie  ·  B", "Cycle backdrop  ·  B", () =>
            {
                preview.Matte = (preview.Matte + 1) % 3;
                preview.Invalidate();
            })
        ]);
        var center = Column(Night, 43, -1, 48);
        var top = Pad(Row(Night, -1, 82), 10);
        top.Controls.AddRange([slate, duration]);
        var controls = Pad(Row(Night, 39, 78, 39, -1, 98), 6, 4);
        controls.Controls.AddRange([
            Command("prev", "◀", "◀", () => Step(Edit.Current.Index - 1)),
            Command("play", "Prehrať", "Play", TogglePlay, true),
            Command("next", "▶", "▶", () => Step(Edit.Current.Index + 1)), scrub, tick
        ]);
        center.Controls.AddRange([top, preview, controls]);
        station.Controls.Add(center);

        var right = Pad(Column(Rack, 38, -1, 38, 34, 24, 35, 39), 11, 6);
        var libraryTitle = Row(Rack, -1, 54, 38);
        libraryTitle.Controls.AddRange([Title("KNIŽNICA KLIPOV", "CLIP LIBRARY"), total,
            Command("add", "+", "+", () =>
            {
                Change(Edit.Add);
                name.Focus();
                name.SelectAll();
            })]);
        var inspector = Row(Rack, -1, 86);
        inspector.Controls.AddRange([Title("VLASTNOSTI", "INSPECTOR"),
            Command("remove", "Vyradiť", "Remove", () => Change(Edit.Remove))]);
        var rename = Row(Rack, 57, -1);
        rename.Controls.AddRange([Title("Názov", "Name", small), name]);
        var labels = Row(Rack, -1, -1, -1);
        labels.Controls.AddRange([Title("Od", "In", small), Title("Do", "Out", small), Title("FPS", "FPS", small)]);
        var props = Row(Rack, -1, -1, -1);
        props.Controls.AddRange([first, last, fps]);
        var modes = Row(Rack, -1, -1, 97);
        modes.Controls.AddRange([
            Command("loop", "Slučka", "Loop", () => Mode("loop")),
            Command("once", "Raz", "Once", () => Mode("once")),
            Command("pingpong", "Tam a späť", "Ping-pong", () => Mode("pingpong"))
        ]);
        right.Controls.AddRange([libraryTitle, library, inspector, rename, labels, props, modes]);
        station.Controls.Add(right);

        var timeline = Pad(Column(Night, 40, -1), 9, 3);
        var line = Row(Night, 115, -1, 72, 82, 98);
        line.Controls.AddRange([Title("ČASOVÁ OS", "TIMELINE"), summary, Title("Trvanie", "Hold", small),
            hold, milliseconds]);
        timeline.Controls.AddRange([line, strip]);
        body.Controls.Add(timeline);
        var end = Pad(Row(Rack, -1, 146, 170), 10, 5);
        end.Controls.AddRange([note, Command("engines", "Unity 6  /  Godot 4", "Unity 6  /  Godot 4", Engines),
            Command("export", "Uložiť klipy  ·  ZIP", "Export clips  ·  ZIP", Save, true)]);
        body.Controls.Add(end);

        foreach (var label in new[] {size, source, cell, duration, tick, total, summary, milliseconds}) label.Font = mono;
        foreach (var item in new[] {first, last, fps, columns, rows, hold})
        {
            item.Font = mono;
            item.Enter += (_, _) => Stop();
        }
        note.Font = hint.Font = small;
        name.Font = mono;
        slate.Font = bold;
        slate.ForeColor = source.ForeColor = Aqua;
        hold.ForeColor = milliseconds.ForeColor = Amber;
        buttons["atlas"].Enabled = currentAtlas != null;
        library.DrawItem += DrawCut;
        library.SelectedIndexChanged += (_, _) =>
        {
            if (!syncing && library.SelectedIndex >= 0)
                Change(() => Edit.Activate(library.SelectedIndex));
        };
        name.Enter += (_, _) => Stop();
        name.Leave += (_, _) => Rename();
        name.KeyDown += (_, e) =>
        {
            if (e.KeyCode == Keys.Enter) { e.SuppressKeyPress = true; Rename(); library.Focus(); }
            if (e.KeyCode == Keys.Escape) { e.SuppressKeyPress = true; name.Text = Edit.Current.Clip.Name; }
        };
        first.ValueChanged += (_, _) => OnEdit(() => Edit.Range((int)first.Value, Edit.Current.Clip.Last));
        last.ValueChanged += (_, _) => OnEdit(() => Edit.Range(Edit.Current.Clip.First, (int)last.Value));
        fps.ValueChanged += (_, _) => OnEdit(() =>
        {
            var v = Edit.Current.Clip;
            Edit.Edit(v.WithRange(v.Name, v.First, v.Last, (int)fps.Value, v.Mode));
        });
        hold.ValueChanged += (_, _) => OnEdit(() =>
            Edit.Edit(Edit.Current.Clip.WithHold(Edit.Frame, (int)hold.Value)));
        contact.Pick = (n, shift) => Protect(() => Change(() => Edit.Pick(n, shift)));
        strip.Jump = Step;
        scrub.Jump = value =>
        {
            Stop();
            Edit.Seek(value);
            RefreshFrame();
        };
        pulse.Tick += (_, _) =>
        {
            int before = Edit.Tick;
            if (Edit.Seek(start + (long)(timer.Elapsed.TotalSeconds * Edit.Current.Clip.Fps))) Stop();
            if (before != Edit.Tick) RefreshFrame();
        };
        Deactivate += (_, _) => Stop();
        DragEnter += (_, e) => e.Effect = e.Data?.GetDataPresent(DataFormats.FileDrop) == true ?
            DragDropEffects.Copy : DragDropEffects.None;
        DragDrop += (_, e) =>
        {
            if (e.Data?.GetData(DataFormats.FileDrop) is string[] files) Protect(() => OpenFiles(files));
        };
        void FitWindow()
        {
            if (!IsHandleCreated || ClientSize.Height <= 0) return;
            bool compact = ClientSize.Height < LogicalToDeviceUnits(680);
            void HeightOf(TableLayoutPanel panel, int index, int height)
            {
                var value = LogicalToDeviceUnits(height);
                if (Math.Abs(panel.RowStyles[index].Height - value) > .5f) panel.RowStyles[index].Height = value;
            }
            HeightOf(body, 2, compact ? 117 : 142);
            HeightOf(body, 3, compact ? 46 : 52);
            HeightOf(left, 0, compact ? 24 : 30);
            HeightOf(left, 1, compact ? 24 : 30);
            HeightOf(left, 3, compact ? 23 : 29);
            HeightOf(left, 7, compact ? 21 : 27);
            HeightOf(left, 8, compact ? 34 : 38);
            HeightOf(left, 9, compact ? 34 : 38);
            library.ItemHeight = LogicalToDeviceUnits(compact ? 38 : 46);
            int visible = Math.Max(1, library.ClientSize.Height / library.ItemHeight);
            if (library.SelectedIndex >= library.TopIndex + visible)
                library.TopIndex = library.SelectedIndex - visible + 1;
        }
        Load += (_, _) => FitWindow();
        DpiChanged += (_, _) => FitWindow();
        Resize += (_, _) => FitWindow();
        Localize();
        ResumeLayout(true);
    }

    private void Highlight(string id, bool active)
    {
        buttons[id].BackColor = active ? Selected : Tile;
        buttons[id].ForeColor = active ? Aqua : Ink;
    }

    private void Localize()
    {
        Text = "Atlas Forge   /   " + T("Klipy", "Clips");
        foreach (var (node, pair) in translations) node.Text = T(pair.Sk, pair.En);
        library.AccessibleName = T("Knižnica", "Clips");
        preview.AccessibleName = T("Náhľad", "Preview");
        contact.AccessibleName = T("Zdroj", "Contact sheet");
        strip.AccessibleName = T("Časová os", "Timeline");
        scrub.AccessibleName = T("Pozícia prehrávania", "Playhead");
        name.AccessibleName = T("Názov", "Clip name");
        columns.AccessibleName = T("Stĺpce", "Columns");
        rows.AccessibleName = T("Riadky", "Rows");
        first.AccessibleName = T("Od", "First frame");
        last.AccessibleName = T("Do", "Last frame");
        fps.AccessibleName = "FPS";
        hold.AccessibleName = T("Počet taktov na snímku", "Ticks per frame");
        buttons["prev"].AccessibleName = T("Predchádzajúca snímka", "Previous frame");
        buttons["next"].AccessibleName = T("Nasledujúca snímka", "Next frame");
        buttons["add"].AccessibleName = T("Pridať klip", "Add clip");
        buttons["help"].AccessibleName = T("Pomoc", "Help");
        ShowStatus(T("Zmeny ostávajú v pamäti. Pred zatvorením ulož ZIP.",
            "Edits stay in memory. Export a ZIP before closing."));
        RenderDesk();
    }

    private void ToggleLanguage()
    {
        Stop();
        slovak = !slovak;
        Localize();
    }

    private void DrawCut(object? sender, DrawItemEventArgs e)
    {
        if (e.Index < 0 || e.Index >= Edit.Current.Cuts.Length) return;
        var cut = Edit.Current.Cuts[e.Index];
        var cell = Edit.Rect((cut.First + cut.Last) / 2);
        var g = e.Graphics;
        bool active = Edit.Current.Active == e.Index;
        using var paint = new SolidBrush(active ? Selected : Rack);
        g.FillRectangle(paint, e.Bounds);
        int pad = LogicalToDeviceUnits(6), height = e.Bounds.Height;
        if (active)
        {
            using var brush = new SolidBrush(Aqua);
            g.FillRectangle(brush, e.Bounds.X, e.Bounds.Top, LogicalToDeviceUnits(3), height);
        }
        var image = new Rectangle(e.Bounds.X + pad, e.Bounds.Y + pad, height - 2*pad, height - 2*pad);
        SpriteAt(g, Edit.Current.Source.Image, cell, Contain(cell.W, cell.H, image));
        var area = new Rectangle(e.Bounds.X + height, e.Bounds.Top + 1,
            Math.Max(1, e.Bounds.Width - height - LogicalToDeviceUnits(26)), height / 2);
        var flags = TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine |
            TextFormatFlags.NoPrefix;
        TextRenderer.DrawText(g, cut.Name, bold, area, active ? Aqua : Ink, flags);
        var label = $"{cut.First:00} – {cut.Last:00} · {cut.Fps} FPS";
        TextRenderer.DrawText(g, label, small, area with { Y = area.Y + height / 2 - 2 }, Pale, flags);
        var mode = cut.Mode == "loop" ? "↻" : cut.Mode == "once" ? "→" : "↔";
        var icon = new Rectangle(e.Bounds.Right - LogicalToDeviceUnits(26), e.Bounds.Y,
            LogicalToDeviceUnits(25), height);
        TextRenderer.DrawText(g, mode, Font, icon, active ? Aqua : Pale, flags | TextFormatFlags.HorizontalCenter);
        if (library.Focused && active) e.DrawFocusRectangle();
    }

    private void RenderDesk()
    {
        syncing = true;
        try
        {
            var state = Edit.Current;
            var clip = state.Clip;
            size.Text = $"{state.Sheet.W} × {state.Sheet.H}";
            source.Text = state.Source.Name + ".png";
            if (state.Grid() is { } grid)
            {
                columns.Value = grid.Columns;
                rows.Value = grid.Rows;
                hint.Text = T("Delením začneš nový klip z celej mriežky.", "Slice to start a new clip from the full grid.");
            }
            else
            {
                columns.Value = rows.Value = 1;
                hint.Text = T("Poradie výrezov podľa JSON.", "Frames follow the JSON order.");
            }
            buttons["undo"].Enabled = Edit.CanUndo;
            buttons["redo"].Enabled = Edit.CanRedo;
            buttons["add"].Enabled = state.Cuts.Length < ClipBook.Limit;
            buttons["remove"].Enabled = state.Cuts.Length > 1;
            total.Text = $"{state.Cuts.Length} / {ClipBook.Limit}";
            if (!library.Items.Cast<string>().SequenceEqual(state.Cuts.Select(v => v.Name)))
            {
                library.BeginUpdate();
                library.Items.Clear();
                foreach (var value in state.Cuts) library.Items.Add(value.Name);
                library.EndUpdate();
            }
            library.SelectedIndex = state.Active;
            library.Invalidate();
            name.Text = clip.Name;
            first.Maximum = last.Maximum = state.Sheet.Frames.Count;
            first.Value = clip.First;
            last.Value = clip.Last;
            fps.Value = clip.Fps;
            foreach (string id in new[] {"loop", "once", "pingpong"}) Highlight(id, id == clip.Mode);
            slate.Text = $"{clip.Name}   /   {clip.First:00} – {clip.Last:00}";
            duration.Text = $"{(double)Edit.Total / clip.Fps:F2} s";
            summary.Text = $"{Edit.Total}" + T(" taktov", " ticks") + $"   ·   {clip.Fps} FPS";
            RefreshFrame();
        }
        finally { syncing = false; }
    }

    private void RefreshFrame()
    {
        bool before = syncing;
        syncing = true;
        hold.Value = Edit.Hold;
        syncing = before;
        var cut = Edit.Current.Clip;
        cell.Text = Edit.Rect(Edit.Frame).Name + "   /   " + Edit.Current.Sheet.Frames.Count;
        tick.Text = $"{Edit.Tick + 1:00} / {Edit.Total:00}";
        milliseconds.Text = Math.Round(1000d * Edit.Hold / cut.Fps, MidpointRounding.AwayFromZero) + " ms";
        foreach (var surface in new[] {preview, contact, strip, scrub}) surface.Invalidate();
    }

    private void Change(Action work)
    {
        Stop();
        work();
        RenderDesk();
        ShowStatus(T("Ctrl + Z späť   ·   Ctrl + Y znova   ·   šípky po snímkach",
            "Ctrl + Z undo   ·   Ctrl + Y redo   ·   arrows step through frames"));
    }

    private void OnEdit(Action action)
    {
        if (!syncing) Protect(() => Change(action));
    }

    private void Rename()
    {
        if (syncing || name.Text == Edit.Current.Clip.Name) return;
        var v = Edit.Current.Clip;
        OnEdit(() => Edit.Edit(v.WithRange(name.Text.Trim(), v.First, v.Last, v.Fps, v.Mode)));
    }

    private void Mode(string value)
    {
        var v = Edit.Current.Clip;
        Change(() => Edit.Edit(v.WithRange(v.Name, v.First, v.Last, v.Fps, value), Edit.Frame - v.First));
    }

    internal void Step(int index)
    {
        Stop();
        Edit.Jump(index);
        RefreshFrame();
    }

    private void TogglePlay()
    {
        if (pulse.Enabled) { Stop(); return; }
        if (Edit.Current.Clip.Mode == "once" && Edit.Tick == Edit.Total - 1) Step(0);
        start = Edit.Tick;
        buttons["play"].Text = T("Pauza", "Pause");
        buttons["play"].BackColor = Amber;
        timer.Restart();
        pulse.Start();
    }

    private void Stop()
    {
        if (!pulse.Enabled) return;
        pulse.Stop();
        timer.Stop();
        buttons["play"].Text = T("Prehrať", "Play");
        buttons["play"].BackColor = Aqua;
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (name.Focused || new[] {columns, rows, first, last, fps, hold}.Any(input => input.ContainsFocus))
            return base.ProcessCmdKey(ref msg, keyData);
        switch (keyData)
        {
            case Keys.Control | Keys.Z: buttons["undo"].PerformClick(); return true;
            case Keys.Control | Keys.Y: buttons["redo"].PerformClick(); return true;
            case Keys.Home: Step(0); return true;
            case Keys.End: Step(Edit.Beats.Length - 1); return true;
            case Keys.Left: Step(Edit.Current.Index - 1); return true;
            case Keys.Right: Step(Edit.Current.Index + 1); return true;
            case Keys.Space when ActiveControl is not Button: TogglePlay(); return true;
            case Keys.O: buttons["ghost"].PerformClick(); return true;
            case Keys.B: buttons["matte"].PerformClick(); return true;
            case Keys.F1: Help(); return true;
            default: return base.ProcessCmdKey(ref msg, keyData);
        }
    }

    private void FromAtlas()
    {
        var value = currentAtlas?.Invoke() ?? throw new InvalidDataException("atlas");
        Change(() => Edit.Commit(value));
    }

    private void Open()
    {
        Stop();
        using var picker = new OpenFileDialog
        {
            Title = T("Vyber PNG alebo súbory jedného atlasu", "Select a PNG or files from one atlas"),
            Filter = "Atlas Forge|*.png;*.json;motion.tres", Multiselect = true
        };
        if (picker.ShowDialog(this) == DialogResult.OK) OpenFiles(picker.FileNames);
    }

    internal void EditSource(Selection value) => Change(() => Edit.Commit(value));
    internal void OpenFiles(string[] paths) => EditSource(Selection.Read(paths));

    private void Save()
    {
        Stop();
        using var dialog = new SaveFileDialog
        {
            Title = T("Uložiť nový ZIP", "Save a new ZIP"),
            Filter = "Godot 4 + Unity 6|*.zip", FileName = "atlas-clips.zip", DefaultExt = "zip",
            AddExtension = true, OverwritePrompt = false
        };
        if (dialog.ShowDialog(this) != DialogResult.OK) return;
        if (File.Exists(dialog.FileName)) throw new InvalidDataException("exists");
        Edit.Current.Save(dialog.FileName);
        ShowStatus(T("Uložené. ZIP obsahuje atlas a animácie pre Godot a Unity.",
            "Saved. The ZIP contains the atlas and timed clips for Godot and Unity."));
    }

    private void ShowStatus(string value, bool warning = false)
    {
        note.Text = value;
        note.ForeColor = warning ? Amber : Pale;
        note.AccessibleName = value;
    }

    private void Protect(Action work)
    {
        try { work(); }
        catch (Exception issue)
        {
            Stop();
            RenderDesk();
            ShowStatus(issue.Message switch
            {
                "clipname" => T("Použi 1 až 24 znakov a–z, 0–9, _ alebo -. Začni písmenom.",
                    "Use 1 to 24 characters from a–z, 0–9, _ or -. Begin with a letter."),
                "duplicate" => T("Takýto klip už existuje.", "That clip name is already in use."),
                "range" => T("Skontroluj začiatok a koniec klipu.", "Check first and last frame."),
                "turn" => T("Vyber aspoň tri snímky na pohyb tam a späť.", "Ping-pong needs at least three frames."),
                "files" => T("Vyber PNG alebo PNG s JSON a prípadne motion.tres.",
                    "Choose a PNG, or PNG with JSON and optionally motion.tres."),
                "pick" => T("So Shiftom rozšíriš rozsah na vybranú snímku.", "Shift + click to extend the range."),
                "motion" => T("Použi pôvodný motion.tres z toho istého ZIP.", "Choose the original motion.tres from this ZIP."),
                "atlas" => T("V hlavnom okne otvor atlas.", "Open an atlas in the main window."),
                "exists" => T("Taký ZIP už existuje. Použi nový názov.", "That ZIP exists. Choose a new name."),
                "Choose 2 to 128 cells." => T("Vyber 2 až 128 políčok.", "Choose 2 to 128 cells."),
                "Columns and rows must divide the image width and height evenly." =>
                    T("Mriežka musí deliť šírku a výšku obrázka bez zvyšku.", "The grid must divide the PNG evenly."),
                _ => T("Operácia zlyhala. Skontroluj súbory a rozmery atlasu.",
                    "Operation failed. Check the files and atlas dimensions.")
            }, true);
        }
    }

    private void Help()
    {
        Stop();
        MessageBox.Show(this, T(
            "Vyber PNG alebo spolu PNG a JSON. Z rozbaleného ZIP vyber aj pôvodný motion.tres.\n\n" +
            "Delenie vytvorí nový klip z celej mriežky. Klikni na políčko. So Shiftom upravíš rozsah. Trvanie 2 pri 10 FPS znamená 200 ms. Zmeny sa uchovajú iba do zatvorenia okna.\n\n" +
            "Šípky po snímkach, Home a End na kraje, O na susedné polohy, B na pozadie. Ctrl + Z späť a Ctrl + Y znova.",
            "Select a PNG alone or with JSON. To reopen an expanded ZIP, include the original motion.tres.\n\n" +
            "Slice starts a new clip on the entire grid. Pick a source cell. Shift + click adjusts the range. Hold 2 at 10 FPS gives 200 ms. Changes remain in memory until you close this window.\n\n" +
            "Arrow keys step through frames. Home and End reach the boundaries. O toggles onion skin, B changes backdrop. Ctrl + Z undoes, Ctrl + Y redoes."),
            Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private void Engines()
    {
        Stop();
        MessageBox.Show(this, T(
            "Godot 4\nRozbaľ celý ZIP do nového priečinka projektu. Priraď motion.tres k vlastnosti Sprite Frames uzla AnimatedSprite2D.\n\n" +
            "Unity 6\nRozbaľ ZIP mimo projektu. V projekte s 2D Sprite skontroluj a vlož súbor Unity/Editor/AtlasForgeClips.cs z balíka programu do Assets/Editor. Otvor Tools → Atlas Forge → Import clips a vyber atlas.json. Nový Clips.controller priraď k Animatoru pri SpriteRenderer.",
            "Godot 4\nExpand the ZIP into a fresh project folder. Assign motion.tres to Sprite Frames on AnimatedSprite2D.\n\n" +
            "Unity 6\nExpand the ZIP outside the project. With 2D Sprite installed, review and place the release's Unity/Editor/AtlasForgeClips.cs into Assets/Editor. Use Tools → Atlas Forge → Import clips and select atlas.json. Attach Clips.controller to an Animator beside the SpriteRenderer."),
            Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            pulse.Dispose();
            Edit.Dispose();
            mono.Dispose();
            bold.Dispose();
            small.Dispose();
            heading.Dispose();
            title.Dispose();
        }
        base.Dispose(disposing);
    }
}
