using System.Drawing.Imaging;
using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;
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
                    string archive = Path.Combine(folder, "atlas-godot.zip");
                    GodotArchive.Save(archive, sheet, bmp);
                    Refuse(() => GodotArchive.Save(archive, sheet, bmp));
                    Refuse(() => GodotArchive.Save(Path.Combine(folder, "bad.png"), sheet, bmp));
                    using (var zip = ZipFile.OpenRead(archive))
                    {
                        Is(zip.Entries.Count == samples.Count + 2, "ZIP size");
                        byte[] Read(string name)
                        {
                            using var entry = zip.GetEntry(name)!.Open();
                            using var bytes = new MemoryStream();
                            entry.CopyTo(bytes);
                            return bytes.ToArray();
                        }
                        foreach (var n in new[] { "atlas.png", "atlas.json" })
                            Is(Read(n).SequenceEqual(File.ReadAllBytes(Path.Combine(folder, n))), "original sheet in ZIP");
                        foreach (var frame in sheet.Frames)
                        {
                            var text = Encoding.UTF8.GetString(Read(GodotArchive.FileName(frame.Name)));
                            Is(text.Contains($"region = Rect2({frame.X}, {frame.Y}, {frame.W}, {frame.H})\n"), "region");
                            Is(text.Contains("path=\"atlas.png\"") && text.Contains("filter_clip = true"), "texture path");
                        }
                    }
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
            Refuse(() => Packing.Paint([solid], pair with { Frames = [pair.Frames[0] with { X = -1 }] }));
            using var alpha = new Sprite("alpha", new Bitmap(256, 1, PixelFormat.Format32bppArgb));
            for (int x = 0; x < 256; x++)
                alpha.Image.SetPixel(x, 0, Color.FromArgb(x, 173, 255 - x, (x * 53) % 256));
            var layout = Packing.Pack([alpha], 2, true, false);
            using (var pixels = Packing.Paint([alpha], layout))
            {
                string folder = Path.Combine(output, "colours");
                Program.WritePair(folder, layout, pixels);
                var decoded = Packing.Extract(Path.Combine(folder, "atlas.png"), Path.Combine(folder, "atlas.json"));
                using var restored = decoded.Sprites.Single();
                for (int x = 0; x < 256; x++)
                {
                    var expected = alpha.Image.GetPixel(x, 0).ToArgb();
                    Is(restored.Image.GetPixel(x, 0).ToArgb() == expected, "unassociated RGBA");
                    Is(pixels.GetPixel(x + 2, 0).ToArgb() == expected, "edge colour at every alpha");
                }
            }
            var tricky = new[] { "Con", "CON", "Čaj", "ČAJ", "🍀", "瞭", "..", "[resource] \"X\"", new string('*', 96) };
            var portable = tricky.Select(GodotArchive.FileName).ToArray();
            Is(portable.Distinct(StringComparer.OrdinalIgnoreCase).Count() == tricky.Length, "distinct names");
            Is(portable.All(s => Regex.IsMatch(s, @"^af-[a-z0-9-]{1,28}-[0-9a-f]{16}\.tres$")), "flat ASCII names");
            var marked = pair.Frames[0] with { Name = "[resource] \"X\"" };
            Is(GodotArchive.Resource(marked) == GodotArchive.Resource(pair.Frames[0]), "only coordinates enter a resource");
            string missing = Path.Combine(output, "missing-property.json");
            var noGap = JsonSerializer.Serialize(new { format = Packing.Format, w = 3, h = 3,
                extrude = false, frames = new[] { new { name = "single", w = 1, h = 1, x = 0, y = 0 } } });
            File.WriteAllText(missing, noGap);
            Refuse(() => Packing.ReadLayout(missing));
            for (int n = 2; n <= 128; n++)
            {
                var clip = new Motion(12, true);
                int[] cycle = clip.Cycle(n);
                Is(cycle.Length == 2 * n - 2 && cycle.Count(i => i == n - 1) == 1, "single endpoints");
                Is(cycle[0] == 0 && cycle[^1] == 1, "seamless cycle boundary");
                Is(Motion.Grid(16 * n, 16, n, 1).Frames[^1].X == 16 * (n - 1), "grid position");
            }
            Refuse(() => Motion.Grid(72, 17, 3, 2));
            Refuse(() => Motion.Grid(100, 100, int.MaxValue, 2));
            Refuse(() => Motion.Grid(100, 100, 1, 1));
            Refuse(() => new Motion(31, false).Cycle(8));
            Refuse(() => new Motion(0, true).Cycle(8));
            using var studio = new MotionDialog
            {
                ShowInTaskbar = false, StartPosition = FormStartPosition.Manual,
                Location = new Point(-16000, -16000)
            };
            studio.Show();
            Application.DoEvents();
            Is(studio.Export.Enabled && studio.Step == 0, "moth loaded");
            studio.SaveTo(Path.Combine(output, "moth.zip"));
            Refuse(() => studio.SaveTo(Path.Combine(output, "moth.zip")));
            studio.Columns.Value = 7;
            Is(!studio.Export.Enabled && !studio.Play.Enabled && !studio.ToClips.Enabled, "needs full columns");
            studio.Columns.Value = 4;
            studio.Rows.Value = 2;
            studio.Fps.Value = 6;
            studio.Ping.Checked = true;
            studio.MoveTo(-1);
            Is(studio.Step == 13, "eight-cell ping-pong wraps at 14");
            var handoff = studio.CaptureClip();
            using (handoff.Source)
            {
                Is(studio.ToClips.Enabled && handoff.Index == 13 && handoff.Clip.Fps == 6 &&
                    handoff.Clip.Mode == "pingpong" && handoff.Clip.Name == "default", "Transfer to clips");
                Is(handoff.Clip.Track().Length == 14, "Preserved reverse leg");
            }
            studio.SaveTo(Path.Combine(output, "grid-motion.zip"));
            studio.Columns.Value = 8; studio.Rows.Value = 1;
            studio.MoveTo(1);
            Application.DoEvents();
            void Screenshot(Form dialog, string file)
            {
                using var shot = new Bitmap(dialog.Width, dialog.Height);
                dialog.DrawToBitmap(shot, new Rectangle(0, 0, dialog.Width, dialog.Height));
                shot.Save(Path.Combine(output, file), ImageFormat.Png);
            }
            Screenshot(studio, "animation.png");
            studio.Size = studio.MinimumSize;
            Application.DoEvents();
            Screenshot(studio, "animation-small.png");
            studio.Play.PerformClick();
            Is(studio.Play.Text == "Pause", "playing");
            studio.MoveTo(2);
            Is(studio.Play.Text == "Play" && studio.Step == 2, "stopped while scrubbing");
            studio.LoadFile(Path.Combine(output, "colours", "atlas.png"));
            Is(studio.Fps.Value == 6, "preserve FPS");
            studio.Hide();
            using var form = new Editor();
            form.ShowInTaskbar = false;
            form.StartPosition = FormStartPosition.Manual;
            form.Location = new Point(-16000, -16000);
            form.Show();
            Application.DoEvents();
            using var preview = new Bitmap(form.Width, form.Height);
            form.DrawToBitmap(preview, new Rectangle(0, 0, form.Width, form.Height));
            preview.Save(Path.Combine(output, "window.png"), ImageFormat.Png);
            var zipButton = form.Controls.OfType<TableLayoutPanel>().Single().Controls
                .OfType<FlowLayoutPanel>().SelectMany(r => r.Controls.OfType<Button>()).Single(b => b.Text == "Godot ZIP");
            Is(zipButton.Enabled, "Godot available for samples");
            form.Size = form.MinimumSize;
            Application.DoEvents();
            var toolbar = zipButton.Parent!;
            Is(toolbar.Controls.Cast<Control>().All(b => b.Right <= toolbar.ClientSize.Width), "visible toolbar");
            var animation = form.Controls.OfType<TableLayoutPanel>().Single().Controls.OfType<FlowLayoutPanel>()
                .SelectMany(c => c.Controls.OfType<Button>()).Single(b => b.Text == "Animation…");
            Screenshot(form, "window-small.png");
            Is(animation.Right <= animation.Parent!.ClientSize.Width && animation.Bottom <= animation.Parent.ClientSize.Height,
                "visible animation button");
            toolbar.Controls.OfType<Button>().Single(b => b.Text == "Clear").PerformClick();
            Is(!zipButton.Enabled, "Godot disabled without an atlas");
            toolbar.Controls.OfType<Button>().Single(b => b.Text == "Samples").PerformClick();
            Is(zipButton.Enabled, "Godot restored after reloading");
            ClipProof.Run(form, output, Is, Refuse, Screenshot);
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
