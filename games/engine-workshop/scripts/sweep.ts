/**
 * Автоматический параметрический свип: частота и тяга в зависимости от геометрии.
 * Запуск:  npx tsx scripts/sweep.ts
 */
import { PulseJet } from '../src/sim/pulsejet';
import { Turbine } from '../src/sim/turbine';
import { fuelById } from '../src/sim/core';
import { LEVELS } from '../src/game/engines';

function runPulse(cfg: any, fuelId: string, cmd: number, seconds = 6): any {
  const pj = new PulseJet(cfg, fuelById(fuelId));
  pj.setFuelCommand(cmd);
  pj.spark();
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) pj.advance(dt);
  return pj.snapshot();
}

function fmt(x: number, d = 2) { return x.toFixed(d).padStart(9); }

const L1 = LEVELS[0];
const L2 = LEVELS[1];
const L3 = LEVELS[2];

console.log('=== 1. Пульсоджет: поиск рабочего окна подачи топлива ===');
console.log('уровень  | команда | частота, Гц | f_расч | тяга, Н | давление, Па | T стенки | статус');
for (const lvl of [L1, L2, L3]) {
  if (!lvl.pulse) continue;
  for (const cmd of [0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 1.0]) {
    const s = runPulse(lvl.pulse, lvl.fuel, cmd, 5);
    console.log(
      `${String(lvl.id).padStart(7)} | ${fmt(cmd, 2)} | ${fmt(s.freq, 1)} | ${fmt(s.freqTarget, 1)} | ` +
      `${fmt(s.thrust, 3)} | ${fmt(s.pressure, 0)} | ${fmt(s.wallTemp, 0)} | ${s.status} ` +
      `φ_loc=${(s.phiLocal * 100).toFixed(2)}%`,
    );
  }
  console.log('');
}

console.log('=== 2. Свип по объёму полости (уровень 1, подача 0.35) ===');
console.log('V, мл     | f, Гц | f_расч | Δf, % | тяга, Н');
const baseV = L1.pulse!.chamberVolume;
for (const k of [0.5, 0.75, 1, 1.5, 2, 3]) {
  const cfg = { ...L1.pulse!, chamberVolume: baseV * k };
  const s = runPulse(cfg, L1.fuel, 0.35, 5);
  const df = ((s.freq - s.freqTarget) / s.freqTarget) * 100;
  console.log(`${fmt(baseV * k * 1e6, 0)} | ${fmt(s.freq, 1)} | ${fmt(s.freqTarget, 1)} | ${fmt(df, 1)} | ${fmt(s.thrust, 3)}`);
}

console.log('\n=== 3. Свип по площади горлышка (уровень 1, подача 0.35) ===');
console.log('d, мм      | f, Гц | f_расч | Δf, % | тяга, Н');
for (const d of [6, 9, 12.7, 16, 20, 25]) {
  const A = Math.PI * (d / 2000) ** 2;
  const cfg = { ...L1.pulse!, pathArea: A, outletArea: A * 0.8, inletArea: A * 0.65 };
  const s = runPulse(cfg, L1.fuel, 0.35, 5);
  const df = ((s.freq - s.freqTarget) / s.freqTarget) * 100;
  console.log(`${fmt(d, 1)} | ${fmt(s.freq, 1)} | ${fmt(s.freqTarget, 1)} | ${fmt(df, 1)} | ${fmt(s.thrust, 3)}`);
}

console.log('\n=== 4. Свип по длине канала (уровень 2, U-труба, подача 0.5) ===');
console.log('L, м       | f, Гц | f_расч | Δf, % | тяга, Н');
for (const L of [0.6, 0.9, 1.2, 1.6, 2.0]) {
  const A = L2.pulse!.pathArea;
  const cfg = { ...L2.pulse!, pathLength: L, chamberVolume: A * L };
  const s = runPulse(cfg, L2.fuel, 0.5, 6);
  const df = ((s.freq - s.freqTarget) / s.freqTarget) * 100;
  console.log(`${fmt(L, 2)} | ${fmt(s.freq, 1)} | ${fmt(s.freqTarget, 1)} | ${fmt(df, 1)} | ${fmt(s.thrust, 3)}`);
}

console.log('\n=== 5. Свип по длине горлышка (уровень 1) ===');
console.log('L, мм      | f, Гц | f_расч | Δf, %');
for (const L of [15, 30, 45, 60, 90]) {
  const cfg = { ...L1.pulse!, pathLength: L / 1000, endCorrection: 0.005 };
  const s = runPulse(cfg, L1.fuel, 0.35, 5);
  const df = ((s.freq - s.freqTarget) / s.freqTarget) * 100;
  console.log(`${fmt(L, 0)} | ${fmt(s.freq, 1)} | ${fmt(s.freqTarget, 1)} | ${fmt(df, 1)}`);
}

console.log('\n=== 6. Газовая турбина / турбореактивный: пуск ===');
for (const lvl of [LEVELS[3], LEVELS[4]]) {
  if (!lvl.turbine) continue;
  const t = new Turbine(lvl.turbine, fuelById(lvl.fuel));
  t.startStarter(true);
  const dt = 1 / 60;
  for (let i = 0; i < 4 * 60; i++) t.advance(dt);
  const s0 = t.snapshot();
  console.log(`\nУровень ${lvl.id} (${lvl.turbine.kind}): после пусковика n=${s0.n.toFixed(0)} об/мин (${(s0.nFrac * 100).toFixed(0)}%)`);
  t.setFuel(0.25);
  for (let i = 0; i < 3 * 60; i++) t.advance(dt);
  const s1 = t.snapshot();
  console.log(`  прогар: n=${s1.n.toFixed(0)} об/мин, EGT=${s1.egt.toFixed(0)} °C, PR=${s1.pr.toFixed(2)}, статус=${s1.status}`);
  for (let i = 0; i < 6 * 60; i++) t.advance(dt);
  const s2 = t.snapshot();
  console.log(`  через 6 с: n=${s2.n.toFixed(0)} об/мин (${(s2.nFrac * 100).toFixed(0)}%), EGT=${s2.egt.toFixed(0)} °C, тяга=${s2.thrust.toFixed(1)} Н, PR=${s2.pr.toFixed(2)}, наддув=${(s2.boost / 1e5).toFixed(2)} бар, φ=${(s2.fuelAirRatio * 100).toFixed(2)}%, статус=${s2.status}`);
  t.startStarter(false);
  t.setFuel(0.6);
  for (let i = 0; i < 6 * 60; i++) t.advance(dt);
  const s3 = t.snapshot();
  console.log(`  +газ: n=${s3.n.toFixed(0)} об/мин, EGT=${s3.egt.toFixed(0)} °C, тяга=${s3.thrust.toFixed(1)} Н, M=${s3.exhaustMach.toFixed(2)}, статус=${s3.status}, отказ=${s3.failure}`);
}
