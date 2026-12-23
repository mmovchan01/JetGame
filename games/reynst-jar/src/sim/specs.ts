/** Справочные данные: топлива и ёмкости. Все величины в СИ, если не указано иное. */

export type FuelId = "ipa" | "gasoline" | "butane";
export type ContainerId = "glass" | "alu" | "tin";

export interface FuelSpec {
  id: FuelId;
  name: string;
  short: string;
  liquid: boolean;
  /** стехиометрическое отношение воздух/топливо по массе */
  afr: number;
  /** низшая теплота сгорания, Дж/кг */
  lhv: number;
  /** молярная масса паров, кг/моль */
  molar: number;
  /** теплота испарения, Дж/кг */
  hfg: number;
  /** эффективная температура кипения, К */
  boil: number;
  /** молярная теплота в уравнении Клапейрона — Клаузиуса, Дж/моль */
  hMol: number;
  /** плотность жидкости, кг/м³ */
  rho: number;
  cLiq: number;
  /** пределы воспламенения при 20 °C в единицах φ */
  phiLean: number;
  phiRich: number;
  /** предел богатого срыва в пульсирующем режиме (горячие продукты расширяют пределы) */
  phiRunRich: number;
  /** максимальная нормальная скорость пламени, м/с */
  sl: number;
  /** склонность к саже 0..1 */
  soot: number;
  color: [number, number, number];
}

export const FUELS: Record<FuelId, FuelSpec> = {
  ipa: {
    id: "ipa",
    name: "Изопропиловый спирт",
    short: "Спирт",
    liquid: true,
    afr: 10.4,
    lhv: 30.4e6,
    molar: 0.0601,
    hfg: 665e3,
    boil: 355.4,
    hMol: 44e3,
    rho: 786,
    cLiq: 2600,
    phiLean: 0.48,
    phiRich: 2.7,
    phiRunRich: 3.0,
    sl: 0.4,
    soot: 0.25,
    color: [0.75, 0.88, 0.95],
  },
  gasoline: {
    id: "gasoline",
    name: "Бензин АИ-92",
    short: "Бензин",
    liquid: true,
    afr: 14.7,
    lhv: 43.4e6,
    molar: 0.085,
    hfg: 350e3,
    boil: 330,
    hMol: 30e3,
    rho: 740,
    cLiq: 2200,
    phiLean: 0.6,
    phiRich: 3.4,
    phiRunRich: 3.4,
    sl: 0.38,
    soot: 1,
    color: [0.95, 0.72, 0.28],
  },
  butane: {
    id: "butane",
    name: "Бутан (газ)",
    short: "Бутан",
    liquid: false,
    afr: 15.4,
    lhv: 45.7e6,
    molar: 0.0581,
    hfg: 0,
    boil: 272,
    hMol: 22e3,
    rho: 0,
    cLiq: 0,
    phiLean: 0.55,
    phiRich: 2.7,
    phiRunRich: 3.0,
    sl: 0.42,
    soot: 0.6,
    color: [0.7, 0.8, 1],
  },
};

export interface ContainerSpec {
  id: ContainerId;
  name: string;
  short: string;
  volMin: number;
  volMax: number;
  volDef: number;
  /** высота / радиус */
  aspect: number;
  /** толщина стенки, м */
  wall: number;
  rho: number;
  cWall: number;
  kWall: number;
  /** степень черноты наружной поверхности */
  eps: number;
  /** паспортный предел избыточного давления (холодная банка), Па */
  burst: number;
  /** температура, при которой стенка теряет форму, К */
  meltK: number;
  /** наибольшее отверстие, которое помещается в крышку, доля диаметра */
  holeFrac: number;
}

export const CONTAINERS: Record<ContainerId, ContainerSpec> = {
  glass: {
    id: "glass",
    name: "Стеклянная банка с крышкой",
    short: "Стекло",
    volMin: 0.25,
    volMax: 1.0,
    volDef: 0.5,
    aspect: 2.75,
    wall: 0.003,
    rho: 2500,
    cWall: 840,
    kWall: 1.05,
    eps: 0.9,
    burst: 1.7e5,
    meltK: 900,
    holeFrac: 0.5,
  },
  alu: {
    id: "alu",
    name: "Алюминиевая банка",
    short: "Алюминий",
    volMin: 0.25,
    volMax: 0.5,
    volDef: 0.33,
    aspect: 3.5,
    wall: 0.00012,
    rho: 2700,
    cWall: 920,
    kWall: 160,
    eps: 0.35,
    burst: 6.2e5,
    meltK: 890,
    holeFrac: 0.6,
  },
  tin: {
    id: "tin",
    name: "Жестяная консервная банка",
    short: "Жесть",
    volMin: 0.2,
    volMax: 0.85,
    volDef: 0.42,
    aspect: 2.9,
    wall: 0.00024,
    rho: 7850,
    cWall: 490,
    kWall: 50,
    eps: 0.55,
    burst: 2.6e5,
    meltK: 1420,
    holeFrac: 0.6,
  },
};

export interface EngineConfig {
  container: ContainerId;
  /** литры */
  volume: number;
  /** мм */
  hole: number;
  /** мм, патрубок сверх толщины крышки */
  tube: number;
  fuel: FuelId;
}

export const DEFAULT_CONFIG: EngineConfig = {
  container: "glass",
  volume: 0.5,
  hole: 13,
  tube: 0,
  fuel: "ipa",
};

export interface Geometry {
  V: number;
  R: number;
  H: number;
  A: number;
  d: number;
  /** физическая длина канала */
  L: number;
  /** эффективная длина с концевыми поправками */
  Leff: number;
  sideArea: number;
}

export const LID_THICKNESS = 0.0006;

export function geometryOf(cfg: EngineConfig): Geometry {
  const s = CONTAINERS[cfg.container];
  const V = cfg.volume * 1e-3;
  const R = Math.cbrt(V / (Math.PI * s.aspect));
  const H = R * s.aspect;
  const d = cfg.hole * 1e-3;
  const A = (Math.PI * d * d) / 4;
  const L = LID_THICKNESS + cfg.tube * 1e-3;
  return { V, R, H, A, d, L, Leff: L + 0.75 * d, sideArea: 2 * Math.PI * R * H };
}

export function maxHole(cfg: EngineConfig): number {
  const s = CONTAINERS[cfg.container];
  const R = Math.cbrt((cfg.volume * 1e-3) / (Math.PI * s.aspect));
  return Math.floor(Math.min(32, 2 * R * 1000 * s.holeFrac));
}
