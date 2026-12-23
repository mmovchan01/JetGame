import type { Run } from "./world";

export interface Goal {
  id: string;
  title: string;
  hint: string;
  group: "Банка" | "Труба" | "Турбина";
}

export const GOALS: Goal[] = [
  { id: "first", group: "Банка", title: "Первая вспышка", hint: "Налейте топливо, взболтайте и подожгите" },
  { id: "pulse", group: "Банка", title: "Банка дышит", hint: "Добейтесь 20 пульсаций подряд" },
  { id: "scale", group: "Банка", title: "Весы не врут", hint: "Покажите на весах 25 гс тяги" },
  { id: "cart", group: "Банка", title: "Поехали!", hint: "Прокатите тележку на 1,5 м" },
  { id: "long", group: "Банка", title: "Марафон", hint: "20 секунд непрерывных пульсаций" },
  { id: "freq", group: "Банка", title: "Жужжалка", hint: "Частота не ниже 36 Гц" },
  { id: "giant", group: "Банка", title: "Трёхлитровый гигант", hint: "Заставьте пульсировать банку 3 л" },
  { id: "tin", group: "Банка", title: "Из консервной банки", hint: "Заставьте пульсировать жестянку" },
  { id: "boom", group: "Банка", title: "Сопромат на практике", hint: "Сорвите крышку или разбейте что-нибудь" },
  { id: "pipe", group: "Труба", title: "Труба поёт", hint: "Запустите бесклапанный двигатель" },
  { id: "glow", group: "Труба", title: "Красное каление", hint: "Раскалите камеру выше 630 °C" },
  { id: "thrust", group: "Турбина", title: "Сто ньютонов", hint: "Выведите турбину на 95 Н и больше" },
  { id: "ab", group: "Турбина", title: "Форсаж", hint: "Зажгите форсажную камеру" },
  { id: "manual", group: "Турбина", title: "Бортинженер", hint: "Запустите турбину вручную, без автозапуска" },
];

export function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem("jet." + key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, v: unknown) {
  try {
    localStorage.setItem("jet." + key, JSON.stringify(v));
  } catch {
    /* приватный режим: играем без сохранений */
  }
}

export const loadJournal = () => load<Run[]>("journal", []);
