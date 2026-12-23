import { PulseJet } from '../src/sim/pulsejet';
import { fuelById } from '../src/sim/core';
import { LEVELS } from '../src/game/engines';
function run(cfg: any, cmd: number, seconds = 6) {
  const pj: any = new PulseJet(cfg, fuelById('propane'));
  pj.setFuelCommand(cmd);
  const dt = 1/60;
  for (let i = 0; i < seconds*60; i++) { if (i < 30) pj.spark(); pj.advance(dt); }
  return pj.snapshot();
}
console.log('lvl cmd  | f, Гц | f_расч | Δf% | тяга | p | Tст | статус');
for (const lvl of [LEVELS[0], LEVELS[1], LEVELS[2]]) {
  for (const cmd of [0.05,0.1,0.2,0.35,0.5,0.8]) {
    const s = run(lvl.pulse, cmd);
    console.log(`${lvl.id} ${cmd.toFixed(2)} | ${s.freq.toFixed(1).padStart(5)} | ${s.freqTarget.toFixed(1).padStart(5)} | ${((s.freq-s.freqTarget)/s.freqTarget*100).toFixed(0).padStart(4)} | ${s.thrust.toFixed(3).padStart(6)} | ${s.pressure.toFixed(0)} | ${s.wallTemp.toFixed(0)} | ${s.status}`);
  }
}
