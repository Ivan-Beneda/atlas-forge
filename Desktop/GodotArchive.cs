using System.Drawing.Imaging;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AtlasForge;

internal static class GodotArchive
{
    // Do not turn user input into a resource declaration or a path. Derive the
    // suffix from the original name so moving a frame cannot rename its file.
    internal static string FileName(string name)
    {
        string stem = Regex.Replace(name, "[^A-Za-z0-9]+", "-").Trim('-').ToLowerInvariant();
        if (stem.Length > 28) stem = stem[..28].TrimEnd('-');
        if (stem.Length == 0) stem = "sprite";
        string suffix = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(name)))[..16];
        return $"af-{stem}-{suffix}.tres";
    }

    internal static string Resource(Frame frame)
    {
        string box = FormattableString.Invariant($"Rect2({frame.X}, {frame.Y}, {frame.W}, {frame.H})");
        return "[gd_resource type=\"AtlasTexture\" load_steps=2 format=3]\n\n" +
            "[ext_resource type=\"Texture2D\" path=\"atlas.png\" id=\"1_sheet\"]\n\n" +
            "[resource]\natlas = ExtResource(\"1_sheet\")\n" +
            $"region = {box}\nfilter_clip = true\n";
    }

    internal static byte[] Build(Sheet layout, Bitmap bitmap, Motion? motion = null)
    {
        Packing.ValidateSheet(layout, bitmap);
        using var buffer = new MemoryStream();
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var zip = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Add(string name, byte[] bytes)
            {
                Packing.Require(paths.Add(name), "Two resource names coincide. Rename a sprite.");
                using var output = zip.CreateEntry(name, CompressionLevel.NoCompression).Open();
                output.Write(bytes);
            }

            using var png = new MemoryStream();
            bitmap.Save(png, ImageFormat.Png);
            Add("atlas.png", png.ToArray());
            Add("atlas.json", JsonSerializer.SerializeToUtf8Bytes(layout, Packing.Json));
            foreach (var frame in layout.Frames)
                Add(FileName(frame.Name), Encoding.UTF8.GetBytes(Resource(frame)));
            if (motion != null) Add("motion.tres", Encoding.UTF8.GetBytes(motion.Resource(layout)));
        }
        return buffer.ToArray();
    }

    internal static void Save(string path, Sheet layout, Bitmap bitmap, Motion? motion = null)
    {
        Packing.Require(string.Equals(Path.GetExtension(path), ".zip", StringComparison.OrdinalIgnoreCase),
            "Use a new ZIP filename.");
        var bytes = Build(layout, bitmap, motion);
        using var dest = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        dest.Write(bytes);
    }

    internal static void ConvertPair(string json, string png, string target)
    {
        using var image = Packing.LoadPng(png);
        Save(target, Packing.ReadLayout(json), image.Image);
    }
}
