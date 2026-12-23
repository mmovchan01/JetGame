export type DataType = "cat" | "text" | "audio";

export const TYPE_NAME: Record<DataType, string> = {
  cat: "КОТИКИ",
  text: "ТЕКСТЫ",
  audio: "ЗВУК",
};

/**
 * Карта 15x10 тайлов.
 * 1 2 3 - шкафы с данными, C - чистка, G - GPU, P - прод,
 * K - кофе, T - мусорка, D - стол, p - растение, # - стена.
 */
export interface OfficeMap {
  rows: string[];
  monitor: { x: number };
  windows: number[];
  floor: [string, string, string];
}

export const MAPS: Record<"A" | "B" | "C", OfficeMap> = {
  A: {
    rows: [
      "###############",
      ".1.2.3...G.G.G.",
      "...............",
      "...............",
      "..DD..CC..DD...",
      "...............",
      "...............",
      "...............",
      "K.............P",
      "..T...DD...p...",
    ],
    monitor: { x: 104 },
    windows: [32, 64, 160, 192],
    floor: ["#5c9c86", "#559380", "#4a8573"],
  },
  B: {
    rows: [
      "###############",
      ".G.G...C.C...1.",
      ".............2.",
      ".............3.",
      "..DDDD.DDDD....",
      "...............",
      "...............",
      "P....DD.DD....K",
      "...............",
      "..p....T...G...",
    ],
    monitor: { x: 72 },
    windows: [32, 128, 176],
    floor: ["#c99d6e", "#c29566", "#b3865a"],
  },
  C: {
    rows: [
      "###############",
      "G.....1.2.3...G",
      "...............",
      "...DD.....DD...",
      "...D..CC...D...",
      "...............",
      "...D.......D...",
      "...DD..P..DD...",
      "...............",
      "K.....p.T.....G",
    ],
    monitor: { x: 40 },
    windows: [80, 112, 144, 176],
    floor: ["#7f93ad", "#788ca6", "#6a7e98"],
  },
};

export interface LevelCfg {
  n: number;
  rank: string;
  map: keyof typeof MAPS;
  types: number;
  racks: number;
  quota: number;
  patience: number;
  interval: number;
  maxTickets: number;
  trainTime: number;
  readyWindow: number;
  bugs: number;
  bugInterval: number;
  oomInterval: number;
  coffee: boolean;
  sky: "day" | "sunset" | "night";
  news: string;
}

const L = (c: LevelCfg) => c;

const LEVELS: LevelCfg[] = [
  L({ n: 1, rank: "СТАЖЁР", map: "A", types: 1, racks: 2, quota: 3, patience: 70, interval: 16, maxTickets: 2, trainTime: 6, readyWindow: 16, bugs: 0, bugInterval: 0, oomInterval: 0, coffee: false, sky: "day", news: "" }),
  L({ n: 2, rank: "ДЖУН", map: "A", types: 2, racks: 2, quota: 5, patience: 60, interval: 14, maxTickets: 3, trainTime: 7, readyWindow: 14, bugs: 0, bugInterval: 0, oomInterval: 0, coffee: true, sky: "day", news: "Теперь два типа данных: сверяйтесь с тикетом. Кофе в углу ускоряет вас." }),
  L({ n: 3, rank: "МИДЛ", map: "B", types: 2, racks: 3, quota: 6, patience: 55, interval: 13, maxTickets: 3, trainTime: 8, readyWindow: 13, bugs: 1, bugInterval: 13, oomInterval: 0, coffee: true, sky: "sunset", news: "В офисе баги. Сидят у GPU и тормозят обучение. Давите их кнопкой действия." }),
  L({ n: 4, rank: "СЕНЬОР", map: "B", types: 3, racks: 3, quota: 7, patience: 50, interval: 12, maxTickets: 4, trainTime: 8, readyWindow: 12, bugs: 1, bugInterval: 11, oomInterval: 0, coffee: true, sky: "night", news: "Третий тип данных: звук. Тикетов теперь до четырёх сразу." }),
  L({ n: 5, rank: "ТИМЛИД", map: "C", types: 3, racks: 3, quota: 8, patience: 47, interval: 11.5, maxTickets: 4, trainTime: 8, readyWindow: 11, bugs: 1, bugInterval: 12, oomInterval: 24, coffee: true, sky: "day", news: "GPU падают с OOM. Держите кнопку у красной стойки, чтобы поднять её." }),
  L({ n: 6, rank: "СТАФФ", map: "A", types: 3, racks: 3, quota: 9, patience: 43, interval: 11, maxTickets: 4, trainTime: 8, readyWindow: 10, bugs: 2, bugInterval: 9, oomInterval: 22, coffee: true, sky: "sunset", news: "Багов стало вдвое больше, а модели переобучаются быстрее." }),
  L({ n: 7, rank: "ПРИНЦИПАЛ", map: "B", types: 3, racks: 3, quota: 10, patience: 40, interval: 10.5, maxTickets: 4, trainTime: 8, readyWindow: 9, bugs: 2, bugInterval: 8, oomInterval: 18, coffee: true, sky: "night", news: "Инвесторы ждут демо. Дедлайны сжались." }),
  L({ n: 8, rank: "CTO", map: "C", types: 3, racks: 3, quota: 11, patience: 37, interval: 10, maxTickets: 4, trainTime: 8, readyWindow: 8.5, bugs: 3, bugInterval: 7, oomInterval: 16, coffee: true, sky: "night", news: "Выше только AGI. Дальше уровни бесконечны и всё быстрее." }),
];

const ORDER: (keyof typeof MAPS)[] = ["A", "B", "C"];

export function levelCfg(n: number): LevelCfg {
  if (n <= LEVELS.length) return LEVELS[n - 1];
  const k = n - LEVELS.length;
  const f = Math.pow(0.95, k);
  const base = LEVELS[LEVELS.length - 1];
  return {
    ...base,
    n,
    rank: "AGI-" + k,
    map: ORDER[k % 3],
    quota: Math.min(16, base.quota + k),
    patience: Math.max(22, base.patience * f),
    interval: Math.max(6.5, base.interval * f),
    readyWindow: Math.max(5, base.readyWindow * f),
    bugs: Math.min(5, 3 + Math.floor(k / 2)),
    bugInterval: Math.max(4, base.bugInterval * f),
    oomInterval: Math.max(9, base.oomInterval * f),
    sky: (["day", "sunset", "night"] as const)[k % 3],
    news: "Новый офис, те же проблемы. Всё ещё на 5% быстрее.",
  };
}
