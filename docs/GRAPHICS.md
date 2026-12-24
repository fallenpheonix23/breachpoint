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
- Soldiers: procedural rigged body (below), not scanned/sculpted — no faces (balaclava + goggles), no cloth sim.
- The sky is the stylised gradient dome; IBL uses it, so a richer sky would also improve lighting.
- Cobble/kiln-stone pattern is Voronoi-based and reads slightly "crazy paving" on vertical kiln walls.

## Soldiers (src/character.js)
Replaced the ~35-primitive rigid soldier with one skinned body per soldier.
- **Mesh:** smooth superelliptic tubes for torso/trousers/sleeves with blended joint weights (no seams at
  knees/elbows/hips), plus rigid gear: plate carrier, pouches, pack, helmet + band, goggles, respirator,
  ear cups, knee/elbow pads, gloves, boots. ~12.7k tris, 7 draw calls (was ~35), shared by all soldiers;
  each soldier only owns its skeleton.
- **Rig:** Mixamo bone names (Hips, Spine, Spine1, Spine2, Neck, Head, Left/Right Shoulder/Arm/ForeArm/Hand,
  UpLeg/Leg/Foot/ToeBase), so an authored glTF character can be swapped in later by replacing `BODY` and
  the rest positions in `BONES`.
- **Animation (procedural, ~0.01 ms/soldier):** speed-matched gait with analytic two-bone IK foot planting
  (sweep clamped to leg reach, toe-off pitch, strafing/backpedal follow the velocity direction), hip bob,
  bladed rifle stance with spine twist, aim pitch spread over the spine, two-hand IK onto per-weapon grip
  points, low-ready when sprinting, kneel when crouched still, crawl when prone, jump tuck, cover peek lean,
  punch (right hand leaves the grip), reload (left hand to magwell, gun cants), death fall blended from the
  live pose with the weapon dropping beside the body.
- Hitboxes are unchanged (crouched head is drawn ~0.1 m higher than the head sphere's centre).
- `tools/soldierpreview.html` — pose sheet (`?team=0|1&gun=ar&t=1.4&cx&cy&cz&lx&yaw`); `node tools/rigtest.js` — NaN/foot/hand/timing check.

## PS2 style (default)

`src/retro.js` holds a single `RETRO.on` switch, set by `Game` from the STYLE setting (`?style=modern` restores the PBR look).
- **Geometry:** `Sph/Cyl/Tor/Caps/RBox` halve segment counts. Map boxes lose their rounded edges. The soldier is about 5k triangles instead of 12.7k. Caches are keyed by style.
- **Materials:** `retroMaterial()` strips normal, roughness, metalness and AO maps and goes matte. Originals are kept in `userData.hd`, so switching back to Modern restores them.
- **Textures:** baked at 128 px with no anisotropy.
- **Frame:**
  - 448-line internal resolution, upscaled bilinearly by the browser. No MSAA and no GTAO.
  - Plain PCF 1024 shadows and fog pulled in to 32–170 m.
  - A stronger, wider bloom.
  - `PS2Shader`: 15-bit colour with a 4×4 Bayer dither.
