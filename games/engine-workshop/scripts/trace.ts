import { PulseJet } from '../src/sim/pulsejet';
import { fuelById } from '../src/sim/core';
import { LEVELS } from '../src/game/engines';
const L1 = LEVELS[0];
const pj: any = new PulseJet(L1.pulse!, fuelById(L1.fuel));
pj.setFuelCommand(0.05);
const dt = 1/60;
for (let i = 0; i < 60*2; i++) {
  pj.spark(); pj.advance(dt);
  if (i % 10 === 0) {
    const nAirInv = pj.mAir/0.02897, nFuelInv = pj.parcel/0.0441;
    console.log(`t=${pj.t.toFixed(3)} p=${pj.p.toFixed(0)} mAir=${pj.mAir.toExponential(2)} parcel=${pj.parcel.toExponential(2)} phiInv=${(nFuelInv/(nAirInv+nFuelInv)*100).toFixed(2)}% o2=${pj.mO2.toExponential(2)} lit=${pj.lit} Q=${pj.flameQ.toFixed(0)} hot=${pj.hotBase.toFixed(0)} u=${pj.u.toFixed(2)} thr=${pj.throughput.toExponential(2)} fail=${pj.failure} st=${pj.status}`);
  }
}
