import type { Drawing, DrawnPart } from '../templates/types';

// ── The sticker drawer ───────────────────────────────────────────────────────
// Drawn here rather than collected: every one is ours, takes the invitation's
// own two colours, and weighs a few hundred bytes. Most are made of one leaf or
// petal, turned — which is also why they look like one hand drew them.

const r = (n: number) => Math.round(n * 10) / 10;
const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (x: number, y: number, len: number, deg: number): [number, number] => [r(x + Math.cos(rad(deg)) * len), r(y + Math.sin(rad(deg)) * len)];

/** A leaf or a petal from (x, y), `len` long, `wide` across, pointing `deg`. */
function leaf(x: number, y: number, len: number, wide: number, deg: number, belly = 0.5): string {
  const tip = at(x, y, len, deg);
  const mid = at(x, y, len * belly, deg);
  const a = at(mid[0], mid[1], wide, deg - 90);
  const b = at(mid[0], mid[1], wide, deg + 90);
  return `M${r(x)} ${r(y)}Q${a[0]} ${a[1]} ${tip[0]} ${tip[1]}Q${b[0]} ${b[1]} ${r(x)} ${r(y)}z`;
}
/** A rounded petal: narrow at the heart of the flower, full at the end. */
function petal(x: number, y: number, len: number, wide: number, deg: number): string {
  const a1 = at(x, y, len * 0.45, deg - wide); const a2 = at(x, y, len * 1.12, deg - wide * 0.8);
  const b1 = at(x, y, len * 0.45, deg + wide); const b2 = at(x, y, len * 1.12, deg + wide * 0.8);
  const tip = at(x, y, len, deg);
  return `M${r(x)} ${r(y)}C${a1[0]} ${a1[1]} ${a2[0]} ${a2[1]} ${tip[0]} ${tip[1]}C${b2[0]} ${b2[1]} ${b1[0]} ${b1[1]} ${r(x)} ${r(y)}z`;
}
const round = (n: number, fn: (deg: number, i: number) => string, from = 0): string =>
  Array.from({ length: n }, (_, i) => fn(from + (360 / n) * i, i)).join('');
const dot = (x: number, y: number, rr: number): string => `M${r(x - rr)} ${r(y)}a${rr} ${rr} 0 1 0 ${r(rr * 2)} 0a${rr} ${rr} 0 1 0 ${r(-rr * 2)} 0z`;
const star = (x: number, y: number, n: number, out: number, inn: number, turn = -90): string =>
  `M${Array.from({ length: n * 2 }, (_, i) => at(x, y, i % 2 ? inn : out, turn + (180 / n) * i).join(' ')).join('L')}z`;
const spark = (x: number, y: number, s: number): string => `M${x} ${r(y - s)}Q${r(x + s * 0.14)} ${r(y - s * 0.14)} ${r(x + s)} ${y}Q${r(x + s * 0.14)} ${r(y + s * 0.14)} ${x} ${r(y + s)}Q${r(x - s * 0.14)} ${r(y + s * 0.14)} ${r(x - s)} ${y}Q${r(x - s * 0.14)} ${r(y - s * 0.14)} ${x} ${r(y - s)}z`;
const heart = (x: number, y: number, s: number): string => `M${x} ${r(y + s)}C${r(x - s * 1.5)} ${r(y)} ${r(x - s * 1.1)} ${r(y - s * 1.1)} ${r(x - s * 0.5)} ${r(y - s * 0.95)}C${r(x - s * 0.2)} ${r(y - s * 0.9)} ${x} ${r(y - s * 0.65)} ${x} ${r(y - s * 0.45)}C${x} ${r(y - s * 0.65)} ${r(x + s * 0.2)} ${r(y - s * 0.9)} ${r(x + s * 0.5)} ${r(y - s * 0.95)}C${r(x + s * 1.1)} ${r(y - s * 1.1)} ${r(x + s * 1.5)} ${r(y)} ${x} ${r(y + s)}z`;

const pic = (parts: (DrawnPart | string)[], w = 100, h = 100): Drawing =>
  ({ w, h, parts: parts.map((p) => (typeof p === 'string' ? { d: p } : p)) });

/** Leaves in pairs along a gentle stem. */
function sprig(n: number, len: number, wide: number): DrawnPart[] {
  const along = (t: number): [number, number, number] => [r(12 + 76 * t), r(62 - 34 * Math.sin(t * Math.PI * 0.62)), -32 + 34 * t];
  const leaves = Array.from({ length: n }, (_, i) => {
    const [x, y, turn] = along(0.12 + (0.8 * i) / n);
    const k = 1 - i / (n * 1.9);
    return leaf(x, y, len * k, wide * k, turn - 52) + leaf(x, y, len * k * 0.92, wide * k, turn + 50);
  }).join('');
  const [ex, ey, et] = along(0.93);
  return [{ d: `M12 62Q${along(0.4)[0]} ${along(0.4)[1] - 6} ${ex} ${ey}`, s: 1.3 }, { d: leaves + leaf(ex, ey, len * 0.6, wide * 0.6, et) }];
}

const rose = (x: number, y: number, s: number): DrawnPart[] => [
  { d: round(6, (d) => petal(x, y, s, 34, d), 12), b: 1, o: 0.5 },
  { d: round(5, (d) => petal(x, y, s * 0.74, 38, d), 40), b: 1, o: 0.7 },
  { d: round(4, (d) => petal(x, y, s * 0.46, 46, d), 10), b: 1 },
  { d: round(5, (d) => dot(...at(x, y, s * 0.1, d), r(s * 0.045))) },
];

export const STICKER_GROUPS = ['flowers', 'love', 'party', 'east', 'shapes'] as const;
export type StickerGroup = (typeof STICKER_GROUPS)[number];
export type Sticker = { key: string; group: StickerGroup; drawing: Drawing };
const s = (key: string, group: StickerGroup, drawing: Drawing): Sticker => ({ key, group, drawing });

export const STICKERS: Sticker[] = [
  // ── Flowers ──
  s('rose', 'flowers', pic([{ d: leaf(50, 52, 47, 12, 35) + leaf(50, 52, 47, 12, 145) + leaf(50, 52, 44, 11, -95), o: 0.9 }, ...rose(50, 46, 33)])),
  s('daisy', 'flowers', pic([{ d: round(13, (d) => leaf(50, 50, 44, 8, d, 0.62)), b: 1 }, dot(50, 50, 10)])),
  s('blossom', 'flowers', pic([{ d: round(5, (d) => petal(50, 50, 42, 36, d), -90), b: 1 }, { d: round(10, (d) => `M50 50L${at(50, 50, 17, d).join(' ')}`, 6), s: 1.1 }, round(10, (d) => dot(...at(50, 50, 18.5, d), 1.8), 6)])),
  s('sprig', 'flowers', pic(sprig(6, 21, 6.5), 100, 84)),
  s('olive', 'flowers', pic([...sprig(7, 24, 3.8), { d: dot(38, 52, 3.4) + dot(57, 44, 3.2) + dot(72, 24, 2.9), b: 1 }], 100, 84)),
  s('lavender', 'flowers', pic([{ d: 'M50 98Q47 60 51 12', s: 1.3 }, { d: Array.from({ length: 8 }, (_, i) => leaf(50, 12 + i * 6.6, 8.5, 3.4, -38) + leaf(50, 12 + i * 6.6, 8.5, 3.4, -142)).join('') + leaf(51, 12, 10, 3, -90), b: 1 }, leaf(49, 90, 24, 3.5, -62) + leaf(49, 92, 22, 3.5, -120)])),
  s('tulip', 'flowers', pic([{ d: 'M50 98Q51 70 50 46', s: 1.7 }, leaf(50, 94, 42, 8, -66) + leaf(50, 96, 38, 8, -117), { d: 'M50 50C30 50 29 26 33 10C40 14 45 20 50 8C55 20 60 14 67 10C71 26 70 50 50 50z', b: 1 }, { d: 'M50 48C42 38 42 22 50 8C58 22 58 38 50 48z', o: 0.4 }])),
  s('bouquet', 'flowers', pic([{ d: leaf(50, 60, 46, 8, -150) + leaf(50, 60, 46, 8, -30) + leaf(50, 60, 50, 8, -118) + leaf(50, 60, 50, 8, -62) + leaf(50, 60, 52, 8, -90) }, ...rose(34, 45, 17), ...rose(66, 45, 17), ...rose(50, 34, 19), { d: 'M50 62L38 96M50 62L50 98M50 62L62 96', s: 1.5 }, { d: leaf(50, 69, 20, 8, 168) + leaf(50, 69, 20, 8, 12) + leaf(50, 69, 20, 4, 118) + leaf(50, 69, 20, 4, 62), b: 1 }])),
  s('wreath', 'flowers', pic([{ d: round(22, (d) => leaf(...at(50, 50, 37, d), 15, 4.6, d + 68) + leaf(...at(50, 50, 37, d + 6), 13, 4.2, d + 118)) }, { d: round(6, (d) => dot(...at(50, 50, 39, d), 2.5), 15), b: 1 }])),
  s('corner', 'flowers', pic([{ d: 'M8 8Q20 40 14 92M8 8Q40 20 92 14', s: 1.2 }, { d: [22, 36, 50, 64, 78].map((v, i) => leaf(13 + i * 0.6, v, 17 - i * 1.6, 5, 20) + leaf(v, 13 + i * 0.6, 17 - i * 1.6, 5, 70) + leaf(14, v + 6, 13 - i, 4, 150) + leaf(v + 6, 14, 13 - i, 4, -60)).join('') }, ...rose(17, 17, 15)])),
  // ── Love ──
  s('heart', 'love', pic([heart(50, 49, 42)])),
  s('heart-line', 'love', pic([{ d: heart(50, 49, 40), s: 2.4 }])),
  s('hearts', 'love', pic([heart(37, 58, 29), { d: heart(72, 30, 19), b: 1 }])),
  s('rings', 'love', pic([{ d: dot(37, 46, 24), s: 4 }, { d: dot(63, 46, 24), s: 4, b: 1 }, { d: 'M63 8l8 7l-8 10l-8-10z', b: 1 }], 100, 76)),
  s('bow', 'love', pic([{ d: 'M50 40C34 14 8 12 7 30C6 50 32 52 50 40zM50 40C66 14 92 12 93 30C94 50 68 52 50 40z', b: 1 }, { d: 'M47 44C40 60 34 74 24 88L34 84L38 94C46 78 50 62 51 46zM53 44C60 60 66 74 76 88L66 84L62 94C54 78 50 62 49 46z', b: 1, o: 0.75 }, dot(50, 40, 8.5)])),
  s('infinity', 'love', pic([{ d: 'M50 25C36 4 8 6 8 25S36 46 50 25S92 6 92 25S64 46 50 25z', s: 3.4 }], 100, 50)),
  s('envelope', 'love', pic([{ d: 'M8 14H92V76H8z', b: 1 }, { d: 'M8 14L50 49L92 14M8 76L38 39M92 76L62 39', s: 1.6 }, heart(50, 52, 9)], 100, 88)),
  // ── Party ──
  s('balloons', 'party', pic([{ d: 'M34 8C18 8 12 24 16 36C19 46 28 54 34 56C40 54 49 46 52 36C56 24 50 8 34 8z' }, { d: 'M66 18C52 18 47 32 50 43C53 52 60 58 66 60C72 58 79 52 82 43C85 32 80 18 66 18z', b: 1 }, { d: 'M34 56Q38 78 50 97M66 60Q60 80 50 97', s: 1.1 }])),
  s('gift', 'party', pic([{ d: 'M14 44H86V92H14z', b: 1 }, 'M9 30H91V46H9z', { d: 'M44 30H56V92H44z' }, { d: 'M50 30C40 8 20 8 22 20C24 29 40 30 50 30zM50 30C60 8 80 8 78 20C76 29 60 30 50 30z', s: 3.6 }])),
  s('cake', 'party', pic([{ d: 'M14 56H86V90H14z', b: 1 }, { d: 'M26 34H74V56H26z', b: 1, o: 0.75 }, 'M14 56q6 12 12 0q6 12 12 0q6 12 12 0q6 12 12 0q6 12 12 0q6 12 12 0V52H14zM26 34q6 9 12 0q6 9 12 0q6 9 12 0q6 9 12 0V30H26zM8 90H92V94H8z', { d: 'M38 30V17M50 30V15M62 30V17', s: 2.2 }, leaf(38, 16, 9, 3.4, -90) + leaf(50, 14, 9, 3.4, -90) + leaf(62, 16, 9, 3.4, -90)])),
  s('glasses', 'party', pic([{ d: 'M20 12L44 6L47 34C48 46 30 50 25 39zM80 12L56 6L53 34C52 46 70 50 75 39z', s: 1.9 }, { d: 'M22.5 24L46 19L47 34C47 45 31 49 26 39zM77.5 24L54 19L53 34C53 45 69 49 74 39z', b: 1 }, { d: 'M37 46L43 80M33 84L54 79M63 46L57 80M67 84L46 79', s: 1.9 }, spark(50, 5, 5)])),
  s('crown', 'party', pic(['M10 70L6 22L30 44L50 10L70 44L94 22L90 70z', { d: 'M10 75H90V82H10z' }, { d: dot(50, 56, 5) + dot(30, 59, 3.6) + dot(70, 59, 3.6), b: 1 }], 100, 88)),
  s('candle', 'party', pic([{ d: 'M38 44H62V94H38z', b: 1 }, { d: 'M50 44V34', s: 1.8 }, 'M50 6C60 18 60 34 50 36C40 34 40 18 50 6z', { d: 'M50 18C54 24 54 32 50 33C46 32 46 24 50 18z', b: 1 }, 'M30 92H70V97H30z'])),
  s('confetti', 'party', pic([star(20, 22, 5, 8, 3.4), { d: star(78, 66, 5, 9, 3.8) + dot(50, 16, 3.4) + dot(16, 64, 3.8) + dot(88, 26, 3), b: 1 }, { d: 'M36 40q8-8 12 2t12 2M58 84q6-9 12 0M26 86q8 5 14-4M64 36q8 2 6 10', s: 2.4 }, 'M42 62l8 3l-4 7zM84 46l7 1l-4 6z'])),
  s('sparkles', 'party', pic([spark(42, 54, 34), { d: spark(80, 24, 17) + spark(78, 82, 11), b: 1 }])),
  // ── East ──
  s('pomegranate', 'east', pic([{ d: 'M50 26C24 26 12 44 12 60C12 80 28 94 50 94S88 80 88 60C88 44 76 26 50 26z' }, 'M36 8L43 18L50 6L57 18L64 8L60 28H40z', { d: 'M50 38C34 40 28 52 30 64C33 78 42 84 50 86C58 84 67 78 70 64C72 52 66 40 50 38z', b: 1 }, [[42, 50], [52, 48], [60, 55], [37, 60], [47, 60], [57, 65], [43, 70], [52, 74]].map(([x, y]) => leaf(x!, y! + 5, 10, 3.6, -90)).join('')])),
  s('almond', 'east', pic([{ d: 'M60 4C92 30 96 66 70 86C46 102 14 88 14 62C14 42 34 34 46 44C56 53 48 66 40 62C56 60 72 36 60 4z' }, { d: 'M62 22C80 44 82 66 64 78C46 88 26 78 26 62C28 52 38 48 43 52C50 58 44 68 34 68C54 76 76 54 62 22z', b: 1 }, dot(56, 68, 4.4) + dot(67, 56, 3.2) + dot(42, 76, 3)])),
  s('girih', 'east', pic([{ d: star(50, 50, 8, 46, 35.2, -90), s: 2 }, { d: star(50, 50, 8, 34, 18, -67.5), b: 1 }, { d: star(50, 50, 8, 17, 11, -90) }])),
  s('ikat', 'east', pic([{ d: 'M50 4L58 18H66L74 32H82L92 50L82 68H74L66 82H58L50 96L42 82H34L26 68H18L8 50L18 32H26L34 18H42z', b: 1 }, 'M50 22L56 32H62L72 50L62 68H56L50 78L44 68H38L28 50L38 32H44z', { d: 'M50 38L58 50L50 62L42 50z', b: 1 }])),
  s('crescent', 'east', pic(['M64 10A42 42 0 1 0 64 90A34 34 0 1 1 64 10z', { d: star(74, 42, 5, 14, 5.8, -80), b: 1 }])),
  s('lantern', 'east', pic([{ d: 'M50 2V12', s: 2 }, 'M42 12H58L66 26H34z', { d: 'M30 28H70C80 44 78 62 68 76H32C22 62 20 44 30 28z', b: 1 }, { d: 'M42 28C36 44 36 60 42 76M58 28C64 44 64 60 58 76M30 28H70M32 76H68', s: 1.9 }, 'M36 78H64L58 88H42z', { d: 'M50 88V98', s: 2 }, leaf(50, 66, 24, 6, -90)])),
  s('scroll', 'east', pic([{ d: 'M50 30C50 14 72 12 74 26C75 36 62 38 62 30M50 30C50 14 28 12 26 26C25 36 38 38 38 30M74 26C86 30 94 22 96 12M26 26C14 30 6 22 4 12', s: 2 }, leaf(50, 32, 22, 5, -90) + leaf(50, 32, 16, 4, 90) + leaf(84, 27, 13, 3.6, 30) + leaf(16, 27, 13, 3.6, 150)], 100, 52)),
  // ── Shapes ──
  s('circle', 'shapes', pic([dot(50, 50, 46)])),
  s('ring', 'shapes', pic([{ d: dot(50, 50, 46), s: 1.6 }])),
  s('square', 'shapes', pic(['M6 6H94V94H6z'])),
  s('frame', 'shapes', pic([{ d: 'M4 4H96V136H4z', s: 1.2 }, { d: 'M9 9H91V131H9z', s: 0.6 }], 100, 140)),
  s('arch-shape', 'shapes', pic([{ d: 'M6 138V52A44 46 0 0 1 94 52V138z', s: 1.4 }], 100, 144)),
  s('diamond', 'shapes', pic(['M50 4L96 50L50 96L4 50z'])),
  s('star', 'shapes', pic([star(50, 53, 5, 47, 19)])),
  s('line', 'shapes', pic([{ d: 'M2 6H98', s: 1.2 }], 100, 12)),
  s('wave', 'shapes', pic([{ d: 'M2 10Q10 0 18 10T34 10T50 10T66 10T82 10T98 10', s: 1.6 }], 100, 20)),
  s('divider', 'shapes', pic([{ d: 'M2 12H38M62 12H98', s: 1 }, spark(50, 12, 9) + dot(38, 12, 1.5) + dot(62, 12, 1.5)], 100, 24)),
  s('ribbon', 'shapes', pic([{ d: 'M2 14H18V36H2L9 25zM98 14H82V36H98L91 25z', o: 0.65 }, 'M13 6H87V30H13z'], 100, 42)),
  s('dots', 'shapes', pic([Array.from({ length: 25 }, (_, i) => dot(12 + (i % 5) * 19, 12 + Math.floor(i / 5) * 19, 2.6)).join('')])),
];

export const getSticker = (key: string): Sticker | undefined => STICKERS.find((x) => x.key === key);
