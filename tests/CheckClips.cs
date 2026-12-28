// Editor-only smoke test in a disposable, offline 2D project.
// Import the canonical Rivet example, then sample each tick on a SpriteRenderer.
#if UNITY_EDITOR
using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using AtlasForge.Exchange;

public static class CheckClips
{
    static void Check(bool success, string issue)
    {
        if (!success) throw new InvalidDataException("AF_PROOF FAILURE " + issue);
    }

    static string Parameter(string key)
    {
        var argv = Environment.GetCommandLineArgs();
        int i = Array.IndexOf(argv, key);
        Check(i >= 0 && i < argv.Length - 1, "Missing " + key);
        return argv[i + 1];
    }

    public static void Read()
    {
        string json = Parameter("-afjson");
        var first = AtlasForgeClips.Import(json);
        var saved = File.ReadAllBytes(first + "/Clips.controller");
        var second = AtlasForgeClips.Import(json);
        Check(first != second && saved.SequenceEqual(File.ReadAllBytes(first + "/Clips.controller")),
            "Reimport overwrote previous files");
        Inspect(first);
        Inspect(second);
    }

    // Check existing default clips, irregular rectangles, an edited fifth
    // animation, and rejection before a malformed input can create any assets.
    public static void Extended()
    {
        void Test(string key, string name, int count, int states, int fps, int[] expected, Rect first, Rect last)
        {
            var folder = AtlasForgeClips.Import(Parameter(key));
            var sprites = AssetDatabase.LoadAllAssetsAtPath(folder + "/sheet.png")
                .OfType<Sprite>().OrderBy(v => v.name).ToArray();
            Check(sprites.Length == count && sprites.First().rect == first && sprites.Last().rect == last,
                name + " corners");
            var controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(folder + "/Clips.controller");
            var clip = AssetDatabase.LoadAssetAtPath<AnimationClip>(folder + "/af-" + name + ".anim");
            Check(controller.layers[0].stateMachine.states.Length == states && clip.isLooping &&
                clip.frameRate == fps && Math.Abs(clip.length * fps - expected.Length) < .001f, name + " timing");
            var target = new GameObject("AF extra");
            try
            {
                var renderer = target.AddComponent<SpriteRenderer>();
                var animator = target.AddComponent<Animator>();
                animator.runtimeAnimatorController = controller;
                animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                animator.Rebind();
                for (int i = 0; i < expected.Length; i++)
                {
                    animator.Play("Base Layer." + name, 0, (i + .25f) / expected.Length);
                    animator.Update(0f);
                    Check(renderer.sprite == sprites[expected[i] - 1], name + " tick " + i);
                }
                Debug.Log("AF_PROOF PASS " + name + " " + count + " sprites " + expected.Length + " sampled ticks");
            }
            finally { UnityEngine.Object.DestroyImmediate(target); }
        }
        Test("-afmoth", "default", 8, 1, 10, Enumerable.Range(1, 8).ToArray(),
            new Rect(0,0,36,32), new Rect(252,0,36,32));
        Test("-afpack", "clip_1", 24, 1, 10, Enumerable.Range(1, 24).ToArray(),
            new Rect(1,48,16,15), new Rect(32,8,12,12));
        Test("-afmodified", "repair", 24, 5, 15, new[] {15,15,15,15,15,16,17,16},
            new Rect(0,192,64,64), new Rect(320,0,64,64));
        var folders = AssetDatabase.GetSubFolders("Assets").OrderBy(s => s).ToArray();
        bool refused = false;
        try { AtlasForgeClips.Import(Parameter("-afbroken")); }
        catch (InvalidDataException) { refused = true; }
        Check(refused && folders.SequenceEqual(AssetDatabase.GetSubFolders("Assets").OrderBy(s => s)),
            "Rejected motion must leave Assets untouched");
        Debug.Log("AF_PROOF PASS mixed motion rejected with no new folder");
    }

    // Run in a second Unity process to test asset persistence across reloads.
    public static void Reload()
    {
        Inspect(Parameter("-affolder"));
    }

    static void Inspect(string folder)
    {
        var controller = AssetDatabase.LoadAssetAtPath<AnimatorController>(folder + "/Clips.controller");
        Check(controller != null && controller.layers.Length == 1, "Controller");
        var machine = controller.layers[0].stateMachine;
        var states = machine.states;
        Check(states.Length == 4 && machine.defaultState.name == "idle", "Initial state");
        string path = folder + "/sheet.png";
        var texture = AssetImporter.GetAtPath(path) as TextureImporter;
        Check(texture.spriteImportMode == SpriteImportMode.Multiple && texture.filterMode == FilterMode.Point &&
            !texture.mipmapEnabled && texture.textureCompression == TextureImporterCompression.Uncompressed &&
            texture.spritePixelsPerUnit == 32, "Texture settings");
        var sprites = AssetDatabase.LoadAllAssetsAtPath(path).OfType<Sprite>().OrderBy(s => s.name).ToArray();
        Check(sprites.Length == 24, "Slices");
        for (int i = 0; i < sprites.Length; i++)
        {
            var sprite = sprites[i];
            Check(sprite.name == "frame-" + (i + 1).ToString("000") &&
                sprite.rect == new Rect(64 * (i % 6), 192 - 64 * (i / 6), 64, 64) &&
                sprite.pivot == new Vector2(32, 32) && sprite.vertices.Length == 4, "Slice " + i);
        }
        var target = new GameObject("AF test");
        try
        {
            int samples = 0;
            var renderer = target.AddComponent<SpriteRenderer>();
            var animator = target.AddComponent<Animator>();
            animator.runtimeAnimatorController = controller;
            animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
            animator.Rebind();
            animator.Update(0f);
            void Test(string name, bool loop, int fps, params int[] expected)
            {
                var clip = AssetDatabase.LoadAssetAtPath<AnimationClip>(folder + "/af-" + name + ".anim");
                Check(clip != null && states.Single(s => s.state.name == name).state.motion == clip, name + " state");
                Check(clip.isLooping == loop && clip.frameRate == fps, name + " loop or rate");
                Check(Math.Abs(clip.length * fps - expected.Length) < .001f,
                    name + " duration " + clip.length + " x " + fps + " expected " + expected.Length);
                var bindings = AnimationUtility.GetObjectReferenceCurveBindings(clip);
                Check(bindings.Length == 1 && bindings[0].type == typeof(SpriteRenderer) &&
                    bindings[0].propertyName == "m_Sprite" && bindings[0].path == "", name + " target");
                for (int i = 0; i < expected.Length; i++)
                {
                    renderer.sprite = null;
                    clip.SampleAnimation(target, (i + .25f) / fps);
                    Check(renderer.sprite == sprites[expected[i] - 1], name + " sample " + i);
                    renderer.sprite = null;
                    animator.Play("Base Layer." + name, 0, (i + .25f) / expected.Length);
                    animator.Update(0f);
                    Check(renderer.sprite == sprites[expected[i] - 1], name + " animator sample " + i);
                    samples++;
                }
            }
            Test("idle", true, 8, 1,1,1,1,2,2,3,4,4,5,6,6,6);
            Test("stride", true, 12, 7,8,9,10,11,12);
            Test("weld", true, 10, 13,13,13,14,15,16,16,17,18,18,17,16,16,15,14);
            Test("liftoff", false, 9, 19,19,20,20,21,22,23,24,24,24,24);
            Debug.Log("AF_PROOF PASS " + Application.unityVersion + " " + folder + " 24 slices 4 clips " +
                samples + " ticks checked through both SampleAnimation and Animator");
        }
        finally { UnityEngine.Object.DestroyImmediate(target); }
    }
}
#endif
