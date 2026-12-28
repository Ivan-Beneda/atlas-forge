// Optional Unity 6 editor integration. Place this single file under Assets/Editor.
// The source archive stays data-only. Tools > Atlas Forge > Import clips asks
// for atlas.json from an expanded Atlas Forge animation archive.
#nullable disable
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Animations;
using UnityEditor.U2D.Sprites;
using UnityEngine;
#endif

namespace AtlasForge.Exchange
{
    // Shared by the Windows application and this optional editor utility.
    // All frame positions are one-based, inclusive, in atlas.json order.
    internal sealed class Cut
    {
        internal readonly string Name, Mode;
        internal readonly int First, Last, Fps;
        internal readonly int[] Holds;

        internal Cut(string name, int first, int last, int fps, string mode, int[] holds)
        {
            Name = name;
            First = first;
            Last = last;
            Fps = fps;
            Mode = mode;
            Holds = (int[])holds.Clone();
        }

        internal Cut WithRange(string name, int first, int last, int fps, string mode)
        {
            ClipBook.Require(first >= 1 && last >= first && last <= 128, "range");
            return new Cut(name, first, last, fps, mode, Enumerable.Range(first, last - first + 1)
                .Select(i => i >= First && i <= Last ? Holds[i - First] : 1).ToArray());
        }

        internal Cut WithHold(int frame, int value)
        {
            var next = (int[])Holds.Clone();
            next[frame - First] = value;
            return new Cut(Name, First, Last, Fps, Mode, next);
        }

        internal Beat[] Track()
        {
            var frames = Enumerable.Range(First, Last - First + 1);
            if (Mode == "pingpong")
                frames = frames.Concat(Enumerable.Range(First + 1, Last - First - 1).Reverse());
            int at = 0;
            return frames.Select(frame =>
            {
                var beat = new Beat(frame, Holds[frame - First], at);
                at += beat.Hold;
                return beat;
            }).ToArray();
        }
    }

    internal readonly struct Beat
    {
        internal readonly int Frame, Hold, Start;
        internal int End => Start + Hold;
        internal Beat(int frame, int hold, int start) { Frame = frame; Hold = hold; Start = start; }
    }

    internal static class ClipBook
    {
        internal const int Limit = 8, MaxText = 256 * 1024;
        const string Intro = "\n\n[resource]\nanimations = [{\n", Separator = "\n}, {\n", End = "\n}]\n";
        static readonly CultureInfo Culture = CultureInfo.InvariantCulture;

        internal static void Require(bool ok, string issue)
        {
            if (!ok) throw new InvalidDataException(issue);
        }

        internal static void Validate(int count, IReadOnlyList<Cut> cuts)
        {
            Require(count >= 1 && count <= 128 && cuts.Count >= 1 && cuts.Count <= Limit, "clips");
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cut in cuts)
            {
                Require(Regex.IsMatch(cut.Name, @"\A[a-z][a-z0-9_-]{0,23}\z"), "clipname");
                Require(names.Add(cut.Name), "duplicate");
                Require(cut.First >= 1 && cut.Last >= cut.First && cut.Last <= count, "range");
                Require(cut.Fps >= 1 && cut.Fps <= 30, "fps");
                Require(cut.Mode == "loop" || cut.Mode == "once" || cut.Mode == "pingpong", "order");
                Require(cut.Mode != "pingpong" || cut.Last - cut.First >= 2, "turn");
                Require(cut.Holds.Length == cut.Last - cut.First + 1 &&
                    cut.Holds.All(h => h >= 1 && h <= 16), "hold");
            }
        }

        internal static Cut Fresh(IEnumerable<Cut> cuts, int first, int last)
        {
            int number = 1;
            while (cuts.Any(c => c.Name == "clip_" + number.ToString(Culture))) number++;
            return new Cut("clip_" + number.ToString(Culture), first, last, 10, "loop",
                Enumerable.Repeat(1, last - first + 1).ToArray());
        }

        internal static Cut[] Demo() => new[]
        {
            new Cut("idle", 1, 6, 8, "loop", new[] {4, 2, 1, 2, 1, 3}),
            new Cut("stride", 7, 12, 12, "loop", new[] {1, 1, 1, 1, 1, 1}),
            new Cut("weld", 13, 18, 10, "pingpong", new[] {3, 1, 1, 2, 1, 2}),
            new Cut("liftoff", 19, 24, 9, "once", new[] {2, 2, 1, 1, 1, 4}),
        };

        // Only a sanitized ASCII stem and the hash of the unmodified sprite
        // name are used for matching links. Links are never opened as files.
        internal static string FileName(string name)
        {
            string stem = Regex.Replace(name, "[^A-Za-z0-9]+", "-").Trim('-').ToLowerInvariant();
            if (stem.Length > 28) stem = stem.Substring(0, 28).TrimEnd('-');
            if (stem.Length == 0) stem = "sprite";
            using var sha = SHA256.Create();
            var bytes = sha.ComputeHash(Encoding.UTF8.GetBytes(name));
            string suffix = string.Concat(bytes.Take(8).Select(b => b.ToString("x2", Culture)));
            return "af-" + stem + "-" + suffix + ".tres";
        }

        internal static string Resource(string[] names, IReadOnlyList<Cut> cuts)
        {
            Validate(names.Length, cuts);
            var links = names.Select((name, i) => "[ext_resource type=\"AtlasTexture\" path=\"" +
                FileName(name) + "\" id=\"" + (i + 1).ToString(Culture) + "_frame\"]");
            var blocks = cuts.Select(cut =>
            {
                var sequence = cut.Track().Select(beat => "{\"duration\": " + beat.Hold.ToString(Culture) +
                    ".0, \"texture\": ExtResource(\"" + beat.Frame.ToString(Culture) + "_frame\")}");
                return "\"frames\": [" + string.Join(",\n", sequence) + "],\n\"loop\": " +
                    (cut.Mode != "once" ? "true" : "false") + ",\n\"name\": &\"" + cut.Name +
                    "\",\n\"speed\": " + cut.Fps.ToString(Culture) + ".0";
            });
            return "[gd_resource type=\"SpriteFrames\" load_steps=" + (names.Length + 1).ToString(Culture) +
                " format=3]\n\n" + string.Join("\n", links) + Intro + string.Join(Separator, blocks) + End;
        }

        static string[] Split(string text, string divider) =>
            text.Split(new[] { divider }, StringSplitOptions.None);

        static Cut ReadBlock(string block)
        {
            const string frames = "\"frames\": [";
            var pair = Split(block, "],\n\"loop\": ");
            Require(pair.Length == 2 && pair[0].StartsWith(frames, StringComparison.Ordinal), "motion");
            var meta = Regex.Match(pair[1],
                "\\A(true|false),\n\"name\": &\"([a-z][a-z0-9_-]{0,23})\",\n\"speed\": ([0-9]{1,2})\\.0\\z");
            Require(meta.Success, "motion");
            var records = Split(pair[0].Substring(frames.Length), ",\n");
            Require(records.Length <= 256, "motion");
            var beats = records.Select(value =>
            {
                var match = Regex.Match(value,
                    "\\A\\{\"duration\": ([0-9]{1,2})\\.0, \"texture\": ExtResource\\(\"([0-9]{1,3})_frame\"\\)\\}\\z");
                Require(match.Success, "motion");
                return new Beat(int.Parse(match.Groups[2].Value, Culture),
                    int.Parse(match.Groups[1].Value, Culture), 0);
            }).ToArray();
            int first = beats[0].Frame, last = beats.Max(b => b.Frame), length = last - first + 1;
            return new Cut(meta.Groups[2].Value, first, last, int.Parse(meta.Groups[3].Value, Culture),
                meta.Groups[1].Value == "false" ? "once" : beats.Length > length ? "pingpong" : "loop",
                beats.Take(length).Select(b => b.Hold).ToArray());
        }

        // Accept only the exact, bounded SpriteFrames text we write. Rebuild all
        // declarations from the atlas and compare, including the return leg and
        // expected links. No Godot script or arbitrary resource is evaluated.
        internal static Cut[] Parse(string[] names, string source)
        {
            Require(source.Length <= MaxText, "motion");
            string text = source.Replace("\r\n", "\n");
            var parts = Split(text, Intro);
            Require(parts.Length == 2 && parts[1].EndsWith(End, StringComparison.Ordinal), "motion");
            var blocks = Split(parts[1].Substring(0, parts[1].Length - End.Length), Separator);
            Require(blocks.Length <= Limit, "motion");
            var cuts = blocks.Select(ReadBlock).ToArray();
            Require(Resource(names, cuts) == text, "motion");
            return cuts;
        }

        internal static string ReadText(string path, int limit)
        {
            using var input = File.OpenRead(path);
            Require(input.Length > 0 && input.Length <= limit, "size");
            using var reader = new StreamReader(input, new UTF8Encoding(false, true), false);
            return reader.ReadToEnd();
        }
    }

#if UNITY_EDITOR
    public static class AtlasForgeClips
    {
        // JsonUtility fills these fields from the existing atlas-forge/1 layout.
#pragma warning disable 0649
        [Serializable] sealed class Cell { public string name; public int x, y, w, h; }
        [Serializable] sealed class Layout
        {
            public string format;
            public int w, h, gap;
            public bool extrude;
            public Cell[] frames;
        }
#pragma warning restore 0649

        [MenuItem("Tools/Atlas Forge/Import clips...")]
        static void Choose()
        {
            var json = EditorUtility.OpenFilePanel("Choose atlas.json from an expanded clips ZIP", "", "json");
            if (string.IsNullOrEmpty(json)) return;
            try
            {
                var folder = Import(json);
                var controller = AssetDatabase.LoadMainAssetAtPath(folder + "/Clips.controller");
                Selection.activeObject = controller;
                EditorGUIUtility.PingObject(controller);
                Debug.Log("Atlas Forge created " + folder + ". Attach Clips.controller to an Animator beside a SpriteRenderer.");
            }
            catch (Exception problem)
            {
                EditorUtility.DisplayDialog("Atlas Forge",
                    "Could not import this clip set. Check the original PNG, JSON and motion.tres.\n\n" +
                    problem.Message, "OK");
            }
        }

        static void Check(bool success, string message)
        {
            if (!success) throw new InvalidDataException(message);
        }

        static void Validate(Layout sheet)
        {
            Check(sheet != null && sheet.format == "atlas-forge/1" && sheet.frames != null &&
                sheet.frames.Length > 0 && sheet.frames.Length <= 128 &&
                sheet.w > 0 && sheet.w <= 2048 && sheet.h > 0 && sheet.h <= 2048 &&
                sheet.gap >= 0 && sheet.gap <= 8, "Unexpected layout.");
            int gap = sheet.gap;
            var seen = new HashSet<string>(StringComparer.Ordinal);
            var areas = new List<RectInt>();
            foreach (var f in sheet.frames)
            {
                Check(f != null && !string.IsNullOrWhiteSpace(f.name) && f.name.Length <= 96 &&
                    !f.name.Any(c => c < 32 || c == '/' || c == '\\') && seen.Add(f.name),
                    "Missing or duplicate sprite name.");
                Check(f.w > 0 && f.h > 0 && f.x >= gap && f.y >= gap &&
                    f.x <= sheet.w - f.w - gap && f.y <= sheet.h - f.h - gap, "Cell outside atlas.");
                var area = new RectInt(f.x - gap, f.y - gap, f.w + 2 * gap, f.h + 2 * gap);
                Check(!areas.Any(a => a.Overlaps(area)), "Overlapping cells.");
                areas.Add(area);
            }
        }

        static byte[] ReadPng(string path, Layout layout)
        {
            using var input = File.OpenRead(path);
            Check(input.Length >= 24 && input.Length <= 18 * 1024 * 1024, "Unexpected PNG size.");
            using var reader = new BinaryReader(input);
            var data = reader.ReadBytes((int)input.Length);
            int Dimension(int i) => (data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3];
            Check(data.Length == input.Length &&
                data.Take(16).SequenceEqual(new byte[] {137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82}) &&
                Dimension(16) == layout.w && Dimension(20) == layout.h, "Layout and PNG dimensions differ.");
            var probe = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            try
            {
                Check(ImageConversion.LoadImage(probe, data, true) && probe.width == layout.w &&
                    probe.height == layout.h, "Could not decode PNG.");
            }
            finally { UnityEngine.Object.DestroyImmediate(probe); }
            return data;
        }

        // Import a snapshot into a new directory. Neither the source files nor an
        // earlier import are modified. No filenames are taken from the resource.
        public static string Import(string jsonPath)
        {
            var file = Path.GetFullPath(jsonPath);
            Check(Path.GetFileName(file).Equals("atlas.json", StringComparison.OrdinalIgnoreCase),
                "Select atlas.json.");
            var directory = Path.GetDirectoryName(file);
            var sheet = JsonUtility.FromJson<Layout>(ClipBook.ReadText(file, 131072));
            Validate(sheet);
            var cuts = ClipBook.Parse(sheet.frames.Select(f => f.name).ToArray(),
                ClipBook.ReadText(Path.Combine(directory, "motion.tres"), ClipBook.MaxText));
            var png = ReadPng(Path.Combine(directory, "atlas.png"), sheet);
            string next = AssetDatabase.GenerateUniqueAssetPath("Assets/Atlas Forge");
            string guid = AssetDatabase.CreateFolder("Assets", Path.GetFileName(next));
            string folder = AssetDatabase.GUIDToAssetPath(guid);
            Check(!string.IsNullOrEmpty(guid) && folder.StartsWith("Assets/", StringComparison.Ordinal) &&
                AssetDatabase.IsValidFolder(folder), "Could not create an output folder.");
            var sprites = Slice(folder + "/sheet.png", png, sheet);
            var statePath = folder + "/Clips.controller";
            var controller = AnimatorController.CreateAnimatorControllerAtPath(statePath);
            Check(controller != null, "Could not create Animator Controller.");
            foreach (var cut in cuts)
            {
                var animation = Animate(sprites, cut);
                string target = folder + "/af-" + cut.Name + ".anim";
                AssetDatabase.CreateAsset(animation, target);
                Check(AssetDatabase.GetAssetPath(animation) == target, "Could not save an AnimationClip.");
                var state = controller.AddMotion(animation);
                state.name = cut.Name;
                EditorUtility.SetDirty(state);
            }
            EditorUtility.SetDirty(controller);
            AssetDatabase.SaveAssetIfDirty(controller);
            return folder;
        }

        static Sprite[] Slice(string path, byte[] png, Layout sheet)
        {
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write))
                output.Write(png, 0, png.Length);
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport);
            var source = AssetImporter.GetAtPath(path) as TextureImporter;
            Check(source != null, "TextureImporter unavailable.");
            source.textureType = TextureImporterType.Sprite;
            source.spriteImportMode = SpriteImportMode.Multiple;
            source.spritePixelsPerUnit = 32;
            source.textureCompression = TextureImporterCompression.Uncompressed;
            source.filterMode = FilterMode.Point;
            source.npotScale = TextureImporterNPOTScale.None;
            source.wrapMode = TextureWrapMode.Clamp;
            source.mipmapEnabled = false;
            source.maxTextureSize = 2048;
            var settings = new TextureImporterSettings();
            source.ReadTextureSettings(settings);
            settings.spriteMeshType = SpriteMeshType.FullRect;
            source.SetTextureSettings(settings);

            var factory = new SpriteDataProviderFactories();
            factory.Init();
            var provider = factory.GetSpriteEditorDataProviderFromObject(source);
            Check(provider != null, "Install the Unity 2D Sprite package.");
            provider.InitSpriteEditorDataProvider();
            var rectangles = sheet.frames.Select((cell, index) => new SpriteRect
            {
                name = "frame-" + (index + 1).ToString("000", CultureInfo.InvariantCulture),
                spriteID = GUID.Generate(),
                // Atlas Forge and Godot use a top-left origin. Unity uses bottom-left.
                rect = new Rect(cell.x, sheet.h - cell.y - cell.h, cell.w, cell.h),
                alignment = SpriteAlignment.Center,
                pivot = new Vector2(.5f, .5f)
            }).ToArray();
            provider.SetSpriteRects(rectangles);
            var names = provider.GetDataProvider<ISpriteNameFileIdDataProvider>();
            names.SetNameFileIdPairs(rectangles.Select(r => new SpriteNameFileIdPair(r.name, r.spriteID)));
            provider.Apply();
            source.SaveAndReimport();
            var sprites = AssetDatabase.LoadAllAssetsAtPath(path).OfType<Sprite>().ToDictionary(s => s.name);
            Check(sprites.Count == rectangles.Length, "Not all sprites were imported.");
            return rectangles.Select(r => sprites[r.name]).ToArray();
        }

        static AnimationClip Animate(Sprite[] sprites, Cut cut)
        {
            var clip = new AnimationClip { name = cut.Name, frameRate = cut.Fps };
            var binding = EditorCurveBinding.PPtrCurve("", typeof(SpriteRenderer), "m_Sprite");
            var beats = cut.Track();
            var keys = beats.Select(b => new ObjectReferenceKeyframe
            {
                time = b.Start / (float)cut.Fps,
                value = sprites[b.Frame - 1]
            }).ToList();
            // The final sprite key contributes one sample. A long last hold must
            // also reach the final sample so the controller keeps its duration.
            var last = beats[beats.Length - 1];
            if (last.Hold > 1)
                keys.Add(new ObjectReferenceKeyframe
                    { time = (last.End - 1) / (float)cut.Fps, value = sprites[last.Frame - 1] });
            AnimationUtility.SetObjectReferenceCurve(clip, binding, keys.ToArray());
            var options = AnimationUtility.GetAnimationClipSettings(clip);
            options.loopTime = cut.Mode != "once";
            options.startTime = 0;
            options.stopTime = last.End / (float)cut.Fps;
            AnimationUtility.SetAnimationClipSettings(clip, options);
            return clip;
        }
    }
#endif
}
