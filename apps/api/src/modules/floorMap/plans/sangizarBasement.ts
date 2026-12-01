import type { MapFeature } from '../floorMap.features.js';
import type { FloorPlan, PlanTable } from './types.js';

/**
 * Sangizar — the basement hall.
 *
 * Redrawn from the restaurant's printed sheet, photographed in hand, so the
 * photo's tilt is straightened: rows that run level on paper run level here.
 *
 * What was kept: every table in its row or column (the larger squares larger),
 * the stage and the bar, the room on the left with its four tables, the two
 * corners at the bottom, the four posts beside the bar, and the two colours
 * the sheet prints tables in (lime along the top, yellow down the right). The
 * map has no colour per table, so those are coloured strips under them.
 *
 * What was left out: the date written on the stage by hand and the scanner's
 * watermark.
 *
 * Every table seats 6 — the restaurant's own figure. The sheet shows 54 of
 * them, 324 seats; the 350 the restaurant gives for the space is the AREA's
 * capacity, and is stated rather than summed. Table numbers are ours.
 */

const WIDTH = 2120;
const HEIGHT = 1470;

const LIME = '#b3b92f';
const YELLOW = '#f2c40f';
const BLUE = '#5fa9b8';
const ROOM = '#b9b2a6';
const WALL = '#8a8378';

const features: MapFeature[] = [
  // Both half-circles run off the sheet's edge, as they do on paper.
  { kind: 'stage', shape: 'ellipse', color: BLUE, label: 'Сцена', x: 673, y: -277, width: 674, height: 554, labelAt: [1010, 130] },
  // A zone, because the map's blocking kinds are only water and a stage.
  { kind: 'zone', shape: 'ellipse', color: BLUE, label: 'Бар', x: 713, y: 1280, width: 594, height: 380, labelAt: [1010, 1390] },
  { kind: 'zone', shape: 'rect', color: ROOM, x: 0, y: 385, width: 250, height: 735 },
  { kind: 'zone', shape: 'rect', color: LIME, x: 128, y: 48, width: 509, height: 134 },
  { kind: 'zone', shape: 'rect', color: LIME, x: 1357, y: 48, width: 548, height: 134 },
  { kind: 'zone', shape: 'rect', color: YELLOW, x: 1877, y: 440, width: 142, height: 746 },
  // The corners at the bottom and the posts either side of the bar.
  { kind: 'path', shape: 'rect', color: WALL, x: 0, y: 1380, width: 350, height: 90 },
  { kind: 'path', shape: 'rect', color: WALL, x: 1550, y: 1345, width: 570, height: 125 },
  ...[440, 560, 1350, 1470].map((x): MapFeature => (
    { kind: 'path', shape: 'rect', color: WALL, x, y: 1390, width: 18, height: 80 })),
];

type Spot = Omit<PlanTable, 'label'>;
const SMALL = 70;
const LARGE = 84;
const at = (x: number, y: number, size: number): Spot =>
  ({ seats: 6, shape: 'RECT', x, y, rotation: 0, width: size, height: size });
const row = (xs: number[], y: number, size: number) => xs.map((x) => at(x, y, size));
const column = (x: number, from: number, pitch: number, count: number, size: number) =>
  Array.from({ length: count }, (_, i) => at(x, from + i * pitch, size));

const spots: Spot[] = [
  // Left of the stage: the lime row, then the row of three.
  ...row([195, 320, 445, 570], 115, SMALL),
  ...row([330, 450, 570], 275, SMALL),
  // Right of the stage: the lime row, the row of four, and the one in the corner.
  ...row([1424, 1562, 1700, 1838], 115, SMALL),
  ...row([1424, 1562, 1700, 1838], 275, SMALL),
  at(2020, 200, LARGE),
  // The room on the left, and the two columns beside it.
  ...column(125, 530, 148, 4, SMALL),
  ...column(390, 440, 155, 5, LARGE),
  ...column(571, 430, 152, 6, LARGE),
  // The four columns on the right, from the middle outwards.
  ...column(1427, 430, 152, 6, LARGE),
  ...column(1620, 495, 152, 5, LARGE),
  ...column(1787, 560, 124, 5, SMALL),
  ...column(1948, 510, 150, 5, LARGE),
  // The pair at the bottom left.
  ...row([238, 360], 1276, SMALL),
];

const tables: PlanTable[] = spots.map((spot, i) => ({ label: String(i + 1), ...spot }));

export const sangizarBasement: FloorPlan = {
  id: 'sangizar-basement',
  name: 'Sangizar Basement',
  kind: 'HALL',
  capacity: 350,
  mapWidth: WIDTH,
  mapHeight: HEIGHT,
  features,
  tables,
};
