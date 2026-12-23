/**
 * Ядро физической модели: константы, топлива, утилиты.
 * Все величины в СИ (Па, Н, К, м, кг, с).
 */

export const R_GAS = 287.05; // Дж/(кг·К)
export const GAMMA = 1.4;
export const CP = 1005; // Дж/(кг·К)
export const CV = CP - R_GAS;
export const C_SOUND = 343; // м/с при 20 °C
export const P_AMB = 101325; // Па
export const T_AMB = 293.15; // К
export const RHO_AMB = P_AMB / (R_GAS * T_AMB); // кг/м³ ≈ 1.204
export const G0 = 9.81;

/** Критическое отношение давлений для запирания потока (идеальный газ, γ=1.4) */
export const CHOKE_RATIO = Math.pow(2 / (GAMMA + 1), GAMMA / (GAMMA - 1)); // ≈1.893

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
/** детерминированный ГПСЧ — чтобы «случайность» была воспроизводима в тестах */
export const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Изоэнтропическая скорость истечения из газа при p0,T0 в среду pa */
export function exhaustVelocity(p0: number, T0: number, pa: number, gamma = GAMMA): number {
  if (p0 <= pa) return 0;
  const r = pa / p0;
  return Math.sqrt(2 * (CP * T0) / (gamma - 1) * (1 - Math.pow(r, (gamma - 1) / gamma)));
}

/** Температура при изоэнтропическом расширении p0→pa */
export function expandTemperature(p0: number, T0: number, pa: number, gamma = GAMMA): number {
  const r = pa / p0;
  return T0 * Math.pow(r, (gamma - 1) / gamma);
}

/** Массовый расход через сопло (идеальное, дозвуковое/запертое) */
export function nozzleMassFlow(pUp: number, pDown: number, T: number, area: number, cd = 0.85): number {
  if (area <= 0) return 0;
  const pRatio = pUp / Math.max(pDown, 1);
  if (pRatio <= 1) return 0;
  const T0 = T;
  if (pRatio > CHOKE_RATIO) {
    // запирание: расход не зависит от противодавления
    return cd * area * pUp * Math.sqrt(GAMMA / (R_GAS * T0)) * Math.pow(2 / (GAMMA + 1), (GAMMA + 1) / (2 * (GAMMA - 1)));
  }
  const k = Math.pow(pRatio, (GAMMA - 1) / GAMMA);
  return cd * area * pUp * Math.sqrt((2 * GAMMA) / (R_GAS * T0) * (k - 1));
}

export interface Fuel {
  id: string;
  name: string;
  formula: string;
  /** нижний предел горючести, объёмные доли */
  lfl: number;
  /** верхний предел горючести, объёмные доли */
  ufl: number;
  /** температура самовоспламенения, °C */
  autoignition: number;
  /** низшая теплота сгорания, МДж/кг */
  lhv: number;
  /** давление насыщенного пара при 20 °C, Па */
  psat20: number;
  /** энтальпия испарения, Дж/моль */
  hvap: number;
  /** молярная масса, кг/моль */
  molar: number;
  /** стехиометрическая объёмная доля */
  stoich: number;
  /** цвет для интерфейса */
  colour: string;
  /** краткая заметка о hazards на русском */
  note: string;
}

/**
 * Реальные пределы горючести (объёмные доли, 1 атм, 20 °C).
 * Источники: NFPA 497, ГОСТ 12.1.005, справочники по горению.
 */
export const FUELS: Fuel[] = [
  {
    id: 'propane',
    name: 'Пропан',
    formula: 'C₃H₈',
    lfl: 0.021,
    ufl: 0.095,
    autoignition: 470,
    lhv: 46.4,
    psat20: 5.7e5,
    hvap: 19400,
    molar: 0.0441,
    stoich: 0.0420,
    colour: '#e07b39',
    note: 'Сжиженный газ: при утечке образует тяжёлое облако, скапливающееся у пола. Давление в баллончике — до 10 бар.',
  },
  {
    id: 'butane',
    name: 'Бутан',
    formula: 'C₄H₁₀',
    lfl: 0.017,
    ufl: 0.078,
    autoignition: 405,
    lhv: 49.5,
    psat20: 2.1e5,
    hvap: 22400,
    molar: 0.0581,
    stoich: 0.0282,
    colour: '#d9a441',
    note: 'Кипит при −0,5 °C, поэтому в холодном цехе часть газа уходит из баллончика.',
  },
  {
    id: 'acetone',
    name: 'Ацетон',
    formula: 'C₃H₆O',
    lfl: 0.025,
    ufl: 0.128,
    autoignition: 465,
    lhv: 30.6,
    psat20: 2.47e4,
    hvap: 30300,
    molar: 0.0581,
    stoich: 0.0256,
    colour: '#8fb3c9',
    note: 'Летучая жидкость: пары тяжелее воздуха, образуют «запах духи». Вспышечная температура ниже температуры свечи — пламя может перекинуться на сосуд.',
  },
  {
    id: 'ethanol',
    name: 'Этанол',
    formula: 'C₂H₅OH',
    lfl: 0.033,
    ufl: 0.19,
    autoignition: 363,
    lhv: 29.7,
    psat20: 5.85e3,
    hvap: 42300,
    molar: 0.0461,
    stoich: 0.0653,
    colour: '#cbd5a0',
    note: 'Пламя бледно-голубое, почти невидимое днём. Требует прогрева распылителя.',
  },
  {
    id: 'methanol',
    name: 'Метанол',
    formula: 'CH₃OH',
    lfl: 0.06,
    ufl: 0.365,
    autoignition: 465,
    lhv: 22.7,
    psat20: 1.29e4,
    hvap: 35200,
    molar: 0.032,
    stoich: 0.1222,
    colour: '#9ad1c0',
    note: 'Токсичен: через кожу и вдыхание. Смесь горит в очень широком диапазоне — легко «залить» форсунку.',
  },
  {
    id: 'hydrogen',
    name: 'Водород',
    formula: 'H₂',
    lfl: 0.04,
    ufl: 0.75,
    autoignition: 520,
    lhv: 120,
    psat20: 1e5,
    hvap: 904,
    molar: 0.002,
    stoich: 0.2956,
    colour: '#a7f3d0',
    note: 'Пределы горючести широчайшие: 4–75 %. Утечка не видна, пламя — бледно-голубое, ударная волна при поджиге опасна.',
  },
];

export const fuelById = (id: string): Fuel => FUELS.find((f) => f.id === id) ?? FUELS[0];

/** Давление насыщенного пара по уравнению Клаузиуса–Клапейрона */
export function saturationPressure(fuel: Fuel, T: number): number {
  const R = 8.314;
  const inv = 1 / T - 1 / T_AMB;
  return fuel.psat20 * Math.exp((-fuel.hvap / R) * inv);
}

/** Стехиометрическое массовое воздушно-топливное отношение */
/** Стехиометрическое массовое воздушно-топливное отношение (кг воздуха / кг топлива) */
export const stoichAFR = (fuel: Fuel) =>
  ((1 - fuel.stoich) * 0.02897) / (fuel.stoich * fuel.molar);

/**
 * Цвет побежалости (оксидная плёнка) по температуре стенки.
 * Реальная шкала: 200 °C — straw (соломенный), 280 °C — фиолетовый,
 * 320 °C — синий, 400 °C — серый.
 */
export function heatTint(T_C: number): string {
  if (T_C < 180) return '#8d949c';
  if (T_C < 240) return '#d9c27a';
  if (T_C < 290) return '#9a6ea8';
  if (T_C < 350) return '#4b7bd6';
  if (T_C < 420) return '#7d8790';
  return '#5b5f63';
}
