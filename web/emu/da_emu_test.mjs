// SPDX-License-Identifier: GPL-3.0-only
// DAURADE in Node, as the browser's worklet runs it (build/da_emu/daurade.wasm, web/emu/da_web.c). After Daurade's test.
//   node web/emu/da_emu_test.mjs build/da_emu/daurade.wasm
// Checks: it boots stopped and silent on PLAY; PLAY plays the groove (sound, the bars moving, PLAY's LED); the
// pages open; PLAY again stops to silence; a setting changed while stopped reaches the flash.
import fs from "fs";

const bytes = fs.readFileSync(process.argv[2] || "build/da_emu/daurade.wasm");
const stub = new Proxy({}, { get: () => () => 0 });   // wasi imports the reactor never calls
const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: stub });
const w = instance.exports;
const B = { FX: 0, SCL: 1, ENV: 2, LFO: 3, EDIT: 4, GLO: 5, HOME: 6, SAVE: 7, ARP: 8, SEQ: 9, PLAY: 10, REC: 11, OCTDN: 12, OCTUP: 13 };
const EN = { SELECT: 0, ALGO: 1, PRESETS: 2, K1: 3, K2: 4, K3: 5, K4: 6 };
let fails = 0;
const check = (what, ok) => { console.log(`daurade emu: ${what.padEnd(60)} ${ok ? "ok" : "FAIL"}`); if (!ok) fails++; };
const str = (p) => { const m = new Uint8Array(w.memory.buffer); let s = ""; while (m[p]) s += String.fromCharCode(m[p++]); return s; };

w._initialize();
w.web_nor_erase();
w.web_boot();
let peak = 0;
const run = (sec) => {
  for (let i = 0; i < (sec * 44100) / 512; i++) {
    w.web_render(512);
    for (const v of new Float32Array(w.memory.buffer, w.web_out_l(), 512)) peak = Math.max(peak, Math.abs(v));
  }
};
const press = (b) => { w.web_buttons(1 << b); run(0.05); w.web_buttons(0); run(0.05); };

run(2);
check(`boots Daurade ${str(w.web_da_version())} on PLAY, stopped`, w.web_da_page() === 0 && !w.web_playing());
check("silent while stopped", peak < 1e-3);

press(B.PLAY);
peak = 0;
run(8);
check(`PLAY plays (peak ${peak.toFixed(3)}, bar ${w.web_da_bar()})`, w.web_playing() && peak > 0.02 && peak <= 1 && w.web_da_bar() >= 3);
check("PLAY's green LED lit", (w.web_lit_buttons() >> 14) & 1);

const pages = [];
for (const b of [B.FX, B.FX, B.LFO, B.SCL, B.ARP, B.EDIT, B.GLO, B.GLO, B.ENV, B.SAVE]) { press(b); pages.push(w.web_da_page()); }
check(`FX x2 LFO SCL ARP EDIT GLO x2 ENV SAVE open their pages (${pages.join(" ")})`, new Set(pages).size === 10 && !pages.includes(0));
press(B.HOME);
run(0.5);
check("HOME returns", w.web_da_page() === 0);

press(B.PLAY);
run(4);
peak = 0;
run(1);
check(`PLAY again stops (tail peak ${peak.toFixed(4)})`, !w.web_playing() && peak < 1e-3);

const writes = w.web_flash_writes_count();
w.web_enc(EN.K1, 2);   // SWEEP
run(3);
check("a setting changed while stopped reaches the flash", w.web_flash_writes_count() > writes);

// the knobs: a slow turn a step a detent, a fast one further, the other way and after a rest a step again
{
  const turn = (e, n, sec) => { for (let i = 0; i < Math.abs(n); i++) { w.web_enc(e, Math.sign(n)); run(sec); } };
  const bpm = () => w.web_da_bpm();
  turn(EN.SELECT, -60, 0.011); run(0.5);           // (down, clear of the top)
  let was = bpm();
  turn(EN.SELECT, 8, 0.1);
  check(`SELECT, 8 slow detents: +8 BPM (${was} -> ${bpm()})`, bpm() === was + 8);
  run(0.5); was = bpm();
  turn(EN.SELECT, 8, 0.011);
  check(`SELECT, 8 fast detents: further (${was} -> ${bpm()})`, bpm() >= was + 20);
  was = bpm(); turn(EN.SELECT, -1, 0.011);
  check(`the other way: one step (${was} -> ${bpm()})`, bpm() === was - 1);
  run(0.5); const song = w.web_da_song();
  turn(EN.ALGO, 12, 0.011);
  const far = (w.web_da_song() - song + 1000) % 1000;
  check(`ALGORITHM, 12 fast detents: ${far} songs on`, far >= 24 && far <= 82);
  run(0.5); const st = w.web_da_style();
  turn(EN.PRESETS, 3, 0.011);
  check("PRESETS, a list: 3 fast detents, 3 styles", (w.web_da_style() - st + 10) % 10 === 3);
}

console.log(fails ? `daurade emu: ${fails} FAILED` : "daurade emu: all passed");
process.exit(fails ? 1 : 0);
