/** Состояние одного прохождения уровня: сборка, стенд, запуск, цели. */
import type { LevelDef } from './engines';
import { SimplePulseJet, SimpleTurbine } from '../sim/simple';

export class Session {
  mounted: string[] = [];
  carried: string | null = null;
  onStand = false;
  fuelCmd = 0;
  starter = false;
  bleed = false;
  runTime = 0;
  done = new Set<string>();
  pulse: SimplePulseJet | null;
  turbine: SimpleTurbine | null;

  constructor(public level: LevelDef) {
    this.pulse = level.kind === 'pulsejet' ? new SimplePulseJet(level) : null;
    this.turbine = level.kind === 'turbo' ? new SimpleTurbine(level) : null;
  }

  get assembled() { return this.mounted.length === this.level.parts.length; }
  get complete() { return this.level.goals.every((g) => this.done.has(g.id)); }

  take(id: string) {
    if (this.carried || this.mounted.includes(id)) return false;
    this.carried = id;
    return true;
  }

  mount() {
    if (!this.carried) return false;
    this.mounted.push(this.carried);
    this.carried = null;
    return true;
  }

  setFuel(cmd: number) {
    if (!this.onStand) return;
    this.fuelCmd = cmd;
    this.pulse?.setFuel(cmd);
    this.turbine?.setFuel(cmd);
  }

  spark() {
    if (!this.onStand) return;
    this.pulse?.spark();
    this.turbine?.spark();
  }

  toggleStarter() {
    if (!this.onStand || !this.turbine) return;
    this.starter = !this.starter;
    this.turbine.setStarter(this.starter);
  }

  toggleBleed() {
    if (!this.onStand || !this.turbine) return;
    this.bleed = !this.bleed;
    this.turbine.setBleed(this.bleed);
  }

  advance(dt: number) {
    this.pulse?.advance(dt);
    this.turbine?.advance(dt);
    const pj = this.pulse?.snapshot() ?? null;
    const tb = this.turbine?.snapshot() ?? null;
    const running = pj ? pj.running : !!tb?.combustorLit;
    this.runTime = running ? this.runTime + dt : 0;

    if (this.assembled) this.done.add('assembled');
    if (this.onStand && this.fuelCmd > 0) this.done.add('fueled');
    if (this.runTime >= 20) this.done.add('running');
    // цели по режиму засчитываются после 5 секунд устойчивой работы
    if (this.runTime >= 5) {
      if (pj && Math.abs(pj.freq - pj.freqTarget) <= 0.25 * pj.freqTarget) this.done.add('freq');
      if (tb && tb.egt >= 550 && tb.egt <= 850) this.done.add('egt');
      if (tb && tb.thrust >= 100) this.done.add('thrust');
    }
    return { pj, tb };
  }

  /** Что делать сейчас — подсказка игроку */
  get hint() {
    if (!this.assembled) {
      return this.carried ? 'Отнесите деталь на кондуктор (слева)' : 'Возьмите деталь из лотка';
    }
    if (!this.onStand) return 'Перенесите двигатель на испытательный стенд (справа)';
    if (this.turbine) {
      const s = this.turbine.snapshot();
      if (s.failure === 'surge') return 'Помпаж: нажмите «Искра», чтобы поджечь снова';
      if (!s.combustorLit && s.nFrac < 0.2) return 'Включите стартер и дождитесь 20 % оборотов';
      if (!s.combustorLit) return 'Подача 20 % и искра';
      if (s.starterOn) return 'Горит. Стартер можно выключить';
      return this.level.turbine!.kind === 'turbojet'
        ? 'Прибавляйте подачу по одной ступени, следите за температурой'
        : 'Держите температуру газов 550…850 °C';
    }
    const p = this.pulse!.snapshot();
    if (p.running) return `Держите режим: ${Math.min(20, Math.floor(this.runTime))} из 20 с`;
    return 'Выберите подачу 40 % и дайте искру';
  }
}
