# From a sprite sheet to Godot 4

For multiple named clips, frame holds and Unity import, see [the clip editor guide](clips.md). The single-animation workflow here still writes the same `default` animation.

## Import a set

1. Open [Atlas Forge](https://ivan-beneda.vezen.chatgpt.site/?p=atlas-forge&lang=en) or start the [Windows build](https://github.com/Ivan-Beneda/atlas-forge/releases/latest). Click the heart, set padding to three and enable edge extrusion. The selected frame stays the same size.
2. Choose **Godot 4 · ZIP** in the browser or **Godot ZIP** in Windows. Extract the entire archive into a new subfolder of a Godot 4 project. The Godot editor imports the PNG. Wait for that import to finish.
3. Add a `Sprite2D` node. Drag the file starting with `af-sun-heart-` and ending in `.tres` from the FileSystem dock into the node’s **Texture** field. Only the heart should appear. Use nearest-neighbour filtering on the node if the pixel artwork looks blurry when enlarged.
4. Try another texture. The `.tres` files share a single `atlas.png`. Each uses an [AtlasTexture](https://docs.godotengine.org/en/stable/classes/class_atlastexture.html) with the exact source rectangle and `filter_clip` enabled. The border is outside the visible region.

The bundle is a set of assets. It contains no executable scripts or project settings. Keep the texture files with the PNG. Move imported resources through Godot’s FileSystem dock so the editor can update references. Preserve `atlas.json` if you want to open the layout again in Atlas Forge.

## Slovensky

1. V [editore](https://ivan-beneda.vezen.chatgpt.site/?p=atlas-forge) klikni na srdce, nastav okraj na 3 pixely a zapni **Predĺžiť okraj**.
2. Na webe vyber **Godot 4 · ZIP**, vo Windows **Godot ZIP**. Rozbaľ celý archív do nového podpriečinka projektu v Godote 4. Počkaj na dokončenie importu obrázka.
3. Do scény pridaj uzol `Sprite2D`. V paneli FileSystem nájdi súbor `af-sun-heart-….tres` a presuň ho do poľa **Texture**. Uvidíš iba srdce bez susedných obrázkov a okrajov. Pri zväčšení pixelovej grafiky skús filtrovanie **Nearest**.
4. Jednotlivé súbory používajú spoločný obrázok `atlas.png`. Ak chceš rozloženie znovu upraviť, otvor v Atlas Forge aj zodpovedajúci súbor `atlas.json`. Vo webovej verzii označ oba súbory naraz.

## Play an animation

1. Open **Animation**. Preview the eight-cell moth, or load a PNG grid without margins. A strip of square cells is detected by aspect ratio. For a different shape, set the exact number of columns and rows. The sheet must divide evenly into 2–128 cells, with no partial row. The first cell is top left.
2. Select 1–30 FPS. Use the frame buttons or scrub across a cycle. Ping-pong adds the returning middle frames and displays both endpoints once per loop. For three cells the order is 1, 2, 3, 2. Playback resumes on frame 1.
3. Save **Godot SpriteFrames**. Extract the complete ZIP into a new subdirectory of your project. On [AnimatedSprite2D](https://docs.godotengine.org/en/stable/classes/class_animatedsprite2d.html), set **Sprite Frames** to `motion.tres`. Play `default`. The [SpriteFrames](https://docs.godotengine.org/en/stable/classes/class_spriteframes.html) clip reuses the same AtlasTextures on its return pass. You can edit timings in [Godot’s animation panel](https://docs.godotengine.org/en/stable/tutorials/2d/2d_sprite_animation.html).
4. Keep the original strip, row and column counts and FPS for future edits. Reopening `atlas.json` in the packer recovers the cells only. Use a static PNG strip, since an animated PNG may decode as a single still.

![Native Windows animation dialog](motion-desktop.webp)

### Animácia pre Godot

V [strižni](https://ivan-beneda.vezen.chatgpt.site/play/atlas-forge/?lang=sk&mode=animation) otvor pás PNG s obrázkami vedľa seba alebo pravidelnú mriežku bez okrajov. Zadaj počet stĺpcov a riadkov. Priebeh skontroluješ šípkami. Pri voľbe **Tam a späť** sa krajná snímka zobrazí iba raz. Rýchlosť je v snímkach za sekundu.

Rozbaľ celý ZIP do samostatného priečinka projektu. Na uzle `AnimatedSprite2D` priraď súbor `motion.tres` do poľa **Sprite Frames** a spusti animáciu `default`. V [Pixel Forge](https://ivan-beneda.vezen.chatgpt.site/?p=pixels) vyexportuj pás PNG s aspoň dvoma snímkami. Na webe vyber pás, nie animovaný súbor APNG.

## Repeatable paths and pixels

The filenames are derived from the exact UTF-8 sprite name. The prefix contains up to 28 ASCII letters, numbers and dashes. The suffix is the first 16 hexadecimal digits of SHA-256. A name keeps its path when the layout changes. Changing case, spelling or Unicode normalisation can change that path. The exporter rejects collisions. A frame index cannot give this stability when new images are added.

Only validated integers enter the [text resources](https://docs.godotengine.org/en/stable/tutorials/scripting/resources.html). The source name stays in the JSON file. The editor never writes input paths or arbitrary text into a Godot declaration. Re-export into a new folder and compare files before replacing assets used in a game.

PNG stores colour and opacity separately. A [canvas](https://html.spec.whatwg.org/multipage/canvas.html#premultiplied-alpha-and-the-2d-rendering-context) can lose colour precision as it prepares the on-screen preview. The [web encoder](../src/rgba.ts) keeps a separate straight RGBA byte buffer. The [C# implementation](../Desktop/Packing.cs) copies scanlines from 32-bit ARGB bitmaps. Both duplicate the nearest pixel unchanged when extending an edge.

For exact RGBA interchange, use ordinary 8-bit, non-interlaced RGBA PNGs without ICC profiles or animation and a current browser with Compression Streams. Other input types use the platform decoder. Colour profiles, palette conversion, fully transparent RGB and higher bit depths may then be treated differently. Profile and text chunks are not carried through the new PNG. The bitmap contents inside a game can also change with its [texture import settings](https://docs.godotengine.org/en/stable/tutorials/assets_pipeline/importing_images.html).

## Run the checks

Use Node.js 24+ for the web tests, .NET 11 on Windows for the desktop tests and Python 3.11+ with a Godot 4 console executable for the final import. See [the build steps](../README.md#windows-version) first. Use a fresh directory for each run.

```powershell
npm test
./dist-win/AtlasForge.exe --verify verify-01 | Out-Null
Get-Content verify-01/result.txt
./dist-win/AtlasForge.exe --godot verify-01/1-True/atlas.json verify-01/1-True/atlas.png desktop.zip | Out-Null
python tests/check_godot.py --engine godot --project test-game-01 desktop.zip atlas-godot.zip
```

In this example, `atlas-godot.zip` is the sample export from the web editor. Provide one or more files generated by this tool. The [Python check](../tests/check_godot.py) creates a fresh test project and checks archive entries and exact declaration contents. The [engine check](../tests/check.gd) loads each texture, checks the shared image path, assigns it to a Sprite2D and compares the cropped image with its source. It checks every alpha value and compares colour where alpha is nonzero. The editor tests also compare RGB under zero alpha before Godot imports the PNG.

## Checks on 13 December 2026

- The Windows verification suite passed 34,975 checks. Fifteen Node tests cover layout, malformed input, all five [PNG row filters](https://www.w3.org/TR/png-3/), transparency, resource naming and ZIP structure.
- Eight combinations of padding and power-of-two sizing for the 24 sample sprites matched across Windows and Edge. The pixel bytes, coordinates and all 192 corresponding text resources agreed.
- A separate 128-image set included partial transparency, invisible RGB, non-ASCII names and several sizes. The first comparison found RGB differences of up to two levels in partly transparent pixels and lost invisible colour. After separating the preview and copying raw pixels, all four channels matched on both platforms. Reopening the Windows pair on the web preserved the same bytes.
- Godot 4.7.2 loaded 888 texture resources from 24 archives. The run covered 107,343 pixels across repeated layouts, command-line exports, unusual names and the 128-sprite case. These are counts of checks across exports.
## Checks on 18 December 2026

- The self-contained 1.2.0 executable passed 35,369 assertions after unpacking. The 18 Node tests include malformed grids, reversible playback for all sizes from 2 to 128, and a 131-entry ZIP. Eight ordinary packing layouts were compared again with the browser.
- For the moth, a two-row grid and a real eight-frame Pixel Forge strip, web and Windows produced equal decoded RGBA, matching coordinates and 27 byte-identical text resources in total. The CLI refused invalid timing, non-divisible input and an existing destination.
- Godot 4.7.2 imported eight archives and checked 200 texture references, 47,233 pixels and 326 animation steps, including a 128-cell ping-pong clip. The checker validates the exact declarations before loading, then tests playback state, animation speed, frame duration and resource identity on an AnimatedSprite2D.
- The [Edge test](../tests/animation.cjs) exercises both modes, two languages and nine viewport widths, including 320 px. Run it with Playwright available to Node, the local server running and a fresh `QA_OUT` directory. Set `PIXEL_STRIP` to an eight-frame 128 × 16 PNG to include the cross-tool round trip.

```powershell
./dist-win/AtlasForge.exe --animation strip.png 8 1 6 pingpong test-clip.zip | Out-Null
node tests/animation.cjs
python tests/check_godot.py --engine godot --project test-game-02 test-clip.zip motion-output/moth-web.zip motion-output/grid-web.zip
```
