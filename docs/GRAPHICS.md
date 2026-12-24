# Graphics

## Realism pass (2026-12-24)
Scanned materials, a photographed sky, an authored soldier and architectural dressing. Sections further down
describe the 2026-12-05 pass that this builds on; the soldier and sky described there are replaced.
- **Assets** (`src/assets.js`): 11 Poly Haven scans (1K colour / normal / AO-rough-metal) + HDR sky, loaded before a match.
  `SCANS` holds each scan's mean and target brightness, plus `keep` (own hue kept) and `contrast`; map palettes still tint them.
- **Sky** (`src/sky.js` `hdrSky`): HDRI turned so its sun matches the theme's `sunDir`; the same dome lights the scene and sets the haze colour.
- **Soldier** (`src/charasset.js`): Mixamo "Vanguard", refitted at load to the game's own skeleton, driven by the existing procedural
  animation. 11.4k tris, 2 draw calls. Team colours come from a shader in `src/models.js`.
- **Guns** (`src/guns.js`) rebuilt from extruded/lathed parts; **first-person arms** (`src/viewmodel.js`) are cut from the soldier mesh.
- **Architecture** (`src/maps/detail.js`, map field `detail: 'town' | 'works'`): plinths, string courses, sills, shutters, windows,
  cornices, downpipes, lanterns, ivy, weeds, pipe runs, piers, framed crates, sack stacks, and roofs beyond the walls.
  Visual only: no colliders, so navigation, cover and bot sightlines are unchanged.
- **fps** (Apple-silicon Mac, headless Chrome, uncapped, 1366×768, one view each): Ashgrove Low ~210, Medium ~95, High ~51;
  Kilnworks Medium ~82.
- `node tools/mapcost.js [map]` prints build time and triangles; `tools/gunpreview.html` shows the guns;
  `?shot=…&vm`, `&vm=ads|reload|punch` freezes first-person poses.

### Known limits
- Scans add ~20 MB to the first load and are 1K at every quality level.
- The Ashgrove crane is still plain boxes. The fire/abilities effects were not touched.

# Earlier pass (2026-12-05)

Goal: as realistic as the browser renderer allows, without breaking the map readability rules
(mid-tone surfaces, no dark corners, palette distinct from team blue/red) or the 60 fps target.
Process followed the technical-artist / team-polish loop from claude-code-game-studios: fixed camera
poses → change → screenshot → measure → keep or revert.

## What changed
| Area | Before | After |
|---|---|---|
| Materials | 256 px canvas albedo + normal, blurry value noise | GPU-baked procedural PBR set (`src/texgen.js`): albedo, float-precision normal, AO/roughness/metal map; 1024 px (High) / 512 (Medium) / 256 (Low); 14 materials, seamless |
| Weathering | none | `src/weathering.js`: world-space macro colour/roughness variation (hides tiling), uneven dirt band where walls meet each floor level |
| Ambient light | generic studio `RoomEnvironment` | image-based light from each map's own sky (zenith lifted so shaded floors stay mid-tone) |
| Light balance | flat (hemi-dominated) | `LIGHT` in `src/game.js`: less flat ambient, more sky IBL + sun (≈3:1 sun:shade) |
| Anti-aliasing | lost once the post chain ran | 4× MSAA HDR scene target (Medium/High) |
| Ambient occlusion | none | GTAO, half resolution, short radius (High only) |
| Shadows | 1024/2048 | 2048 (Medium) / 4096 (High) |
| Albedo brightness | — | each baked material normalised to the old texture's mean (`GAIN`), so map palettes keep their tuning |

Before/after at 1366×768 (High): `docs/graphics/*.jpg`. Note: the "before" shots were taken with the
frozen-camera mode before it moved the sun's shadow area to the camera, so they show no sun shadows; in play
the old renderer did have shadows near the player.

## Cost (Apple-silicon Mac, headless Chrome, uncapped, Ashgrove 1366×768)
| Quality | before | after |
|---|---|---|
| Medium (default) | ~350 fps | ~165 fps |
| High | ~320 fps | ~88 fps |
Material bake: one-off at load, a few ms on the GPU. Texture memory on High ≈ 100 MB.

## Tools
- `tools/shots.sh <dir> [quality]` — 9 fixed 1366×768 views via headless Chrome (`?shot=x,y,z,yaw,pitch` freezes the camera, hides the HUD).
- `tools/texpreview.html` — every baked material, lit, on one screen (`?size=1024`).
- `tools/texmeans.html` — mean albedo old vs new (for the `GAIN` table).
- `?fpslog` — prints fps to the console every 1.5 s.
