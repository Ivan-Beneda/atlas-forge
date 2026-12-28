using System.IO.Compression;
using AtlasForge.Exchange;

namespace AtlasForge;

internal static class ClipProof
{
    internal static void Run(Editor editor, string output, Action<bool, string> check,
        Action<Action> refuse, Action<Form, string> screenshot)
    {
        string[] SourceFiles(string zip, string folder)
        {
            var directory = Directory.CreateDirectory(Path.Combine(output, folder));
            using var archive = ZipFile.OpenRead(Path.Combine(output, zip));
            return new[] { "atlas.png", "atlas.json", "motion.tres" }.Select(name =>
            {
                string file = Path.Combine(directory.FullName, name);
                archive.GetEntry(name)!.ExtractToFile(file, false);
                return file;
            }).ToArray();
        }
        var buttons = editor.Controls.OfType<TableLayoutPanel>().Single().Controls.OfType<FlowLayoutPanel>()
            .SelectMany(c => c.Controls.OfType<Button>()).ToArray();
        var entry = buttons.Single(v => v.Text == "Clips…");
        check(entry.Enabled && entry.Right <= entry.Parent!.ClientSize.Width, "Clip entry fits minimum window");
        editor.FindSprite.Text = "HEART";
        check(editor.CaptureAtlas() is { } snapshot && Inspect(snapshot), "Filter keeps full source for clips");
        static bool Inspect(Selection value)
        {
            using (value.Source) return value.Sheet.Frames.Count == 24;
        }
        editor.FindSprite.Clear();

        using var desk = new ClipDesk(atlas: editor.CaptureAtlas)
        {
            ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Location = new(-16000, -16000)
        };
        desk.Show();
        Application.DoEvents();
        var edit = desk.Edit;
        var initial = edit.Current;
        var demoNames = initial.Sheet.Frames.Select(f => f.Name).ToArray();
        string text = ClipBook.Resource(demoNames, initial.Cuts);
        var parsed = ClipBook.Parse(demoNames, text.Replace("\n", "\r\n"));
        check(text == ClipBook.Resource(demoNames, parsed), "Canonical SpriteFrames");
        check(edit.Current.Grid() == (6, 4) && edit.Total == 15 && edit.Frame == 16 &&
            edit.Hold == 2 && edit.Beats.Length == 10, "Rivet contact sheet");
        foreach (var value in initial.Cuts)
        {
            var beats = value.Track();
            check(beats[0].Start == 0, "Exposure origin");
            check(beats[^1].End == beats.Sum(b => b.Hold), "No time drift");
            check(beats.Count(b => b.Frame == value.First) == 1, "Single first frame");
            check(beats.Count(b => b.Frame == value.Last) == 1, "Single last frame");
        }
        foreach (int i in Enumerable.Range(1, 128))
        {
            string[] names = Enumerable.Range(1, i).Select(j => "poloha" + j).ToArray();
            foreach (string mode in i < 3 ? new[] {"loop", "once"} : new[] {"loop", "once", "pingpong"})
            {
                var clip = new Cut("part_1", 1, i, 30, mode, Enumerable.Range(0, i).Select(j => 1 + j % 16).ToArray());
                string message = ClipBook.Resource(names, [clip]);
                var actual = ClipBook.Parse(names, message).Single();
                check(actual.Mode == mode && actual.Holds.SequenceEqual(clip.Holds), "Reopen varying durations");
                check(actual.Track().Last().End == clip.Track().Last().End, "Total ticks");
            }
        }
        foreach (string malformed in new[]
        {
            text + "\n", text.Replace("AtlasTexture", "Script"), text.Replace("af-", "res://"),
            text.Replace("13_frame\")", "15_frame\")"), text.Replace("3.0,", "0.0,"),
            text.Replace("idle", "stride"), text.Replace("weld", "outside/asset"),
            new string('a', ClipBook.MaxText + 1)
        }) refuse(() => ClipBook.Parse(demoNames, malformed));
        refuse(() => edit.Edit(initial.Clip.WithRange("idle", 1, 5, 6, "loop")));
        refuse(() => edit.Edit(initial.Clip.WithRange("bad/name", 1, 5, 6, "loop")));
        refuse(() => edit.Edit(initial.Clip.WithRange("n", 1, 2, 6, "pingpong")));
        refuse(() => edit.Edit(initial.Clip.WithRange("n", 1, 6, 31, "loop")));
        refuse(() => edit.Edit(initial.Clip.WithHold(16, 17)));
        check(!edit.CanUndo && initial == edit.Current, "Rejected changes are atomic");

        void Bounds(Control parent)
        {
            foreach (Control node in parent.Controls)
            {
                if (node is Button button)
                {
                    check(button.Right <= parent.ClientSize.Width && button.Bottom <= parent.ClientSize.Height,
                        "Visible " + button.Name);
                    check(button.Width >= 24 && button.Height >= 25, "Usable " + button.Name);
                }
                if (node is TableLayoutPanel) Bounds(node);
            }
        }
        void Shot(string file)
        {
            Application.DoEvents();
            Bounds(desk);
            screenshot(desk, file);
        }
        void Click(string key) => desk.ButtonNamed(key).PerformClick();
        Shot("clips-en.png");
        Click("language");
        check(desk.Text.EndsWith("Klipy", StringComparison.Ordinal), "Slovak UI");
        Shot("clips-sk.png");
        desk.Size = desk.MinimumSize;
        Shot("clips-small-sk.png");
        Click("language");
        Shot("clips-small-en.png");

        string archive = Path.Combine(output, "rivet.zip");
        initial.Save(archive);
        refuse(() => initial.Save(archive));
        using (var zip = ZipFile.OpenRead(archive))
        {
            check(zip.Entries.Count == 27 && zip.Entries.All(e => e.FullName == e.Name &&
                Path.GetExtension(e.Name) is ".png" or ".json" or ".tres"), "Inert asset-only ZIP");
            using var reader = new StreamReader(zip.GetEntry("motion.tres")!.Open());
            check(reader.ReadToEnd() == text, "Serialized resource matches");
        }
        var triple = SourceFiles("rivet.zip", "rivet");
        desk.OpenFiles(triple);
        check(edit.Current.Cuts.Length == 4 && edit.Current.Clip.Name == "idle", "Reopened multi-clip ZIP");
        desk.OpenFiles(SourceFiles("moth.zip", "legacy"));
        check(edit.Current.Clip.Name == "default" && edit.Current.Cuts.Length == 1, "Reopen 1.2 motion");
        check(!desk.ButtonNamed("remove").Enabled, "Cannot remove last clip");
        refuse(() => Selection.Read([triple[0], triple[2]]));
        refuse(() => Selection.Read([triple[0], triple[0]]));
        refuse(() => desk.OpenFiles([triple[0], triple[1], Path.Combine(output, "legacy", "motion.tres")]));
        check(edit.Current.Clip.Name == "default", "Mismatched motion leaves previous source intact");
        Click("undo");
        check(edit.Current.Cuts.Length == 4, "Undo source load");
        Click("redo");
        check(edit.Current.Clip.Name == "default", "Redo source load");
        Click("atlas");
        check(edit.Current.Source.Name == "atlas" && edit.Current.Sheet.Frames.Count == 24 &&
            edit.Current.Grid() == null, "Snapshot of irregular atlas");
        Click("demo");
        Click("play");
        check(desk.Playing, "Play button");
        Click("next");
        check(!desk.Playing && edit.Frame == 17, "Step stops playback");
        Click("prev");
        Click("ghost");
        Click("matte");
        Shot("clips-onion.png");
        Click("add");
        check(edit.Current.Cuts.Length == 5 && edit.Current.Active == 4, "New clip");
        Click("remove");
        check(edit.Current.Cuts.Length == 4, "Remove clip");
        Click("undo");
        check(edit.Current.Cuts.Length == 5, "Restore removed clip");
        Click("demo");
        edit.Pick(7, false);
        check(edit.Current.Clip.Name == "stride" && edit.Frame == 7, "Jump across clips");
        edit.Pick(5, true);
        check(edit.Current.Clip.First == 5 && edit.Frame == 5, "Extend from contact sheet");
        edit.Edit(edit.Current.Clip.WithHold(5, 12));
        edit.Range(4, 8);
        check(edit.Current.Clip.Holds.SequenceEqual(new[] {1,12,1,1,1}), "Holds follow source frame");
        edit.Activate(2);
        var expected = new[] {13,13,13,14,15,16,16,17,18,18,17,16,16,15,14};
        for (int i = 0; i < 1500; i++)
            check(!edit.Seek(i) && edit.Frame == expected[i % expected.Length], "Whole ping-pong loop");
        edit.Activate(3);
        check(!edit.Seek(10) && edit.Frame == 24 && edit.Seek(11) && edit.Frame == 24, "Hold final pose");
        edit.Slice(8, 8);
        check(edit.Current.Sheet.Frames.Count == 64 && edit.Current.Cuts.Length == 1, "Slice");
        refuse(() => edit.Slice(7, 3));
        for (int i = 1; i < ClipBook.Limit; i++) edit.Add();
        refuse(edit.Add);
        check(edit.Current.Cuts.Length == 8, "Maximum clip bank");
        for (int i = 0; i < 50; i++) edit.Edit(edit.Current.Clip.WithHold(1, 1 + i % 16));
        int undoCount = 0;
        while (edit.CanUndo) { edit.Back(); undoCount++; }
        check(undoCount == 40, "Bounded history");
        desk.Hide();
    }
}
