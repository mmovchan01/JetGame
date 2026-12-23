export const R = 8.314;
export const P_ATM = 101325;

export type FuelId = "methanol" | "ethanol" | "isopropanol" | "acetone" | "petrol";

export interface Fuel {
  id: FuelId;
  name: string;
  formula: string;
  molar: number; // кг/моль
  density: number; // кг/м³
  lhv: number; // Дж/моль, низшая теплота сгорания
  lfl: number; // нижний предел воспламенения, доля по объёму
  ufl: number;
  stoich: number;
  antoine: [number, number, number]; // мм рт. ст., °C
  core: [number, number, number]; // цвет пламени (линейный RGB)
  tip: [number, number, number];
  soot: number; // 0..1
  liquid: string; // цвет жидкости
  note: string;
}

export const FUELS: Record<FuelId, Fuel> = {
  methanol: {
    id: "methanol", name: "Метанол", formula: "CH₃OH", molar: 0.03204, density: 792, lhv: 638e3,
    lfl: 0.06, ufl: 0.36, stoich: 0.123, antoine: [8.08097, 1582.271, 239.726],
    core: [0.16, 0.34, 1.0], tip: [0.45, 0.3, 1.0], soot: 0.02, liquid: "#dfeeff",
    note: "Лучше всего пульсирует. Пламя почти не видно на свету. Ядовит.",
  },
  ethanol: {
    id: "ethanol", name: "Этанол", formula: "C₂H₅OH", molar: 0.04607, density: 789, lhv: 1235e3,
    lfl: 0.033, ufl: 0.19, stoich: 0.065, antoine: [8.20417, 1642.89, 230.3],
    core: [0.14, 0.3, 1.0], tip: [0.9, 0.42, 0.55], soot: 0.14, liquid: "#e8f2ee",
    note: "Голубое пламя с редкими жёлтыми языками. Надёжен в тепле.",
  },
  isopropanol: {
    id: "isopropanol", name: "Изопропанол", formula: "C₃H₇OH", molar: 0.0601, density: 786, lhv: 1830e3,
    lfl: 0.02, ufl: 0.127, stoich: 0.0445, antoine: [8.11778, 1580.92, 219.61],
    core: [0.22, 0.34, 1.0], tip: [1.0, 0.5, 0.14], soot: 0.4, liquid: "#e4f0f6",
    note: "Летит хуже метанола, пламя с жёлтой копотью.",
  },
  acetone: {
    id: "acetone", name: "Ацетон", formula: "C₃H₆O", molar: 0.05808, density: 784, lhv: 1660e3,
    lfl: 0.025, ufl: 0.128, stoich: 0.0497, antoine: [7.11714, 1210.595, 229.664],
    core: [0.45, 0.35, 0.8], tip: [1.0, 0.46, 0.08], soot: 0.7, liquid: "#f2f2e6",
    note: "Слишком летуч: смесь в банке почти всегда переобогащена.",
  },
  petrol: {
    id: "petrol", name: "Бензин", formula: "≈C₆H₁₄", molar: 0.086, density: 710, lhv: 3855e3,
    lfl: 0.012, ufl: 0.075, stoich: 0.022, antoine: [6.87024, 1168.72, 224.21],
    core: [1.0, 0.5, 0.1], tip: [1.0, 0.26, 0.03], soot: 1, liquid: "#f0d37a",
    note: "Коптит и не пульсирует: паров слишком много для воздуха в банке.",
  },
};

export function vaporFraction(f: Fuel, T: number): number {
  const [A, B, C] = f.antoine;
  const mmHg = Math.pow(10, A - B / (C + T - 273.15));
  return Math.min(0.95, mmHg / 760);
}

export type VesselId = "j025" | "j05" | "j1" | "j3" | "can";

export interface Vessel {
  id: VesselId;
  name: string;
  volume: number; // м³
  radius: number; // внутренний радиус, м
  height: number; // высота корпуса, м
  wall: number; // толщина стенки, м
  mass: number; // кг
  k: number; // теплопроводность, Вт/(м·К)
  cp: number; // Дж/(кг·К)
  metal: boolean;
}

export const VESSELS: Record<VesselId, Vessel> = {
  j025: { id: "j025", name: "0,25 л", volume: 0.29e-3, radius: 0.034, height: 0.082, wall: 0.0025, mass: 0.19, k: 1, cp: 840, metal: false },
  j05: { id: "j05", name: "0,5 л", volume: 0.54e-3, radius: 0.04, height: 0.112, wall: 0.003, mass: 0.3, k: 1, cp: 840, metal: false },
  j1: { id: "j1", name: "1 л", volume: 1.05e-3, radius: 0.05, height: 0.138, wall: 0.0035, mass: 0.52, k: 1, cp: 840, metal: false },
  j3: { id: "j3", name: "3 л", volume: 3.1e-3, radius: 0.074, height: 0.186, wall: 0.0045, mass: 1.25, k: 1, cp: 840, metal: false },
  can: { id: "can", name: "Жестянка", volume: 0.35e-3, radius: 0.033, height: 0.104, wall: 0.00025, mass: 0.06, k: 50, cp: 480, metal: true },
};
