# Atlas Forge 1.3.0 checks

28 December 2026 · Windows x64 · self-contained, unsigned build

The reference build used .NET SDK 11.0.101 and the 11.0.1 Windows runtime. The static client used Node 24.22.3. Its three generated files matched an independent clean build byte for byte. The comparison used 1.2.0 at `40aa1b0` for the earlier screens and the original strip tests.

| Check | Observed result |
| --- | --- |
| TypeScript and Node tests | Type check passed. All 26 tests passed, including 220 seeded clip sets and a full eight-clip, 128-cell resource. |
| Extracted Windows executable | `--verify` passed 37,897 assertions. They cover atlas packing, pixels, controls, timing, undo, reopening and refusal of malformed writes. |
| Edge 159.0.4402.78 | Playwright 1.66.0 passed 50 clip layout combinations from 320 to 1920 px, 36 pre-existing atlas and strip combinations, keyboard, touch emulation and downloads. |
| Automated accessibility | axe-core 4.14.1 reported no violations on the default clip desk for the tested WCAG 2.0 and 2.1 A/AA tags at 390 and 1440 px, in both languages. |
| Browser → Windows | Three exported sets, including irregular coordinates and a fifth edited clip. All native resources, logical layouts and 204,800 RGBA pixels matched. |
| Windows → browser | Reopening and exporting the Windows sample in Edge reproduced all 27 members of a fresh browser export byte for byte. ZIP timestamps were excluded. Native PNG compression may differ. |
| Godot 4.7.2 | A clean headless project loaded 16 archives, checked 320 textures, compared 934,275 pixels and inspected 370 animation steps in AnimatedSprite2D. |
| Unity 6000.7.1f1 | Both Windows and web samples created 24 sliced sprites, four clips and a controller. Each was imported twice into distinct folders. Each pass sampled all 45 ticks through both the clip and Animator. An additional process reopened the first Windows import and repeated the checks. |
| Further Unity checks | The previous single animation, a packed atlas and an edited fifth clip passed 8, 24 and 8 Animator samples respectively. An unrelated motion file was rejected without creating another asset folder. |

The browser download of `AtlasForgeClips.cs` matched the checked-in source, the Windows release copy and the file compiled by Unity. The test tools imported only local fixtures. No project data was uploaded.

## Reproduce

From the repository root with Node 24 or newer and the Windows .NET 11 SDK, run the following in a fresh checkout. Output paths below must be unused. The browser scripts require Playwright and Edge. The optional accessibility checks use axe-core. These test tools can be installed in a separate directory and exposed through `NODE_PATH`. Python runs the exchange and Godot checks using its standard library.

```powershell
npm ci
npm run check
npm test
npm run build
dotnet publish Desktop/AtlasForge.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -o dist-win
$check = Start-Process ./dist-win/AtlasForge.exe -ArgumentList '--verify','new-test-directory' -PassThru -Wait
if ($check.ExitCode -ne 0) { throw 'Windows checks failed' }
Get-Content new-test-directory/result.txt
npm start
```

In another terminal, with the local server running, run the following. Substitute the path to the executable from an expanded release to test a packaged build. For an isolated release check use the same executable for `--verify` and `--exe`.

```powershell
$env:BASE_URL = 'http://127.0.0.1:4173/'
$env:AF_PROOF = 'new-test-directory'
$env:QA_OUT = 'screens'
$env:AXE = '1'
node tests/clips.cjs
$env:QA_OUT = 'motion-output'
node tests/animation.cjs
python -I -B tests/check-exchange.py --exe dist-win/AtlasForge.exe --proof new-test-directory --web screens --output exchange
```

For the full Godot pass, point `--engine` to the Godot console executable. The harness checks ZIP members and verifies the entire expected resource text before importing. It accepts known fixtures. The comparison ignores hidden RGB values under fully transparent pixels after the Godot texture importer has run. The separate browser and Windows comparison checks every channel.

```powershell
$archives = @(
  'new-test-directory/rivet.zip', 'new-test-directory/moth.zip', 'new-test-directory/grid-motion.zip',
  'motion-output/moth-web.zip', 'motion-output/grid-web.zip',
  'screens/rivet-web.zip', 'screens/repair-web.zip', 'screens/packed-web.zip', 'screens/rivet-from-desktop.zip',
  'exchange/rivet-desktop.zip', 'exchange/repair-desktop.zip', 'exchange/packed-desktop.zip',
  'exchange/demo.zip', 'exchange/cli.zip', 'exchange/legacy.zip', 'exchange/still.zip'
)
python -I -B tests/check_godot.py --engine godot --project godot-test @archives
```

For Unity, use an isolated 2D project with **2D Sprite** installed and its editor closed. Place [AtlasForgeClips.cs](../Unity/Editor/AtlasForgeClips.cs) and [CheckClips.cs](../tests/CheckClips.cs) inside its `Assets/Editor`. The latter is a test harness. The actual runs used Unity CLI 1.4.0, editor 6000.7.1f1 and 2D Sprite 1.0.0. The project's generated asset folders remain available for inspection.

```powershell
$project = (Resolve-Path ./unity-test).Path
$fixtures = (Resolve-Path ./exchange).Path
unity run $project --editor-version 6000.7.1f1 --no-accelerator --no-tail --format json --log-file native.log -- -nographics -executeMethod CheckClips.Read -afjson "$fixtures/native/atlas.json"
unity run $project --editor-version 6000.7.1f1 --no-accelerator --no-tail --format json --log-file web.log -- -nographics -executeMethod CheckClips.Read -afjson "$fixtures/rivet/atlas.json"
unity run $project --editor-version 6000.7.1f1 --no-accelerator --no-tail --format json --log-file more.log -- -nographics -executeMethod CheckClips.Extended -afmoth "$fixtures/moth/atlas.json" -afpack "$fixtures/packed/atlas.json" -afmodified "$fixtures/repair/atlas.json" -afbroken "$fixtures/broken/atlas.json"
```

Read the `AF_PROOF PASS` lines in the logs. For persistence, use the actual first folder reported in `native.log` in another editor process. A fresh project normally starts with the path below.

```powershell
unity run $project --editor-version 6000.7.1f1 --no-accelerator --no-tail --format json --log-file reload.log -- -nographics -executeMethod CheckClips.Reload -affolder "Assets/Atlas Forge"
```

A standalone, reproducible Rivet fixture can also be generated with `node tests/check-fixture.mjs example.zip`. The animation test compares expected poses at an offset inside every tick using [AnimationClip.SampleAnimation](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/animationclip/sampleanimation) and [Animator.Play](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/animator/play). Both paths bind to a GameObject with SpriteRenderer and Animator. Changing the importer or time representation should rerun these tests.

## Limits

The automated phone checks use Edge touch emulation. No physical phone, Safari, Firefox, screen reader or non-Windows desktop was tested. Automated accessibility scans cover the stated initial views and rule tags only. The Windows tests instantiate real WinForms controls and render them offscreen. They do not automate the operating system file picker. Godot and Unity ran headlessly. No standalone game, GPU rendering, other engine releases or custom project import policies were tested. The optional Unity importer creates snapshots and does not update existing scene references.

## Slovensky

Overenie prebehlo 28. decembra 2026 na Windows x64. Rozbalený nepodpísaný program prešiel 37 897 kontrolami. Edge overil ovládanie, exporty, klávesnicu, dotykovú emuláciu a 86 kombinácií rozloženia. Pri prenose troch archívov z webu do Windows sa zhodovalo 204 800 pixelov aj časovanie. Godot 4.7.2 načítal 16 archívov. Unity 6000.7.1f1 vytvorilo výrezy, štyri animácie a ovládač a skontrolovalo všetkých 45 taktov ukážky aj po opätovnom spustení editora.

Kontroly mobilu využívali emuláciu. Skutočný telefón, ďalšie prehliadače, čítačka obrazovky a iné verzie enginov zostali bez overenia. Okná Windows boli vykreslené mimo obrazovky. Testy enginov prebehli bez grafického výstupu. Samostatná hra ani vykresľovanie na grafickej karte neboli predmetom testu.
