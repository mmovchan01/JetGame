/** Справочные данные: ёмкости и топлива. Все величины в СИ, если не указано иное. */

export type ContainerId = "glass" | "alu" | "tin";
export type FuelId = "ipa" | "petrol" | "butane";

export interface ContainerSize {
  label: string;
  /** внутренний радиус, м */
  r: number;
  /** внутренняя высота, м */
  h: number;
  /** масса стенок, кг */
  mass: number;
}

export interface ContainerSpec {
  id: ContainerId;
  name: string;
  note: string;
  sizes: ContainerSize[];
  /** толщина стенки, м */
  t: number;
  /** удельная теплоёмкость, Дж/(кг·К) */
  c: number;
  /** теплопроводность стенки, Вт/(м·К) */
  k: number;
  emissivity: number;
  /** избыточное давление разрушения на холодную, Па */
  burst: number;
  /** температура начала потери прочности и полной потери, К */
  softStart: number;
  softEnd: number;
}

export const CONTAINERS: Record<ContainerId, ContainerSpec> = {
  glass: {
    id: "glass",
    name: "Стеклянная банка",
    note: "Видно горение. Боится теплового удара.",
    sizes: [
      { label: "250 мл", r: 0.0305, h: 0.0856, mass: 0.15 },
      { label: "370 мл", r: 0.035, h: 0.0962, mass: 0.19 },
      { label: "720 мл", r: 0.0425, h: 0.1269, mass: 0.3 },
    ],
    t: 0.0026,
    c: 840,
    k: 1.0,
    emissivity: 0.9,
    burst: 3.2e5,
    softStart: 700,
    softEnd: 900,
  },
  alu: {
    id: "alu",
    name: "Алюминиевая банка",
    note: "Держит давление, но быстро плавится.",
    sizes: [
      { label: "250 мл", r: 0.0262, h: 0.1159, mass: 0.011 },
      { label: "330 мл", r: 0.0325, h: 0.0995, mass: 0.013 },
      { label: "500 мл", r: 0.0325, h: 0.1507, mass: 0.017 },
    ],
    t: 0.0001,
    c: 900,
    k: 160,
    emissivity: 0.3,
    burst: 6.2e5,
    softStart: 420,
    softEnd: 900,
  },
  tin: {
    id: "tin",
    name: "Жестяная банка",
    note: "Терпит нагрев докрасна. Слабое место — закатка.",
    sizes: [
      { label: "210 мл", r: 0.0325, h: 0.0633, mass: 0.034 },
      { label: "425 мл", r: 0.0365, h: 0.1015, mass: 0.055 },
      { label: "850 мл", r: 0.0495, h: 0.1104, mass: 0.1 },
    ],
    t: 0.0002,
    c: 460,
    k: 50,
    emissivity: 0.6,
    burst: 3.9e5,
    softStart: 750,
    softEnd: 1350,
  },
};

export interface FuelSpec {
  id: FuelId;
  name: string;
  short: string;
  note: string;
  liquid: boolean;
  /** молярная масса, кг/моль */
  M: number;
  /** низшая теплота сгорания, Дж/кг */
  lhv: number;
  /** стехиометрическое отношение воздух/топливо по массе */
  afr: number;
  /** пределы воспламенения в единицах φ при 293 К */
  phiL: number;
  phiU: number;
  /** нормальная скорость пламени при 293 К, м/с */
  sl: number;
  /** плотность жидкости, кг/м³ */
  rho: number;
  /** теплота испарения, Дж/кг */
  lv: number;
  /** параметры Клаузиуса — Клапейрона: psat = 1 атм · exp(-B(1/T - 1/Tb)) */
  B: number;
  Tb: number;
  /** склонность к саже 0..1 */
  soot: number;
  /** дозировка: мл жидкости или мл газа при н. у. */
  doseMin: number;
  doseMax: number;
  doseStep: number;
  doseDefault: number;
}

export const FUELS: Record<FuelId, FuelSpec> = {
  ipa: {
    id: "ipa",
    name: "Изопропиловый спирт",
    short: "ИПС",
    note: "При 20 °C пары сами дают φ ≈ 1. Самый послушный.",
    liquid: true,
    M: 0.0601,
    lhv: 30.4e6,
    afr: 10.3,
    phiL: 0.45,
    phiU: 2.9,
    sl: 0.41,
    rho: 786,
    lv: 7.4e5,
    B: 5230,
    Tb: 355.5,
    soot: 0.25,
    doseMin: 0,
    doseMax: 15,
    doseStep: 0.05,
    doseDefault: 4,
  },
  petrol: {
    id: "petrol",
    name: "Бензин",
    short: "Бензин",
    note: "Очень летуч: лишняя капля — и смесь переобогащена.",
    liquid: true,
    M: 0.078,
    lhv: 43.5e6,
    afr: 14.7,
    phiL: 0.6,
    phiU: 3.6,
    sl: 0.4,
    rho: 740,
    lv: 3.5e5,
    B: 3300,
    Tb: 323,
    soot: 1,
    doseMin: 0,
    doseMax: 10,
    doseStep: 0.01,
    doseDefault: 0.06,
  },
  butane: {
    id: "butane",
    name: "Бутан из баллона",
    short: "Бутан",
    note: "Газ. После пуска смесь держит вентиль подачи.",
    liquid: false,
    M: 0.0581,
    lhv: 45.7e6,
    afr: 15.5,
    phiL: 0.57,
    phiU: 2.9,
    sl: 0.42,
    rho: 2.42,
    lv: 0,
    B: 1,
    Tb: 272,
    soot: 0.55,
    doseMin: 0,
    doseMax: 80,
    doseStep: 0.5,
    doseDefault: 14,
  },
};

export interface EngineConfig {
  container: ContainerId;
  size: number;
  /** диаметр отверстия, мм */
  holeMm: number;
  /** длина патрубка над крышкой, мм */
  neckMm: number;
  fuel: FuelId;
  /** мл */
  dose: number;
  /** начальная температура банки и топлива, °C (фокус с морозилкой) */
  startC: number;
}

export const DEFAULT_CONFIG: EngineConfig = {
  container: "glass",
  size: 1,
  holeMm: 13,
  neckMm: 0,
  fuel: "ipa",
  dose: 4,
  startC: 20,
};
