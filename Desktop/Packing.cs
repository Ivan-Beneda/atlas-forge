using System.Buffers.Binary;
using System.Drawing.Imaging;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace AtlasForge;

internal sealed record Sprite(string Name, Bitmap Image) : IDisposable
{
    internal int W => Image.Width;
    internal int H => Image.Height;
    public void Dispose() => Image.Dispose();
    public override string ToString() => Name;
}

internal sealed record Frame(string Name, int X, int Y, int W, int H);
internal sealed record Sheet(string Format, int W, int H, int Gap, bool Extrude, List<Frame> Frames);
internal sealed record Example(string Name, string[] Rows);
internal sealed record Artwork(Dictionary<string, string> Palette, Example[] Sprites);

internal static class Packing
{
    internal const int Limit = 2048;
    internal const int Count = 128;
    internal const string Format = "atlas-forge/1";
    internal static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true,
        RespectRequiredConstructorParameters = true
    };

    internal static List<Sprite> Samples(string resource = "samples")
    {
        using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource)!;
        var art = JsonSerializer.Deserialize<Artwork>(stream, Json)!;
        var colors = art.Palette.ToDictionary(x => x.Key[0], x => ColorTranslator.FromHtml("#" + x.Value));
        return art.Sprites.Select(s =>
        {
            var bitmap = new Bitmap(s.Rows[0].Length, s.Rows.Length);
            for (int y = 0; y < s.Rows.Length; y++)
                for (int x = 0; x < s.Rows[y].Length; x++)
                    if (s.Rows[y][x] != '.') bitmap.SetPixel(x, y, colors[s.Rows[y][x]]);
            return new Sprite(s.Name, bitmap);
        }).ToList();
    }

    internal static void Require(bool condition, string message = "Invalid atlas metadata.")
    {
        if (!condition) throw new InvalidDataException(message);
    }

    internal static Sprite LoadPng(string path)
    {
        using var file = File.OpenRead(path);
        Require(file.Length is >= 24 and <= 18 * 1024 * 1024, "Expected a PNG up to 18 MB.");
        Span<byte> header = stackalloc byte[24];
        file.ReadExactly(header);
        Require(header[..8].SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) &&
                header[12..16].SequenceEqual("IHDR"u8), "Not a PNG.");
        int w = BinaryPrimitives.ReadInt32BigEndian(header[16..]);
        int h = BinaryPrimitives.ReadInt32BigEndian(header[20..]);
        CheckSize(w, h);
        file.Position = 0;
        using var decoded = Image.FromStream(file, false, true);
        Require(decoded.Width == w && decoded.Height == h, "Unexpected dimensions.");
        // Keep straight alpha from ordinary RGBA PNGs. Drawing onto a surface
        // would round partially transparent colours and discard RGB at alpha 0.
        if (decoded is Bitmap rgba && rgba.PixelFormat == PixelFormat.Format32bppArgb)
            return new Sprite(Path.GetFileNameWithoutExtension(path),
                rgba.Clone(new Rectangle(0, 0, w, h), PixelFormat.Format32bppArgb));
        var copy = new Bitmap(w, h, PixelFormat.Format32bppArgb);
        using var g = Graphics.FromImage(copy);
        g.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy;
        g.DrawImageUnscaled(decoded, 0, 0);
        return new Sprite(Path.GetFileNameWithoutExtension(path), copy);
    }

    private static void CheckSize(int w, int h) =>
        Require(w is > 0 and <= Limit && h is > 0 and <= Limit, "Dimensions must be between 1 and 2048 pixels.");
    internal static void Validate(IEnumerable<(string Name, int W, int H)> items)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        long area = 0;
        foreach (var (name, w, h) in items)
        {
            CheckSize(w, h);
            Require(!string.IsNullOrWhiteSpace(name) && name.Length <= 96 &&
                !name.Any(c => c < 32 || c is '/' or '\\') && seen.Add(name),
                "Use unique sprite names of up to 96 characters.");
            area += w * h;
        }
        Require(seen.Count is > 0 and <= Count, "Choose 1 to 128 sprites.");
        Require(area <= Limit * Limit, "Total area exceeds 2048 × 2048.");
    }

    // Subtract the placed rectangle from every maximal free rectangle and prune
    // redundant subsets. Keep the first representative for equal rectangles.
    private static List<Rectangle> Split(List<Rectangle> free, Rectangle cut)
    {
        var candidates = new List<Rectangle>();
        foreach (var f in free)
        {
            if (!f.IntersectsWith(cut)) { candidates.Add(f); continue; }
            if (cut.Left > f.Left) candidates.Add(Rectangle.FromLTRB(f.Left, f.Top, cut.Left, f.Bottom));
            if (cut.Top > f.Top) candidates.Add(Rectangle.FromLTRB(f.Left, f.Top, f.Right, cut.Top));
            if (cut.Right < f.Right) candidates.Add(Rectangle.FromLTRB(cut.Right, f.Top, f.Right, f.Bottom));
            if (cut.Bottom < f.Bottom) candidates.Add(Rectangle.FromLTRB(f.Left, cut.Bottom, f.Right, f.Bottom));
        }
        var result = new List<Rectangle>();
        for (int i = 0; i < candidates.Count; i++)
        {
            bool keep = true;
            for (int j = 0; j < candidates.Count; j++)
            {
                if (i != j && candidates[j].Contains(candidates[i]) &&
                    (j < i || candidates[i] != candidates[j])) { keep = false; break; }
            }
            if (keep) result.Add(candidates[i]);
        }
        return result;
    }

    internal static Sheet Pack(IReadOnlyCollection<Sprite> input, int gap, bool extrude, bool power)
    {
        Validate(input.Select(x => (x.Name, x.W, x.H)));
        Require(gap is >= 0 and <= 8, "Set padding between 0 and 8.");
        var sprites = input.OrderByDescending(s => Math.Max(s.W, s.H))
            .ThenByDescending(s => s.W * s.H).ThenBy(s => s.Name, StringComparer.Ordinal).ToList();
        int Round(int n) => power ? (int)Math.Pow(2, Math.Ceiling(Math.Log2(n))) : n;
        int min = sprites.Max(s => s.W + gap * 2);
        var widths = new List<int> { Round(min), 32, 64, 128, 256, 512, 1024, 2048 };
        if (!power)
        {
            double ideal = Math.Sqrt(sprites.Sum(s => (s.W + 2 * gap) * (s.H + 2 * gap)));
            widths.AddRange(new[] { 1, 1.25, 1.5, 2, 2.5 }.Select(k => (int)Math.Ceiling(k * ideal)));
        }
        Sheet? winner = null;
        foreach (int width in widths.Distinct())
        {
            if (width < min || width > Limit) continue;
            var free = new List<Rectangle> { new(0, 0, width, Limit) };
            var frames = new List<Frame>();
            int right = 0, bottom = 0;
            foreach (var s in sprites)
            {
                int w = s.W + gap * 2, h = s.H + gap * 2, score = int.MaxValue;
                Rectangle best = default;
                foreach (var f in free)
                {
                    if (f.Width < w || f.Height < h) continue;
                    int a = f.Width - w, b = f.Height - h, rank = Math.Min(a, b) * 8192 + Math.Max(a, b);
                    if (rank < score) { score = rank; best = f; }
                }
                if (score == int.MaxValue) break;
                frames.Add(new Frame(s.Name, best.X + gap, best.Y + gap, s.W, s.H));
                free = Split(free, new Rectangle(best.X, best.Y, w, h));
                right = Math.Max(right, best.X + w);
                bottom = Math.Max(bottom, best.Y + h);
            }
            if (frames.Count != sprites.Count) continue;
            int W = Round(right), H = Round(bottom);
            if (winner == null || W * H < winner.W * winner.H ||
                W * H == winner.W * winner.H && (Math.Abs(W - H) < Math.Abs(winner.W - winner.H) ||
                Math.Abs(W - H) == Math.Abs(winner.W - winner.H) && W > winner.W))
                winner = new Sheet(Format, W, H, gap, extrude && gap > 0, frames);
        }
        return winner ?? throw new InvalidDataException("Sprites do not fit. Try less padding.");
    }

    internal static void ValidateSheet(Sheet s, Bitmap image)
    {
        Require(s.Format == Format && s.W == image.Width && s.H == image.Height && s.Gap is >= 0 and <= 8);
        CheckSize(s.W, s.H);
        if (s.Frames == null || s.Frames.Any(f => f == null)) throw new InvalidDataException("Missing frames.");
        Validate(s.Frames.Select(f => (f.Name, f.W, f.H)));
        var seen = new List<Rectangle>();
        foreach (var f in s.Frames)
        {
            Require(f.X >= s.Gap && f.Y >= s.Gap && f.X <= s.W - s.Gap - f.W && f.Y <= s.H - s.Gap - f.H);
            var rect = new Rectangle(f.X - s.Gap, f.Y - s.Gap, f.W + 2 * s.Gap, f.H + 2 * s.Gap);
            Require(!seen.Any(p => p.IntersectsWith(rect)), "Overlapping frames.");
            seen.Add(rect);
        }
    }

    internal static Sheet ReadLayout(string metadata)
    {
        Require(new FileInfo(metadata).Length is > 0 and <= 131072, "Expected JSON up to 128 KiB.");
        try
        {
            return JsonSerializer.Deserialize<Sheet>(File.ReadAllText(metadata), Json)
                ?? throw new InvalidDataException("Missing sheet.");
        }
        catch (JsonException ex) { throw new InvalidDataException("Incomplete atlas metadata.", ex); }
    }

    internal static (List<Sprite> Sprites, Sheet Layout) Extract(string png, string metadata)
    {
        var sheet = ReadLayout(metadata);
        using var source = LoadPng(png);
        ValidateSheet(sheet, source.Image);
        return (sheet.Frames.Select(f => new Sprite(f.Name,
            source.Image.Clone(new Rectangle(f.X, f.Y, f.W, f.H), PixelFormat.Format32bppArgb))).ToList(), sheet);
    }

    internal static Bitmap Paint(List<Sprite> sources, Sheet sheet)
    {
        CheckSize(sheet.W, sheet.H);
        var image = new Bitmap(sheet.W, sheet.H, PixelFormat.Format32bppArgb);
        try
        {
            // Check every padded rectangle before copying native scanlines.
            ValidateSheet(sheet, image);
            var dest = image.LockBits(new Rectangle(0, 0, sheet.W, sheet.H), ImageLockMode.WriteOnly,
                PixelFormat.Format32bppArgb);
            try
            {
                int gap = sheet.Extrude ? sheet.Gap : 0;
                foreach (var f in sheet.Frames)
                {
                    Bitmap src = sources.First(s => s.Name == f.Name).Image;
                    Require(src.Width == f.W && src.Height == f.H, "Sprite dimensions do not match the layout.");
                    var pixels = src.LockBits(new Rectangle(0, 0, f.W, f.H),
                        ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                    try
                    {
                        var row = new int[f.W + 2 * gap];
                        for (int j = -gap; j < f.H + gap; j++)
                        {
                            int y = Math.Clamp(j, 0, f.H - 1);
                            Marshal.Copy(pixels.Scan0 + y * pixels.Stride, row, gap, f.W);
                            row.AsSpan(0, gap).Fill(row[gap]);
                            row.AsSpan(gap + f.W).Fill(row[gap + f.W - 1]);
                            int offset = (f.Y + j) * dest.Stride + (f.X - gap) * 4;
                            Marshal.Copy(row, 0, dest.Scan0 + offset, row.Length);
                        }
                    }
                    finally { src.UnlockBits(pixels); }
                }
            }
            finally { image.UnlockBits(dest); }
        }
        catch
        {
            image.Dispose();
            throw;
        }
        return image;
    }
}
