# Atlas Forge

Pack transparent sprites and time named animations on one shared sheet. The browser and Windows editors exchange the same files locally. Godot reads the exported textures and clips directly. An optional Unity editor tool builds the sprites, clips and controller.

[Open the demo](https://ivan-beneda.vezen.chatgpt.site/?p=atlas-forge&lang=en) · [Slovenská verzia](https://ivan-beneda.vezen.chatgpt.site/?p=atlas-forge) · [Portfolio source](https://github.com/Ivan-Beneda/portfolio)

![Sprite sheet packing and extraction for desktop and web](docs/preview.webp)

## Edit a set of clips

In **Clips**, select the welding action and step through its return pass. Change frame 16 to three ticks. Both visits now last 300 ms at 10 FPS. Switch to the single-play liftoff to check its final pose. The four animations use only 24 source frames.

![Rivet on the exposure strip with the source, preview and four animation ranges](docs/clips.webp)

* Start from a PNG, send an existing packed sheet with **Animate**, or transfer a strip with **Edit clips**. Filtering the source list never changes the exported sheet.
* Export a ZIP and keep the original files together. Reopen by selecting `atlas.png`, `atlas.json` and `motion.tres` together. The ZIP contains only data.
* Follow the [English and Slovak guide](docs/clips.md) for Godot 4 and Unity 6. The [editor integration](Unity/Editor/AtlasForgeClips.cs) is a separate, inspectable C# file. The [engine checks](docs/verification.md) describe the actual tests and limitations.

## Animate a strip

Open [Animation](https://ivan-beneda.vezen.chatgpt.site/play/atlas-forge/?lang=en&mode=animation). Step through the lantern moth with the arrow keys, change speed or try ping-pong. A complete return journey for eight frames contains fourteen steps. Drop in a PNG strip from [Pixel Forge](https://ivan-beneda.vezen.chatgpt.site/?p=pixels&lang=en) or enter the dimensions of your own regular grid. **Godot 4 · SpriteFrames** supplies a ready-to-play `motion.tres` clip for AnimatedSprite2D.

![Lantern moth and the eight source frames](docs/animation.webp)

See [the playback rules, Slovak guide and Godot checks](docs/godot.md#play-an-animation). The [C# dialog](Desktop/MotionDialog.cs) works offline. A separate [TypeScript module](src/motion.ts) implements the same frame and naming rules in the browser.

## Pack a set

1. Use the 24 miniature pixel drawings, or clear the sample set and drop your own PNG files.
2. Select a sprite in the source list or click its frame. Adjust padding and toggle texture extrusion. Switch off power-of-two sizing to trade predictable dimensions for a closer fit.
3. Save both **atlas.png** and **atlas.json**. In the web version choose both files together with **Open atlas**. In Windows select the JSON followed by its PNG. A selected sprite can be extracted individually.
4. Choose **Godot 4 · ZIP** in the browser or **Godot ZIP** on Windows. Extract the ZIP into a new folder inside a Godot 4 project, then drag a texture into a Sprite2D. See [the English and Slovak guide, CLI and verification results](docs/godot.md).

## How it works

The [C# implementation](Desktop/Packing.cs) and [browser implementation](src/pack.ts) order by longest side, then area, then ordinal name. Each tests candidate bin widths using a maximal-rectangles heuristic. A placement splits every intersecting free rectangle and prunes contained regions. The winning layout minimises allocated area, breaking ties in favour of a square and then landscape orientation. No rotation or trimming is applied.

Each frame has a unique name and integer x, y, w and h measured from the top left. The gap surrounds every frame. When extrusion is enabled the nearest edge pixel fills that gap. The overlay and checkerboard are excluded from PNG exports.

The [24 sample sprites](src/examples.json) use a shared indexed palette. Windows verification exercises eight layouts, compares extracted RGBA values, checks malformed data and creates a preview. The browser test suite exercises placement and parsing on synthetic inputs.

## Run locally

Use Node.js 24 or newer. From the repository root run

```sh
npm ci
npm run check
npm test
npm start
```

Open [English](http://127.0.0.1:4173/) or [Slovak](http://127.0.0.1:4173/?lang=sk). Set `PORT` to choose another local port. Run `npm run build` for the static client in `dist/`.

## Windows version

[Download the Windows x64 ZIP](https://github.com/Ivan-Beneda/atlas-forge/releases/latest) and read [DESKTOP.txt](DESKTOP.txt). The WinForms build is self-contained and unsigned. To build it yourself use the .NET 11 SDK on Windows.

```powershell
dotnet publish Desktop/AtlasForge.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o dist-win
./dist-win/AtlasForge.exe --verify new-test-directory | Out-Null
Get-Content new-test-directory/result.txt
```

Open the native clip desk directly with `AtlasForge.exe --clips` or `AtlasForge.exe --clips-sk`. Export the example with `AtlasForge.exe --clips-demo rivet.zip`. See [multi-clip commands](docs/clips.md#command-line) for batch processing.

To turn eight horizontal cells into an animation, run `AtlasForge.exe --animation strip.png 8 1 6 forward walk.zip`. Arguments after the PNG are columns, rows, FPS, `forward` or `pingpong`, and the new ZIP path.

To convert an existing pair without changing its layout, run `AtlasForge.exe --godot atlas.json atlas.png atlas-godot.zip`. Choose a new ZIP filename. A previous export will be left intact.

The packing CLI accepts `--sample directory` and `--pack directory hero.png rock.png`. It uses one pixel of padding and power-of-two dimensions. Choose a new output directory. Status 0 means success, 1 means the operation failed and 2 means the arguments were invalid.

![Native C# editor](docs/windows.webp)

## Scope

Up to 128 distinct PNG names, 18 MiB per file, 2048 px per axis and 2048² combined source pixels. The packer is a heuristic and can reject a set that would fit with a different arrangement. For exact colour interchange, use non-interlaced RGBA8 PNGs without an embedded ICC profile or animation. See the [PNG and engine limits](docs/godot.md#repeatable-paths-and-pixels). The editor keeps its working set in memory. Save a PNG and JSON pair for packing or a clip ZIP for animation before leaving.

Part of Ivan Beneda’s December 2026 portfolio, developed with AI assistance.
