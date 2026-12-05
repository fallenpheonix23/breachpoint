#!/bin/bash
# Repeatable 1366×768 render screenshots via headless Chrome. Usage: tools/shots.sh <outdir> [quality] [extra-query]
# Needs the dev server on :8080 (./run.sh). Uses ?shot=x,y,z,yawDeg,pitchDeg (frozen camera, HUD hidden).
OUT=${1:-shots}; Q=${2:-high}; X=${3:-}
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
mkdir -p "$OUT"
while read -r name map pose; do
  [ -z "$name" ] && continue
  "$C" --headless=new --use-angle=metal --hide-scrollbars --window-size=1366,768 --virtual-time-budget=12000 \
    --screenshot="$OUT/$name.png" "http://localhost:8080/?autostart&debug&map=$map&quality=$Q&shot=$pose$X" >/dev/null 2>&1 &
done <<'POSES'
ash_square    ashgrove  -13,1.65,-11,-135,-2
ash_street    ashgrove  -57,1.65,-2,-90,0
ash_canal     ashgrove  -62,1.65,26,-90,-1
ash_inn       ashgrove  -53,1.65,-23,-135,-3
kiln_court    kilnworks -38,1.65,-10,-135,0
kiln_sort     kilnworks -12,1.65,30,-15,-2
kiln_shed     kilnworks -30,1.65,22,-90,-3
kiln_rail     kilnworks -38,1.65,35,-90,0
breach_field  breachtest 0,1.65,30,0,-2
POSES
wait
ls "$OUT"
