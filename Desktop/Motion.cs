using System.Globalization;
using System.Text;

namespace AtlasForge;

internal sealed record Motion(int Fps, bool PingPong)
{
    internal static Sheet Grid(int width, int height, int columns, int rows)
    {
        Packing.Require(width is >= 1 and <= Packing.Limit && height is >= 1 and <= Packing.Limit,
            "The maximum image size is 2048 × 2048 pixels.");
        Packing.Require(columns is >= 1 and <= Packing.Count && rows is >= 1 and <= Packing.Count &&
            columns * rows is >= 2 and <= Packing.Count, "Choose 2 to 128 cells.");
        Packing.Require(width % columns == 0 && height % rows == 0,
            "Columns and rows must divide the image width and height evenly.");
        int w = width / columns, h = height / rows;
        var frames = Enumerable.Range(0, columns * rows).Select(i =>
            new Frame("frame-" + (i + 1).ToString("000", CultureInfo.InvariantCulture),
                i % columns * w, i / columns * h, w, h)).ToList();
        return new Sheet(Packing.Format, width, height, 0, false, frames);
    }

    internal int[] Cycle(int count)
    {
        Packing.Require(Fps is >= 1 and <= 30, "Choose 1 to 30 FPS.");
        Packing.Require(count is >= 2 and <= Packing.Count, "Choose 2 to 128 cells.");
        var order = Enumerable.Range(0, count);
        return (PingPong ? order.Concat(Enumerable.Range(1, count - 2).Reverse()) : order).ToArray();
    }

    internal string Resource(Sheet sheet)
    {
        var order = Cycle(sheet.Frames.Count);
        var text = new StringBuilder();
        text.Append("[gd_resource type=\"SpriteFrames\" load_steps=").Append(sheet.Frames.Count + 1)
            .Append(" format=3]\n\n");
        for (int i = 0; i < sheet.Frames.Count; i++)
            text.Append("[ext_resource type=\"AtlasTexture\" path=\"")
                .Append(GodotArchive.FileName(sheet.Frames[i].Name))
                .Append("\" id=\"").Append(i + 1).Append("_frame\"]\n");

        text.Append("\n[resource]\nanimations = [{\n\"frames\": [");
        text.AppendJoin(",\n", order.Select(i =>
            FormattableString.Invariant($"{{\"duration\": 1.0, \"texture\": ExtResource(\"{i + 1}_frame\")}}")));
        text.Append("],\n\"loop\": true,\n\"name\": &\"default\",\n\"speed\": ").Append(Fps).Append(".0\n}]\n");
        return text.ToString();
    }

    internal static void ConvertStrip(string file, string columns, string rows, string fps, string order, string target)
    {
        using var source = Packing.LoadPng(file);
        static int Number(string s) => int.Parse(s, NumberStyles.None, CultureInfo.InvariantCulture);
        var sheet = Grid(source.W, source.H, Number(columns), Number(rows));
        Packing.Require(order is "pingpong" or "forward", "Use pingpong or forward.");
        GodotArchive.Save(target, sheet, source.Image, new Motion(Number(fps), order == "pingpong"));
    }
}
