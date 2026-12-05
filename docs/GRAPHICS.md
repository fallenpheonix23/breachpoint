# Graphics pass (2026-12-05)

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

## Known limits
- Soldiers are still the stylised primitive models; realistic characters need real meshes/animation (separate job).
- The sky is the stylised gradient dome; IBL uses it, so a richer sky would also improve lighting.
- Cobble/kiln-stone pattern is Voronoi-based and reads slightly "crazy paving" on vertical kiln walls.
