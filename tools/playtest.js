// Drives real matches in headless Chrome with scripted input and reports every page error.
// node tools/playtest.js [port] [screenshotDir]   [part 0|1]   (needs ./run.sh running)
import { spawn } from 'child_process'; import { mkdtempSync, writeFileSync } from 'fs'; import { tmpdir } from 'os'; import { join } from 'path';
import { ABILITIES } from '../src/config.js';
const port = process.argv[2] || 8080, out = process.argv[3], part = process.argv[4], dir = mkdtempSync(join(tmpdir(), 'bp-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${dir}`, '--use-angle=metal', '--window-size=1366,768', '--remote-debugging-port=0', 'about:blank']);
process.on('exit', () => chrome.kill('SIGKILL')); for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGALRM']) process.on(sig, () => process.exit(2));
setTimeout(() => { console.log('TIMED OUT during', label); for (const [t, n] of errs) console.log(`×${n} ${t}`); process.exit(2); }, 80000);   // never leave a browser behind
const ws0 = await new Promise((r) => { let b = ''; chrome.stderr.on('data', (d) => { b += d; const m = /ws:\/\/[^\s]+:(\d+)/.exec(b); if (m) r(m[1]); }); });
const page = (await (await fetch(`http://127.0.0.1:${ws0}/json`)).json()).find((t) => t.type === 'page'), ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0, label = ''; const wait = new Map(), errs = new Map(), note = (t) => errs.set(`${label}: ${t}`, (errs.get(`${label}: ${t}`) || 0) + 1);
ws.onmessage = (e) => { const m = JSON.parse(e.data), p = m.params;
  if (m.id) { wait.get(m.id)?.(m.result); wait.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') note((p.exceptionDetails.exception?.description || p.exceptionDetails.text).slice(0, 500));
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) note(p.type + ' ' + p.args.map((a) => a.value ?? a.description).join(' ').slice(0, 500));
  else if (m.method === 'Log.entryAdded' && p.entry.level === 'error') note(`${p.entry.text} ${p.entry.url || ''}`); };
const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }))?.result?.value;
const shot = async (n) => { if (out) writeFileSync(join(out, n + '.png'), Buffer.from((await send('Page.captureScreenshot')).data, 'base64')); };
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
// 1. the menu path a person takes
if (part !== '1') {
label = 'menu'; await send('Page.navigate', { url: `http://localhost:${port}/?fresh` }); await sleep(3000);
await ev(`document.querySelector('#toAbilities').click()`); await sleep(500);
for (const c of []) { await ev(`dispatchEvent(new KeyboardEvent('keydown',{code:'${c}',key:'${c === 'Space' ? ' ' : c.slice(3).toLowerCase()}',bubbles:true}))`); await sleep(250); }
await ev(`document.querySelectorAll('label.lock input').forEach((c)=>{ if (!c.checked) c.click(); })`); await sleep(400); await ev(`document.querySelector('#toDeploy').click()`); await sleep(1500); await shot('menu');
await send('Runtime.evaluate', { expression: `document.querySelector('#deployBtn').click()`, userGesture: true }); await sleep(4000); await ev(`document.querySelectorAll('[id*=pause]').forEach((e)=>{e.style.display='none'})`); await sleep(300); await shot('deployed');
console.log('menu → match canvas:', await ev(`document.querySelectorAll('canvas').length + ' canvases, lock ' + !!document.pointerLockElement`));
}
// 2. every weapon, map and ability with scripted input
const ab = Object.keys(ABILITIES), runs = [['ar', 'ashgrove'], ['smg', 'kilnworks'], ['hmg', 'breachtest'], ['shotgun', 'ashgrove'], ['sniper', 'kilnworks'], ['ar', 'breachtest'], ['smg', 'ashgrove'], ['hmg', 'kilnworks']];
for (const [i, [w, m]] of runs.entries()) {
  if (part !== undefined && i % 2 !== +part) continue;
  const pair = [ab[(i * 2) % ab.length], ab[(i * 2 + 1) % ab.length]]; label = `${m}/${w}/${pair}`;
  await send('Page.navigate', { url: `http://localhost:${port}/?autostart&debug&quality=${i ? 'low' : 'high'}&map=${m}&weapon=${w}&ab=${pair}` });
  for (let t = 0; t < 40 && !(await ev('!!window.game?.player')); t++) await sleep(150);
  const load = await ev('Math.round(performance.now())');
  await ev(`(()=>{const g=game,K=g.player.input||g.input,k=(t,c)=>dispatchEvent(new KeyboardEvent(t,{code:c,key:c}));window.__k=k;const tap=(c,at)=>setTimeout(()=>{k('keydown',c);setTimeout(()=>k('keyup',c),90)},at);
    const I=[g.input,g.controls,g.player.input,g.player.ctrl,g.player.controller,g.playerCtl].find(o=>o&&o.mouse&&o.keys);window.__I=!!I;if(I)I.locked=true;const md=(b,d)=>dispatchEvent(new MouseEvent(d?'mousedown':'mouseup',{button:b}));
    window.__trail=[];setInterval(()=>__trail.push(g.player.pos.toArray().map(v=>+v.toFixed(1)).join()),600);
    k('keydown','KeyW');k('keydown','ShiftLeft');setTimeout(()=>k('keyup','ShiftLeft'),700);setTimeout(()=>md(0,1),900);setTimeout(()=>md(0,0),2000);
    setTimeout(()=>{md(2,1);md(2,0)},1500);tap('KeyQ',2100);tap('KeyR',2300);tap('KeyE',3000);tap('Space',3300);tap('KeyF',3600);tap('KeyC',3900);tap('KeyX',4200);tap('KeyP',4400);})()`);
  await sleep(4800); await shot(`run${i}`);
  console.log(label, `load ${load} ms`, await ev(`JSON.stringify({input:__I,t:+(game.time||0).toFixed(1),ammo:game.player.ammo,hp:Math.round(game.player.hp),pos:game.player.pos.toArray().map(v=>+v.toFixed(1)),cam:game.camera.position.toArray().map(v=>+v.toFixed(1)),trail:__trail})`));
}
console.log(errs.size ? '\nERRORS' : '\nno page errors'); for (const [t, n] of errs) console.log(`×${n} ${t}`);
ws.close(); chrome.kill(); process.exit(errs.size ? 1 : 0);
