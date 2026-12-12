using System.Drawing.Imaging;
using System.Text.Json;

namespace AtlasForge;

internal static class Verify
{
    internal static void Run(string output)
    {
        if (Directory.Exists(output)) throw new IOException("Use a new test directory.");
        Directory.CreateDirectory(output);
        int checks = 0;
        void Is(bool ok, string description)
        {
            if (!ok) throw new InvalidOperationException(description);
            checks++;
        }
        void Refuse(Action action)
        {
            try { action(); }
            catch (Exception e) when (e is IOException or InvalidDataException) { checks++; return; }
            throw new InvalidOperationException("Expected request to be rejected.");
        }

        var samples = Packing.Samples();
        try
        {
            Is(samples.Count == 24, "sample resources");
            foreach (var power in new[] { true, false })
                foreach (int gap in new[] { 0, 1, 3, 8 })
                {
                    bool extend = gap > 1;
                    var sheet = Packing.Pack(samples, gap, extend, power);
                    var reverse = Packing.Pack(samples.AsEnumerable().Reverse().ToArray(), gap, extend, power);
                    Is(JsonSerializer.Serialize(sheet) == JsonSerializer.Serialize(reverse), "deterministic order");
                    using var bmp = Packing.Paint(samples, sheet);
                    Packing.ValidateSheet(sheet, bmp);
                    string folder = Path.Combine(output, $"{gap}-{power}");
                    Program.WritePair(folder, sheet, bmp);
                    Refuse(() => Program.WritePair(folder, sheet, bmp));
                    var extracted = Packing.Extract(Path.Combine(folder, "atlas.png"), Path.Combine(folder, "atlas.json"));
                    try
                    {
                        foreach (var sprite in samples)
                        {
                            var copy = extracted.Sprites.Single(s => s.Name == sprite.Name);
                            Is(copy.W == sprite.W && copy.H == sprite.H, "sprite size");
                            for (int x = 0; x < copy.W; x++)
                                for (int y = 0; y < copy.H; y++)
                                    Is(copy.Image.GetPixel(x, y).ToArgb() == sprite.Image.GetPixel(x, y).ToArgb(), "pixel roundtrip");
                        }
                    }
                    finally { extracted.Sprites.ForEach(s => s.Dispose()); }
                    var first = sheet.Frames[0];
                    var wrong = sheet with { Frames = [first, first with { Name = "duplicate" }] };
                    Refuse(() => Packing.ValidateSheet(wrong, bmp));
                    Refuse(() => Packing.ValidateSheet(sheet with { Frames = [first with { X = int.MaxValue }] }, bmp));
                }
            using var solid = new Sprite("solid", new Bitmap(2, 1));
            solid.Image.SetPixel(0, 0, Color.Blue);
            solid.Image.SetPixel(1, 0, Color.Lime);
            var pair = Packing.Pack([solid], 3, true, false);
            using var border = Packing.Paint([solid], pair);
            Is(border.GetPixel(0, 0).ToArgb() == Color.Blue.ToArgb(), "left border");
            Is(border.GetPixel(7, 6).ToArgb() == Color.Lime.ToArgb(), "right border");
            Refuse(() => Packing.Pack([solid, solid], 1, false, false));
            Refuse(() => Packing.Pack(samples, 9, false, false));
            Refuse(() => Packing.LoadPng(Path.Combine(output, "1-True", "atlas.json")));
            using var form = new Editor();
            form.ShowInTaskbar = false;
            form.StartPosition = FormStartPosition.Manual;
            form.Location = new Point(-16000, -16000);
            form.Show();
            Application.DoEvents();
            using var preview = new Bitmap(form.Width, form.Height);
            form.DrawToBitmap(preview, new Rectangle(0, 0, form.Width, form.Height));
            preview.Save(Path.Combine(output, "window.png"), ImageFormat.Png);
            form.Hide();
            File.WriteAllText(Path.Combine(output, "result.txt"), $"Passed {checks} checks.");
        }
        catch (Exception ex)
        {
            File.WriteAllText(Path.Combine(output, "failure.txt"), ex.ToString());
            throw;
        }
        finally { samples.ForEach(s => s.Dispose()); }
    }
}
