// Sets items in columns that end level. Heights are only estimates here (the browser does the
// real typesetting), so this gets the columns within a line or two of each other and CSS
// stretches the items over what is left.

export interface Column<T> {
  items: T[];
  fr: number; // share of the width, relative to the other columns
}

// The page's text width, and the space either side of a column rule.
export const PAGE_W = 1152;
export const GUTTER = 32;

const NARROWEST = 0.82; // of an equal share; a narrower column reads badly
const WIDEST = 1.3;
const FEW = 4; // fewer items than this are set in columns only if they come out level
const STRAIN = 2; // more are set in columns even when they must stretch this much past their give
const TRIES = 3000; // ways to deal a list that are worth trying one by one

// Lines a text takes when set in a column of this width. Cyrillic runs wider than Latin.
export function lines(text: string, size: number, width: number): number {
  return rows(ems(text), size, width);
}
// The same in two steps, for a text that is set at many widths: how long it is, in ems, and the
// lines that takes.
export const ems = (text: string) => text.length * (/[Ѐ-ӿ]/.test(text) ? 0.53 : 0.465);
// The length of a headline, which is set in pixel faces: narrower, and Cyrillic about as wide as Latin.
export const headEms = (text: string) => text.length * 0.38;
export const rows = (length: number, size: number, width: number) => Math.ceil((length * size) / width);

// The first of `counts` that gives level columns; undefined when none does. `give` is how far an
// item can be stretched, in px, without it showing. Items keep their order within a column, and
// the column with the first item comes first.
export function columns<T>(list: T[], counts: number[], height: (it: T, width: number) => number, give: (it: T) => number): Column<T>[] | undefined {
  const tried = counts
    .filter((n) => n <= list.length)
    .map((n) => deals(list, n, height).map((cols) => level(cols, height, give)).reduce((a, b) => (b.strain < a.strain ? b : a)));
  const best = tried.find((t) => t.strain <= 1) ?? tried.reduce((a, b) => (b.strain < a.strain ? b : a), { cols: [], strain: Infinity });
  if (best.strain > (list.length < FEW ? 1 : STRAIN)) return undefined;
  return best.cols
    .map((c) => ({ ...c, items: list.filter((it) => c.items.includes(it)) }))
    .sort((a, b) => list.indexOf(a.items[0]) - list.indexOf(b.items[0]));
}

const widths = (frs: number[]) => {
  const total = frs.reduce((a, b) => a + b, 0);
  return frs.map((fr) => ((PAGE_W - GUTTER * (frs.length - 1)) * fr) / total);
};

// The ways of dealing a list into n columns that come nearest to level at equal widths. A short
// list is tried every way; for a long one a single good deal is near enough.
function deals<T>(list: T[], n: number, height: (it: T, width: number) => number): T[][][] {
  if (n ** (list.length - 1) > TRIES) return [deal(list, n, height)];
  const w = widths(Array(n).fill(1))[0];
  const hs = list.map((it) => height(it, w));
  const found: { code: number; apart: number }[] = [];
  for (let code = 0; code < n ** (list.length - 1); code++) {
    const tall = Array(n).fill(0);
    tall[0] = hs[0];
    for (let i = 1, c = code; i < list.length; i++, c = Math.floor(c / n)) tall[c % n] += hs[i];
    if (Math.min(...tall) > 0) found.push({ code, apart: Math.max(...tall) - Math.min(...tall) });
  }
  return found
    .sort((a, b) => a.apart - b.apart)
    .slice(0, 4)
    .map(({ code }) => {
      const cols: T[][] = Array.from({ length: n }, () => []);
      list.forEach((it, i) => cols[i ? Math.floor(code / n ** (i - 1)) % n : 0].push(it));
      return cols;
    });
}

// Tallest first into the shortest column, then swap and move items while that evens them out.
function deal<T>(list: T[], n: number, height: (it: T, width: number) => number): T[][] {
  const w = widths(Array(n).fill(1))[0];
  const h = new Map(list.map((it) => [it, height(it, w)]));
  const tall = (c: T[]) => c.reduce((a, it) => a + h.get(it)!, 0);
  const cols: T[][] = Array.from({ length: n }, () => []);
  for (const it of [...list].sort((a, b) => h.get(b)! - h.get(a)!)) cols.reduce((a, b) => (tall(b) < tall(a) ? b : a)).push(it);
  for (let pass = 0; pass < 40; pass++) {
    const hi = cols.reduce((a, b) => (tall(b) > tall(a) ? b : a));
    const lo = cols.reduce((a, b) => (tall(b) < tall(a) ? b : a));
    const gap = tall(hi) - tall(lo);
    let best: { x: T; y?: T; gap: number } | undefined;
    for (const x of hi)
      for (const y of [undefined, ...lo]) {
        if (!y && hi.length === 1) continue;
        const left = Math.abs(gap - 2 * (h.get(x)! - (y ? h.get(y)! : 0)));
        if (left < (best?.gap ?? gap) - 1) best = { x, y, gap: left };
      }
    if (!best) break;
    const { x, y } = best;
    hi.splice(hi.indexOf(x), 1);
    lo.push(x);
    if (y) hi.push(...lo.splice(lo.indexOf(y), 1));
  }
  return cols;
}

// Widen the columns that run long and narrow the ones that run short until they end level.
// `strain` is how far the worst column must stretch, as a share of what its items can take.
function level<T>(cols: T[][], height: (it: T, width: number) => number, give: (it: T) => number): { cols: Column<T>[]; strain: number } {
  let frs: number[] = cols.map(() => 1);
  let best = { frs, strain: Infinity };
  const room = cols.map((c) => c.reduce((a, it) => a + give(it), 0));
  for (let i = 0; i < 12; i++) {
    const w = widths(frs);
    const hs = cols.map((c, k) => c.reduce((a, it) => a + height(it, w[k]), 0));
    const strain = Math.max(...hs.map((h, k) => (Math.max(...hs) - h) / room[k]));
    if (strain < best.strain) best = { frs, strain };
    const mean = hs.reduce((a, b) => a + b, 0) / hs.length;
    frs = frs.map((fr, k) => Math.min(WIDEST, Math.max(NARROWEST, fr * (hs[k] / mean) ** 0.5)));
  }
  return { strain: best.strain, cols: cols.map((items, k) => ({ items, fr: Math.round(best.frs[k] * 1000) / 1000 })) };
}
