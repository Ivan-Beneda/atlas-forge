using System.Globalization;
using AtlasForge.Exchange;

namespace AtlasForge;

// A session owns its sources. History entries share immutable cuts and bitmaps.
// Cap the history by both command count and distinct source image count.
internal sealed record Selection(Sprite Source, Sheet Sheet, Cut[] Cuts, int Active = 0, int Index = 0)
{
    internal Cut Clip => Cuts[Active];

    internal static Selection Demo()
    {
        var source = Packing.Samples("keeper").Single();
        return new(source, Motion.Grid(source.W, source.H, 6, 4), ClipBook.Demo(), 2, 3);
    }

    private static Sheet Guess(int w, int h)
    {
        if (w > h && w % h == 0 && w / h <= 128) return Motion.Grid(w, h, w / h, 1);
        if (h > w && h % w == 0 && h / w <= 128) return Motion.Grid(w, h, 1, h / w);
        return new(Packing.Format, w, h, 0, false, [new Frame("frame-001", 0, 0, w, h)]);
    }

    internal static Selection Whole(Sprite source, Sheet sheet) =>
        new(source, sheet, [ClipBook.Fresh([], 1, sheet.Frames.Count)]);

    internal static Selection Read(string[] paths)
    {
        string? Find(string extension) => paths.FirstOrDefault(path =>
            string.Equals(Path.GetExtension(path), extension, StringComparison.OrdinalIgnoreCase));
        string? png = Find(".png"), json = Find(".json"), motion = Find(".tres");
        if (png == null || motion != null && (json == null ||
            !string.Equals(Path.GetFileName(motion), "motion.tres", StringComparison.OrdinalIgnoreCase)) ||
            paths.Length != 1 + (json == null ? 0 : 1) + (motion == null ? 0 : 1))
            throw new InvalidDataException("files");
        var source = Packing.LoadPng(png);
        try
        {
            var sheet = json == null ? Guess(source.W, source.H) : Packing.ReadLayout(json);
            Packing.ValidateSheet(sheet, source.Image);
            if (motion == null) return Whole(source, sheet);
            var cuts = ClipBook.Parse(sheet.Frames.Select(f => f.Name).ToArray(),
                ClipBook.ReadText(motion, ClipBook.MaxText));
            return new(source, sheet, cuts);
        }
        catch { source.Dispose(); throw; }
    }

    internal (int Columns, int Rows)? Grid()
    {
        var first = Sheet.Frames[0];
        int columns = Sheet.W / first.W, rows = Sheet.H / first.H;
        if (Sheet.W % first.W != 0 || Sheet.H % first.H != 0 || columns * rows != Sheet.Frames.Count) return null;
        for (int i = 0; i < Sheet.Frames.Count; i++)
        {
            var f = Sheet.Frames[i];
            if (f.W != first.W || f.H != first.H || f.X != i % columns * first.W ||
                f.Y != i / columns * first.H) return null;
        }
        return (columns, rows);
    }

    internal void Save(string path) => GodotArchive.Save(path, Sheet, Source.Image, library: Cuts);

    // Non-interactive export uses regular CLI arguments. The ZIP contains only
    // standard Atlas Forge PNG/JSON and native Godot resources.
    internal static void ExportDemo(string path)
    {
        var demo = Demo();
        using (demo.Source) demo.Save(path);
    }

    internal static void Export(string[] args)
    {
        static int ReadNumber(string value) => int.Parse(value, NumberStyles.None, CultureInfo.InvariantCulture);
        static Cut Parse(string arg)
        {
            var parts = arg.Split(':');
            Packing.Require(parts.Length is 5 or 6, "Use name:first:last:fps:mode[:holds].");
            int first = ReadNumber(parts[1]), last = ReadNumber(parts[2]);
            ClipBook.Require(first >= 1 && last >= first && last <= 128, "range");
            int[] holds = parts.Length == 5 ? Enumerable.Repeat(1, last - first + 1).ToArray() :
                parts[5].Split(',').Select(ReadNumber).ToArray();
            return new(parts[0], first, last, ReadNumber(parts[3]), parts[4], holds);
        }
        using var source = Packing.LoadPng(args[1]);
        var sheet = Motion.Grid(source.W, source.H, ReadNumber(args[2]), ReadNumber(args[3]));
        var cuts = args[5..].Select(Parse).ToArray();
        ClipBook.Validate(sheet.Frames.Count, cuts);
        new Selection(source, sheet, cuts).Save(args[4]);
    }
}

internal sealed class ClipSession : IDisposable
{
    private readonly List<Selection> undo = [], redo = [];
    private readonly HashSet<Sprite> owned = new(ReferenceEqualityComparer.Instance);
    internal Selection Current = Selection.Demo();
    internal Beat[] Beats;
    internal int Tick;
    internal bool CanUndo => undo.Count > 0;
    internal bool CanRedo => redo.Count > 0;
    internal int Total => Beats[^1].End;
    internal int Frame => Beats[Current.Index].Frame;
    internal int Hold => Beats[Current.Index].Hold;
    internal Frame Rect(int n) => Current.Sheet.Frames[n - 1];

    internal ClipSession()
    {
        owned.Add(Current.Source);
        Beats = Current.Clip.Track();
        Tick = Beats[Current.Index].Start;
    }

    internal void Jump(int position)
    {
        int i = ((position % Beats.Length) + Beats.Length) % Beats.Length;
        Current = Current with { Index = i };
        Tick = Beats[i].Start;
    }

    internal bool Seek(long elapsed)
    {
        bool end = Current.Clip.Mode == "once" && elapsed >= Total;
        Tick = end ? Total - 1 : (int)(Math.Max(0, elapsed) % Total);
        Current = Current with { Index = Array.FindIndex(Beats, b => b.End > Tick) };
        return end;
    }

    private void Restore(Selection value)
    {
        Beats = value.Clip.Track();
        Current = value with { Index = Math.Clamp(value.Index, 0, Beats.Length - 1) };
        Tick = Beats[Current.Index].Start;
    }

    internal void Commit(Selection change)
    {
        ClipBook.Validate(change.Sheet.Frames.Count, change.Cuts);
        owned.Add(change.Source);
        undo.Add(Current);
        redo.Clear();
        var keep = new HashSet<Sprite>(ReferenceEqualityComparer.Instance) { change.Source };
        for (int i = undo.Count - 1; i >= 0; i--)
        {
            var source = undo[i].Source;
            if (undo.Count - i > 40 || !keep.Contains(source) && keep.Count >= 2)
            {
                undo.RemoveRange(0, i + 1);
                break;
            }
            keep.Add(source);
        }
        foreach (var source in owned.Where(s => !keep.Contains(s)).ToArray())
        {
            source.Dispose();
            owned.Remove(source);
        }
        Restore(change);
    }

    internal void Back(bool forward = false)
    {
        var from = forward ? redo : undo;
        if (from.Count == 0) return;
        (forward ? undo : redo).Add(Current);
        Restore(from[^1]);
        from.RemoveAt(from.Count - 1);
    }

    internal void Slice(int columns, int rows)
    {
        var source = Current.Source;
        var sheet = Motion.Grid(source.W, source.H, columns, rows);
        Commit(Selection.Whole(source, sheet));
    }

    internal void Activate(int index, int position = 0) =>
        Restore(Current with { Active = index, Index = position });

    internal void Edit(Cut cut, int? index = null)
    {
        var cuts = (Cut[])Current.Cuts.Clone();
        cuts[Current.Active] = cut;
        Commit(Current with { Cuts = cuts, Index = index ?? Current.Index });
    }

    internal void Range(int first, int last, int? selected = null)
    {
        var clip = Current.Clip;
        Edit(clip.WithRange(clip.Name, first, last, clip.Fps, clip.Mode), (selected ?? Frame) - first);
    }

    internal void Pick(int number, bool extend)
    {
        var cut = Current.Clip;
        if (extend)
        {
            bool left = Math.Abs(number - cut.First) < Math.Abs(number - cut.Last);
            Range(left ? number : cut.First, left ? cut.Last : number, number);
            return;
        }
        if (number >= cut.First && number <= cut.Last) Jump(number - cut.First);
        else
        {
            int i = Array.FindIndex(Current.Cuts, c => c.First <= number && c.Last >= number);
            ClipBook.Require(i >= 0, "pick");
            Activate(i, number - Current.Cuts[i].First);
        }
    }

    internal void Add()
    {
        bool Free(int n) => !Current.Cuts.Any(c => c.First <= n && n <= c.Last);
        int first = Enumerable.Range(1, Current.Sheet.Frames.Count).FirstOrDefault(Free);
        int last = first;
        while (last > 0 && last < Current.Sheet.Frames.Count && Free(last + 1)) last++;
        var next = ClipBook.Fresh(Current.Cuts, first > 0 ? first : Current.Clip.First,
            last > 0 ? last : Current.Clip.Last);
        Commit(Current with { Cuts = [.. Current.Cuts, next], Active = Current.Cuts.Length, Index = 0 });
    }

    internal void Remove()
    {
        var cuts = Current.Cuts.Where((_, i) => i != Current.Active).ToArray();
        Commit(Current with { Cuts = cuts, Active = Math.Min(cuts.Length - 1, Current.Active), Index = 0 });
    }

    public void Dispose()
    {
        foreach (var source in owned) source.Dispose();
        owned.Clear();
    }
}
