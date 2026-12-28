# One sheet, several actions

[Slovensky](#slovensky) · [Verification](verification.md) · [Single animation guide](godot.md#play-an-animation)

In the browser select **Clips**. On Windows choose **Clips…** or run `AtlasForge.exe --clips`. Rivet, a small repair robot, opens on the contact frame of a welding pass. Use the timeline to inspect the sparks one frame at a time.

![Rivet in the native Windows clip editor](clips-windows.webp)

| Clip | Source frames | Rate | Playback | Length |
| --- | --- | --- | --- | --- |
| idle | 1–6 | 8 FPS | Loop | 13 ticks |
| stride | 7–12 | 12 FPS | Loop | 6 ticks |
| weld | 13–18 | 10 FPS | Ping-pong | 15 ticks |
| liftoff | 19–24 | 9 FPS | Once | 11 ticks |

The return pass of `weld` traverses 17, 16, 15 and 14. Frames 13 and 18 appear once in the cycle. Set the hold on 16 to 3. Each appearance gains a tick and the whole clip grows from 1.50 s to 1.70 s. The launch uses a four-tick hold on its final pose.

## Author a set

1. **Open files** accepts one PNG, or the PNG and JSON files of a packed Atlas Forge sheet. A strip of square cells can be inferred from its dimensions. For a different grid, enter its columns and rows, then use the scissors or **Slice**. Slicing starts one fresh clip across the whole grid.
2. Use **Animate** in the browser packer, **From atlas** in the Windows clip desk or **Edit clips** in Animation to transfer a snapshot. A packed atlas follows the order of its JSON frames, which can differ from alphabetical order. A filtered source list still transfers the complete sheet. A strip keeps its rate, direction and playhead.
3. Pick a source cell to find a clip using it. In a shared range the current clip takes precedence. **Shift + click** moves the nearer boundary. **+** creates a clip on the first unused run of frames or reuses the current range if the sheet is already covered. Clips may overlap.
4. Type a unique name. Use 1–24 lowercase ASCII characters, starting with a letter. Digits, `_` and `-` are allowed after it. **In** and **Out** are one-based and inclusive. A loop or a single play may contain a single pose. Ping-pong needs at least three source frames.
5. The rate is 1–30 FPS. Each pose can hold for 1–16 ticks. Seconds per appearance equal the hold divided by the rate. Adjacent poses share the same center during playback. Onion skin reveals the preceding and following poses at lower opacity.
6. **Export clips** creates one ZIP. Keep an unmodified copy. To resume, expand it and select `atlas.png`, `atlas.json` and `motion.tres` together. The original `default` animation from the earlier strip editor also reopens this way. Do this before editing resources in an engine.

Use arrow keys to step, **Home** or **End** to jump, **O** for onion skin and **B** for the background. Press **Space** outside text fields and buttons to toggle playback. **Ctrl + Z** and **Ctrl + Y** undo and redo edits outside the fields. On the web **Ctrl + Shift + Z** also redoes an edit. On the phone, drag the timeline sideways and tap a pose. Hold controls affect that source frame on both passes of its clip.

The desk keeps at most 40 changes and two source images in memory. Closing it clears that history. A ZIP saves animation data. Previews, checkerboards, overlays, playhead and undo history stay out of exported files. The app creates no account or project database.

## Godot 4

1. Extract the entire ZIP into an empty folder in the project. Let Godot import the PNG.
2. Create an AnimatedSprite2D and assign `motion.tres` to **Sprite Frames**. Choose the animation by name. Set the canvas texture filter to Nearest for sharp pixels.
3. Use `play("stride")` or `play("liftoff")` on that node. The former loops. The latter finishes on its final frame. Each texture points to a source region in the same atlas.

The ZIP contains the original `atlas-forge/1` coordinates, one PNG, one AtlasTexture per source and one SpriteFrames resource. Relative paths keep the resources together. No script is present. Editing or rewriting the text resources in another tool can change their canonical spelling. Keep the original ZIP to continue editing in Atlas Forge.

## Unity 6

1. Expand the **animation ZIP outside Assets**. In the Unity project confirm **2D Sprite** is installed.
2. Inspect [AtlasForgeClips.cs](../Unity/Editor/AtlasForgeClips.cs). Copy this one file to `Assets/Editor`. The Windows application package supplies it in `Unity/Editor`. On the web the **Unity 6 · Editor** button opens instructions and a separate source download.
3. After compilation use **Tools → Atlas Forge → Import clips**. Select the extracted `atlas.json`. The tool reads only the adjacent `atlas.png` and `motion.tres` and validates the expected references. Every import creates a fresh folder under `Assets`.
4. Add a SpriteRenderer and an Animator to the same GameObject. Assign the generated `Clips.controller`. Its first animation is the default state. Trigger another state with `animator.Play("Base Layer.weld", 0, 0f)` or add transitions for your game.

The importer creates a point-filtered, uncompressed texture at 32 pixels per unit. It turns upper-left coordinates into Unity rectangles using `bottom = sheetHeight - y - height`. Slices use a center pivot and Full Rect geometry. The sprite names follow frame numbers. The clip names are animator states. Animation curves target `SpriteRenderer.m_Sprite` at the root. A long final hold receives a key on its last sample. The tool does not generate gameplay logic, transitions or a character prefab. Imported assets are independent snapshots. Project-specific import presets can override defaults.

## Command line

The Windows executable accepts these examples in separate fresh output paths.

```powershell
AtlasForge.exe --clips-demo rivet.zip
AtlasForge.exe --clips strip.png 8 1 clips.zip idle:1:4:8:loop:3,2,2,1 jump:5:8:12:once
AtlasForge.exe --reopen-clips atlas.png atlas.json motion.tres copy.zip
AtlasForge.exe --clips-sk
```

After the PNG, provide columns, rows, a new output ZIP path and one to eight clip arguments. Each argument uses `name:first:last:fps:mode[:holds]`. Modes are `loop`, `once` and `pingpong`. Supply one comma-separated hold per source frame or omit holds for single ticks. Existing ZIP files are preserved. In PowerShell, use `Start-Process -Wait -PassThru` to inspect the status of the GUI executable. The [desktop notes](../DESKTOP.txt) also cover the original commands.

## Slovensky

Na webe otvor **Klipy**. Vo Windows klikni na **Clips…** a potom na **SK**. Môžeš spustiť aj `AtlasForge.exe --clips-sk`. Slovenčina vo Windows patrí tomuto oknu. Pôvodný balič a jednoduchá animácia používajú angličtinu.

1. V ukážke Rivet vyber **weld** a snímku 16. Pri 10 FPS zmeň trvanie z dvoch taktov na tri. Zváranie trvá 1,70 sekundy. Snímka sa totiž zobrazí cestou tam aj späť. **liftoff** sa prehrá raz a zostane na poslednej polohe.
2. Otvor PNG alebo dvojicu PNG a JSON. Vlastnú mriežku nastav zadaním počtu stĺpcov a riadkov. Nožnice alebo **Deliť** vytvoria jeden nový klip z celej mriežky. Rozmery musia deliť šírku a výšku obrázka bez zvyšku.
3. **Animovať** na webe alebo **Z atlasu** v desktopovej strižni prevezme všetky výrezy v poradí JSON. Vyhľadávanie v baliči iba filtruje zoznam. **Do klipov** alebo **Edit clips** zachová rýchlosť, smer aj pozíciu z jednoduchého editora.
4. Klikni na políčko v zdroji. So Shiftom zmeníš bližšiu hranicu. Tlačidlom **+** pridáš nový klip. Každý potrebuje vlastný názov s 1 až 24 znakmi. Začni malým písmenom a–z. Potom môžeš pridať číslice, spojovník alebo podčiarkovník. Rozsah **Od** a **Do** zahŕňa oba konce a číslovanie začína jednotkou.
5. Na výber je **Slučka**, **Raz** alebo **Tam a späť**. Posledná možnosť vyžaduje aspoň tri snímky. Jeden klip má rýchlosť 1 až 30 FPS a snímka vydrží 1 až 16 taktov. Tlačidlo **Susedné polohy** zobrazí predošlú aj nasledujúcu polohu. Na mobile posúvaj časovú os do strán.
6. Šípky posúvajú po snímkach, Home a End na kraje, O mení náhľad susedov a B pozadie. Mimo vstupných polí použi Ctrl + Z na krok späť a Ctrl + Y na zopakovanie. Strižňa drží najviac 40 zmien a dva zdroje v pamäti.
7. Pred zatvorením ulož ZIP. Ak chceš pokračovať, z rozbaleného archívu vyber naraz pôvodné `atlas.png`, `atlas.json` a `motion.tres`. Pôvodný archív si nechaj bokom aj po importe do enginu.

V **Godote 4** rozbaľ celý ZIP do nového priečinka projektu. Po importe priraď `motion.tres` do poľa Sprite Frames na uzle AnimatedSprite2D. Vyber klip podľa mena. Pre ostré pixely nastav filter Nearest.

V **Unity 6** rozbaľ ZIP mimo Assets. V projekte potrebuješ balík 2D Sprite. Skontroluj samostatný [súbor C#](../Unity/Editor/AtlasForgeClips.cs) a vlož ho do `Assets/Editor`. V ponuke **Tools → Atlas Forge → Import clips** vyber `atlas.json`. Vznikne nový priečinok s výrezmi, klipmi a ovládačom. Na jeden objekt pridaj SpriteRenderer a Animator. Animatoru priraď `Clips.controller`. Predvoleným stavom je prvý klip. Prechody medzi stavmi si nastavíš podľa hry.

## Design and sources

The original 1.2 editor covered one fixed-rate strip. Keeping it available preserves the short path from PNG to a single default animation. The new editor focuses on keeping several actions on one sheet. Aseprite’s [timeline](https://www.aseprite.org/docs/timeline/) and [animation workflow](https://www.aseprite.org/docs/animation/) informed the decision to edit frame timing next to the artwork. Atlas Forge uses source ranges and per-pose holds rather than a drawing or layer editor.

Godot [SpriteFrames](https://docs.godotengine.org/en/stable/classes/class_spriteframes.html) supplies the relative frame durations and [AnimatedSprite2D](https://docs.godotengine.org/en/stable/classes/class_animatedsprite2d.html) plays them. For Unity the [Sprite Editor data provider API](https://docs.unity3d.com/Packages/com.unity.2d.sprite@1.0/manual/DataProvider.html), [TextureImporter](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/textureimporter), [AnimationUtility](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/animationutility/setobjectreferencecurve), [AnimatorController.AddMotion](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/animations/animatorcontroller/addmotion) and [unique asset paths](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/assetdatabase/generateuniqueassetpath) guided the implementation. References checked on 28 December 2026.

Rivet’s palette and poses are generated by [original pixel drawing instructions](../scripts/keeper.mjs). Both applications read the same [indexed artwork](../src/keeper.json). The work used AI assistance for programming, illustration, checks and documentation. No third-party character sheet or UI artwork was imported. Runtime license notices accompany the Windows application. The optional Unity editor code depends on the user's own Unity installation.
