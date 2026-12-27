import { AreaPhotos } from '../components/floor/AreaPhotos';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { floorMapService } from '../services/floorMap.service';
import { hallService } from '../services/hall.service';
import { useAdminStore } from '../store/admin.store';
import {
  CHAIR_DEPTH, CHAIR_WIDTH, MAX_SEATS, MIN_SEATS, areaSize, chairsFor, clampSeats, clampTable, defaultAreaSize,
  featureLabelAt, featuresOf, fitTableSize, freeSpot, mergeTables, spotNear, minAreaSize, nextRotation, nextTableLabel,
  overlappingTables, seatsIn, tableSize,
  type AreaKind, type FloorMap, type MapArea, type MapFeature, type MapTable, type TableShape,
} from '../utils/floorMap';
import {
  DEFAULT_FEATURE_COLOR,
  EDITABLE_KINDS, FEATURE_LIMITS, FEATURE_PALETTE, addPolygonCorner, canAddFeature, clearLabelAt, featureAt,
  featureBox, firstBadFeature, moveFeature, moveLabelTo, newFeature, removePolygonCorner, reorderFeature,
  resizeFeature, setBoxShape, setPolygonPoint, toPolygon, withColor, withLabel,
} from '../utils/floorFeatures';
import { attemptDone, currentAttempt } from '../utils/bookingAttempt';
import { translate } from '../utils/translate';
import {
  assignsNoTables, dayKey, seatedAtTables, seatsRemaining, tableFill, tableHolders, tablesByHallOf,
  unassignedBookings, wholeAreaAvailable,
  type MapBooking,
} from '../utils/floorBooking';
import { eventService } from '../services/event.service';
import { eventsPath } from '../utils/eventsPath';
import { useAuthStore } from '../store/auth.store';
import { useNavigate } from 'react-router-dom';

/**
 * The Small Banquets floor map — the section's main page.
 *
 * Each area — a hall, or an outdoor venue such as Sangizar's "Street" — has a
 * map of its OWN, and the tabs across the top switch between them. The chosen
 * area is in the URL (`?area=`), so a reload or a shared link opens the same
 * one. Under the tables sits the area's drawing (zones, the pool, the stage),
 * which is data on the area rather than code here.
 *
 * THREE modes, because the map is a home page as well as two different
 * editors, and a supervisor opening it to look must not be able to shove a
 * table across the room with a stray swipe:
 *
 *   · viewing      — the day's bookings. A press selects, or opens a booking.
 *   · the LAYOUT   — "Change table layout": tables move, resize, arrive and go.
 *   · the DRAWING  — "Edit map": the zones, the pool, the stage, the walkways
 *                    and the standing labels under the tables.
 *
 * They are separate because they are separate jobs on separate things, and
 * because the gestures collide: dragging in one means moving a table and in
 * the other means moving the room it stands in. Which mode a press belongs to
 * is therefore decided by the MODE and never by what is under the finger —
 * tables stop taking pointer events entirely while the drawing is being
 * edited, so a press goes to the zone beneath them.
 *
 * The geometry — a table's size, where its chairs stand, what may overlap —
 * lives in utils/floorMap.ts and is tested there. This file is the pointer
 * handling and the drawing.
 */

const MAP_KEY = ['floor-map'] as const;
/** One cache entry per layout: the standing one, or one day's. */
const mapKey = (day: string | null) => [...MAP_KEY, day ?? 'standing'] as const;
/** What is taken, per day — a booking holds its tables for the whole of one. */
const DAY_KEY = (day: string) => ['floor-map-day', day] as const;
const SCHEDULE_KEY = (from: string, to: string) => ['floor-map-schedule', from, to] as const;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3];
/** How far the pointer must travel, in map units, before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

/**
 * What the map is for at this moment. Not two booleans: "arranging tables" and
 * "drawing the room" are mutually exclusive, and a pair of flags can be both
 * at once, which is a map where one gesture does two things.
 */
type EditMode = 'view' | 'tables' | 'zones';

/**
 * Which kind of evening a booking made on the map is — and `null`, which is a
 * real answer rather than a missing one.
 *
 * The same two words the kiosk's session chooser uses (`KioskSession`), because
 * they are the same two things: a banquet priced by a table package, or a
 * party eating a la carte. Null is "not decided yet", which the Events page
 * shows as "Menu not selected" — see `menuKindOf` in utils/eventMenuKind.ts.
 */
export type MenuKind = 'banquet' | 'dining' | null;

/**
 * The booking wizard's hold on this page (pages/BookingWizardPage.tsx).
 *
 * A booking is no longer drafted from a panel beside the plan: "+ New booking"
 * in the header opens a page of its own — the kind of evening, then the
 * details, then THIS map, full screen, for the tables. The wizard owns
 * everything typed before the plan and everything that happens after it (the
 * kiosk's banquet planner, the service-order basket); the map owns the tables,
 * because it already holds every table tool there is — reserving, moving,
 * adding, deleting, merging — and a second copy of those for the wizard would
 * drift from this one within a release.
 *
 * Present means "this page IS stage 3": the booking is drafted from the
 * moment it mounts, the day is the one the details stage chose, the two
 * editors are not offered, and saving hands the new booking back through
 * `onCreated` instead of deciding what happens next itself.
 */
export type BookingFlow = {
  kind: MenuKind;
  name: string;
  phone: string;
  /** `YYYY-MM-DD`, chosen on the details stage — the day the plan is drawn for. */
  day: string;
  time: string;
  /** A typed head count CAPS the seating (utils/floorBooking.ts); null = the tables decide. */
  guestCount: number | null;
  /** The area to open on, when the details stage named one. */
  hallId: string | null;
  /** The stage list and the stage's tip, drawn where the page title would be. */
  header: ReactNode;
  onBack: () => void;
  onCreated: (created: { eventNumber: number; hallId: string; guests: number }) => void;
  /**
   * The booking already exists (its menu is being created from the Events
   * page): stage 3 UPDATES it rather than creating a second one, and its own
   * tables are free for it to keep, drop or swap — they are not "taken".
   */
  editingEventNumber?: number | null;
  /** The tables that booking already holds, picked on arrival. */
  initialTables?: { floorTableId: string; guestCount: number }[];
  /** That booking holds the whole area. */
  initialWhole?: boolean;
};

type Drag =
  | { type: 'move'; id: string; dx: number; dy: number; x: number; y: number; moved: boolean }
  | { type: 'resize-table'; id: string; width: number; height: number; moved: boolean }
  | { type: 'resize-area'; startX: number; startY: number; baseW: number; baseH: number; width: number; height: number; moved: boolean }
  // The drawing. `index` is the feature's place in the area's array, which is
  // its only identity — a stored shape carries no id, and inventing one here
  // would be stripped by the schema on the way back in.
  | { type: 'move-feature'; index: number; dx: number; dy: number; baseX: number; baseY: number; x: number; y: number; moved: boolean }
  | { type: 'resize-feature'; index: number; width: number; height: number; moved: boolean }
  | { type: 'move-vertex'; index: number; at: number; x: number; y: number; moved: boolean }
  | { type: 'move-label'; index: number; x: number; y: number; moved: boolean };

type TablePatch = Partial<Pick<MapTable, 'hallId' | 'label' | 'seats' | 'shape' | 'x' | 'y' | 'rotation' | 'width' | 'height'>>;

const errorText = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message
  ?? (error as Error)?.message
  ?? 'Error';

/** How each kind of feature is painted; the colour itself comes from the plan. */
const FEATURE_PAINT: Record<MapFeature['kind'], { fill: number; stroke: number }> = {
  zone: { fill: 0.3, stroke: 0.75 },
  water: { fill: 0.55, stroke: 0.9 },
  stage: { fill: 0.45, stroke: 0.9 },
  path: { fill: 0.35, stroke: 0 },
  label: { fill: 0, stroke: 0 },
};

const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * A booking's clock time, in the reader's OWN timezone.
 *
 * It used to be `toISOString().slice(11, 16)`, which prints UTC — and that is
 * how an evening booking came to read as a lunch slot: Uzbekistan is five hours
 * ahead, so a 19:00 banquet showed as 14:00. Both forms that write `eventDate`
 * build it with `new Date('YYYY-MM-DDTHH:mm')`, which is LOCAL, so local is
 * what reading it back has to mean. Not `toLocaleTimeString`, which would give
 * an en-US reader "7:00 PM" where every other time on this page is 24-hour.
 */
const clockOf = (value: string | Date) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export const FloorMapPage = ({ flow }: { flow?: BookingFlow } = {}) => {
  const { locale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => translate(key, locale, params);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [mode, setMode] = useState<EditMode>('view');
  /** Nothing is drawn by the day's bookings in either editor — see renderTable. */
  const editing = mode !== 'view';
  const editingTables = mode === 'tables';
  const editingZones = mode === 'zones';

  // ── The day being looked at ──────────────────────────────────────────────
  // The map is a picture of one DAY: which tables are taken depends entirely
  // on which day is being asked about, so the date sits beside the tabs rather
  // than inside a panel.
  // The wizard's own day while it holds the page; else a `?day=` the wizard
  // handed back, so the map opens on the evening that was just booked.
  const [day, setDay] = useState(() => {
    const asked = flow?.day ?? searchParams.get('day');
    return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : dayKey(new Date());
  });

  /**
   * WHICH LAYOUT is on screen, and therefore which one a change lands in.
   *
   * The two editors are the STANDING layout — the default every day shows —
   * so they are drawn from it and change it. Anywhere else the map is a
   * picture of one day, drawn from that day's own layout where an area has
   * one; and a change made there (rearranging tables while taking a booking,
   * or while giving one its tables) belongs to that day alone — see
   * `ownLayout`. Null = the standing layout.
   */
  const mapDay = editing ? null : day;
  const { data, isLoading } = useQuery({
    queryKey: mapKey(mapDay),
    queryFn: () => floorMapService.get(mapDay),
    // Keep the plan up while the other layout loads, rather than a blank frame
    // every time an editor is opened or closed.
    placeholderData: keepPreviousData,
  });
  /** The areas with a layout of their own on the day on screen. */
  const dayLayouts = useMemo(() => data?.dayLayouts ?? [], [data]);
  const areas = useMemo(() => data?.areas ?? [], [data]);
  const tables = useMemo(() => data?.tables ?? [], [data]);

  // The area on screen: the one in the URL, else the first. A stale or foreign
  // id in a shared link falls back rather than showing an empty page.
  const current = areas.find((a) => a.id === searchParams.get('area'))
    ?? (flow?.hallId ? areas.find((a) => a.id === flow.hallId) : undefined)
    ?? areas[0] ?? null;
  const areaTables = useMemo(() => (current ? tables.filter((x) => x.hallId === current.id) : []), [tables, current]);
  const features = useMemo(() => (current ? featuresOf(current) : []), [current]);
  const overlapping = useMemo(() => overlappingTables(areaTables), [areaTables]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  /**
   * The shape being edited, by its place in the array.
   *
   * An index rather than a reference, because every edit rewrites the array
   * and a held object would go stale on the first keystroke. Reordering
   * follows the move, deleting clears it, and switching area or mode clears it
   * — an index into another area's drawing points at a different shape.
   */
  const [selectedFeature, setSelectedFeature] = useState<number | null>(null);
  /**
   * The tables being pushed together, in the order they were tapped — or null,
   * which means nothing is being merged.
   *
   * A mode within the layout editor rather than a modifier key, because this
   * map is used on a tablet: there is no ctrl-click, and "tap each table you
   * mean" is the gesture the kiosk's own table chooser already uses. While it
   * is on, a press on a table TICKS it instead of selecting or dragging it —
   * which is also why it is an array and not a Set: the first table tapped is
   * the one whose number the merged table keeps.
   */
  const [merging, setMerging] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // A phone opens zoomed in: a whole venue fitted to 390px draws table numbers
  // a few pixels high. The map scrolls inside its own frame.
  // Not in the booking wizard, where the whole plan is fitted to the screen.
  const [zoom, setZoom] = useState(() => (!flow && typeof window !== 'undefined' && window.innerWidth < 700 ? 2 : 1));
  const [notice, setNotice] = useState<string | null>(null);
  /** A confirmation of something that WORKED — the red notice is for failures. */
  // Seeded from the navigation that brought us here: the wizard returns to the
  // map after a "decide later" or a sent order, and says what it saved.
  const location = useLocation();
  const [flash, setFlash] = useState<string | null>(
    () => (location.state as { flash?: string } | null)?.flash ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [areaForm, setAreaForm] = useState<{ name: string; kind: AreaKind; capacity: string } | null>(null);
  const [scheduleShown, setScheduleShown] = useState(false);


  // The schedule: a month either side of the chosen day, PAST AND FUTURE —
  // "who was at table 12 last Saturday" is exactly what it is opened for.
  // Only fetched while the panel is open, since it is a wider read.
  const schedFrom = useMemo(() => dayKey(new Date(Date.parse(`${day}T00:00:00Z`) - 30 * 86400_000)), [day]);
  const schedTo = useMemo(() => dayKey(new Date(Date.parse(`${day}T00:00:00Z`) + 30 * 86400_000)), [day]);

  // What is taken on the chosen day. Its own query, keyed on the day, so
  // moving the date re-reads occupancy without re-reading the whole map.
  const { data: dayData } = useQuery({
    queryKey: DAY_KEY(day),
    queryFn: () => floorMapService.day(day),
  });
  // A booking being re-done in the wizard does not stand in its own way: its
  // tables are the ones being chosen again, so they are read as free here.
  const editingNo = flow?.editingEventNumber ?? null;
  const occupancy = useMemo(
    () => (dayData && editingNo !== null
      ? { ...dayData, bookings: dayData.bookings.filter((b) => b.eventNumber !== editingNo) }
      : dayData),
    [dayData, editingNo],
  );
  const { data: schedule } = useQuery({
    queryKey: SCHEDULE_KEY(schedFrom, schedTo),
    queryFn: () => floorMapService.schedule(schedFrom, schedTo),
    enabled: scheduleShown,
  });
  const [openBooking, setOpenBooking] = useState<MapBooking | null>(null);
  /**
   * The table that was clicked to open that booking.
   *
   * The card names every table the booking holds; this is the one the admin
   * actually pressed, so it can be answered on its own — "how many of table 7's
   * ten seats are taken" is the question a click on table 7 is asking.
   */
  const [openTableId, setOpenTableId] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  /**
   * The booking being drafted, and WHICH KIND OF EVENING it is — the wizard's,
   * read straight off it. Derived rather than held: only the wizard drafts a
   * booking now, and a copy in state here is a second place for the name to
   * be typed into and disagree with the first.
   */
  const booking = flow ? { name: flow.name, phone: flow.phone, time: flow.time, menuKind: flow.kind } : null;
  /**
   * The existing booking whose tables are being filled in.
   *
   * A booking made on the Events page names a hall and no tables — that form
   * has no table picker — so it held nothing and the map drew nothing. It is
   * now listed, and this is the way to give it its tables without retyping the
   * whole evening: pick them on the plan, exactly as a new booking does.
   */
  const [assigning, setAssigning] = useState<MapBooking | null>(null);
  const [busyBooking, setBusyBooking] = useState(false);
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.role);
  const svgRef = useRef<SVGSVGElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /**
   * In the booking wizard the WHOLE plan is on screen, with no scrolling to
   * find a table: the frame is given exactly the height left below the stage
   * list, tabs and day row, and at "Fit" the drawing is contained in it in
   * both directions (the SVG's own `meet`) rather than fitted to the width
   * alone, which on a wide screen left the bottom of a venue below the fold.
   * Measured rather than a calc(), because what sits above it changes — a
   * tip wraps to another line, a flash appears after a merge.
   */
  const [fitHeight, setFitHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!flow) return undefined;
    const measure = () => {
      const el = scrollRef.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The card's own padding (12px) and the page's bottom padding below it.
      setFitHeight(Math.max(200, Math.floor(window.innerHeight - top - 34)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  const stored = current ? areaSize(current, areaTables) : { width: 0, height: 0 };
  const size = drag?.type === 'resize-area' ? { width: drag.width, height: drag.height } : stored;
  /** Handles and type scale with the map, so a venue-sized plan stays grabbable and legible. */
  const unit = Math.max(1, size.width / 1200);

  const selectedTable = areaTables.find((x) => x.id === selectedId) ?? null;
  /**
   * The shape the drawing editor is on, or null.
   *
   * Read through the index every render rather than held, so it is always the
   * array's current contents: an edit rewrites the array, and a held copy
   * would leave the panel showing the colour from before the last press.
   */
  const selectedShape = editingZones && selectedFeature !== null ? features[selectedFeature] ?? null : null;

  // ── Who holds what, on the chosen day ────────────────────────────────────
  const byHall = useMemo(() => tablesByHallOf(tables), [tables]);
  const holders = useMemo(() => tableHolders(occupancy, byHall), [occupancy, byHall]);
  /** How many guests each booking seated at each table — what "part-filled" means. */
  const seatedAt = useMemo(() => seatedAtTables(occupancy), [occupancy]);
  const takenHere = areaTables.filter((x) => holders.has(x.id)).length;
  // Reserved but not full. The printed sheet has always distinguished these;
  // the map drew them exactly like a full table, so the paper and the screen
  // disagreed about the same room.
  const partlyHere = areaTables.filter((x) => tableFill(x, holders, seatedAt) === 'partly').length;
  const wholeAreaBooking = useMemo(
    () => (current ? (occupancy?.bookings ?? []).find((b) => b.wholeHall && b.hallId === current.id) ?? null : null),
    [occupancy, current],
  );
  const canTakeWholeArea = !!current && wholeAreaAvailable(current.id, occupancy, byHall);
  /**
   * The day's bookings in THIS area that hold no table yet. Every booking made
   * on the Events page is one, and leaving them off the map was the whole of
   * "events created for a hall sometimes do not appear". They are shown without
   * being drawn as taken — which tables such a party sits at is exactly what
   * nobody has decided.
   */
  const pendingHere = useMemo(
    () => (current ? unassignedBookings(occupancy, current.id) : []),
    [occupancy, current],
  );
  /** The booking the admin is drafting, as table id → guests. */
  const [picked, setPicked] = useState<Record<string, number>>(() =>
    Object.fromEntries((flow?.initialTables ?? []).map((s) => [s.floorTableId, s.guestCount])));
  /**
   * The whole area, chosen ON PURPOSE with its own button. A booking used to
   * take the whole area simply by having no table picked, so pressing on with
   * nothing chosen let out an entire venue by accident.
   */
  const [wholeChosen, setWholeChosen] = useState(!!flow?.initialWhole && !(flow?.initialTables?.length));
  const pickedList = useMemo(
    () => Object.entries(picked).map(([floorTableId, guestCount]) => ({ floorTableId, guestCount })),
    [picked],
  );
  // Reserving a table is choosing NOT to take the whole area.
  useEffect(() => { if (pickedList.length > 0) setWholeChosen(false); }, [pickedList.length]);
  /**
   * The head count the seating must fit inside, or null when the tables decide
   * it. An existing booking is priced on its own figure; a new one is capped
   * only if the wizard's details stage was given one — the same rule the kiosk
   * applies, and the server refuses an over-seated booking either way.
   */
  const seatCap = assigning ? assigning.guestCount : (flow?.guestCount ?? null) || null;

  /**
   * Whether tables can be ARRANGED right now — moved, resized, re-seated.
   *
   * The layout editor, and also while a booking is being drafted: taking a
   * booking is exactly when somebody discovers that the party needs the two
   * tables pushed a foot apart, and sending them out of the booking into the
   * other editor to do it would lose the draft. So the layout editor's powers
   * are available here too, and a table is added to the booking by selecting
   * it and pressing the highlighted Reserve button — not by the press itself,
   * which now has a second job.
   *
   * Deliberately NOT folded into `editing`: that flag is what keeps the day's
   * bookings off the plan, and during a booking what is taken is the single
   * most important thing on the screen.
   */
  const arranging = editingTables || !!booking || !!assigning;

  const switchArea = (id: string) => {
    setSelectedId(null);
    // An index into THIS area's drawing means something else in the next one.
    setSelectedFeature(null);
    setDrag(null);
    // Tables are merged within one area, so the ticks mean nothing next door.
    setMerging(null);
    // A booking is given tables in ONE area, so moving to another ends it.
    setAssigning(null);
    setPicked({});
    setWholeChosen(false);
    // The flash names what happened to the area being left; it would read as a
    // statement about the new one.
    setFlash(null);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('area', id);
      return next;
    }, { replace: true });
  };

  /**
   * Change what the map is for.
   *
   * One place, because every mode change has to drop the same things: a drag
   * in flight (its target may not even be editable in the next mode), the
   * table selection, the shape selection, a merge being picked out (its ticks
   * are not even visible outside the layout editor), and anything to do with a
   * booking — an editor is not where a booking is drafted, and leaving the
   * draft open would have the plan painted by a booking nobody can finish
   * from here.
   */
  const switchMode = (next: EditMode) => {
    setMode(next);
    // An editor changes the STANDING layout, which every day without a layout
    // of its own shows — so every cached day is stale once one closes.
    if (editing) void queryClient.invalidateQueries({ queryKey: MAP_KEY });
    setDrag(null);
    setSelectedId(null);
    setSelectedFeature(null);
    setMerging(null);
    setOpenBooking(null);
    setOpenTableId(null);
    setAssigning(null);
    setPicked({});
  };

  // ── Writing ───────────────────────────────────────────────────────────────

  const patchCache = (fn: (map: FloorMap) => FloorMap) =>
    queryClient.setQueryData<FloorMap>(mapKey(mapDay), (map) => (map ? fn(map) : map));

  /**
   * Apply a change to the cached map at once, then send it. On failure the map
   * is reloaded from the server and the reason shown.
   *
   * On success NOTHING is written back — neither a refetch nor the server's copy
   * of the row. The server stores exactly the fields it was sent, so the
   * optimistic row already is the saved one; writing each reply back would
   * redraw 11 chairs between two quick presses of "+" that end at 12, and a
   * reply arriving out of order would leave the older value on screen.
   */
  const commit = async <T,>(optimistic: ((map: FloorMap) => FloorMap) | null, send: () => Promise<T>) => {
    if (optimistic) patchCache(optimistic);
    try {
      const row = await send();
      setNotice(null);
      return row;
    } catch (error) {
      setNotice(t('fm_save_failed', { message: errorText(error) }));
      await queryClient.invalidateQueries({ queryKey: MAP_KEY });
      return null;
    }
  };

  /**
   * Every day's copy of a standing table, as `day|standingId` → copy id. Held
   * in a ref and read through on every write, because a write can come from a
   * closure made before the copy existed — a drag that began on the standing
   * table, a press queued behind the first change.
   */
  const copies = useRef<Record<string, string>>({});
  /** The copy being made for an area on a day, so two quick changes make one. */
  const forking = useRef<Map<string, Promise<boolean>>>(new Map());

  /**
   * Make sure a change about to be made lands where it belongs, and say which
   * table id to send it to.
   *
   * In an editor that is the standing layout, which IS the default, so there
   * is nothing to do. On a day, the first change to an area copies its tables
   * into that day's own layout (the server also moves that day's bookings
   * onto the copies), and from then on the copies are what that day shows and
   * what changes — every other day keeps the standing layout. What this page
   * was holding by id (the selection, the tables picked for the booking, a
   * merge being picked out) follows the tables onto their copies.
   *
   * Resolves to null when the copy could not be made; the change is dropped
   * then rather than written into the standing layout by mistake.
   */
  const ownLayout = async (hallId: string): Promise<((id: string) => string) | null> => {
    const follow = (id: string) => copies.current[`${day}|${id}`] ?? id;
    if (editing || dayLayouts.includes(hallId)) return follow;
    const key = `${day}|${hallId}`;
    let pending = forking.current.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          const { tables: dayTables, mapping } = await floorMapService.forkDay(hallId, day);
          for (const [from, to] of Object.entries(mapping)) copies.current[`${day}|${from}`] = to;
          patchCache((m) => ({
            ...m,
            tables: [...m.tables.filter((x) => x.hallId !== hallId), ...dayTables],
            dayLayouts: [...new Set([...(m.dayLayouts ?? []), hallId])],
          }));
          const f = (id: string) => mapping[id] ?? id;
          setPicked((prev) => Object.fromEntries(Object.entries(prev).map(([id, g]) => [f(id), g])));
          setSelectedId((id) => (id ? f(id) : id));
          setOpenTableId((id) => (id ? f(id) : id));
          setMerging((ids) => (ids ? ids.map(f) : ids));
          // That day's bookings moved onto the copies with them.
          void queryClient.invalidateQueries({ queryKey: DAY_KEY(day) });
          return true;
        } catch (error) {
          setNotice(t('fm_save_failed', { message: errorText(error) }));
          return false;
        } finally {
          forking.current.delete(key);
        }
      })();
      forking.current.set(key, pending);
    }
    return (await pending) ? follow : null;
  };

  const updateTable = async (original: MapTable, patch: TablePatch) => {
    const to = await ownLayout(original.hallId);
    if (!to) return;
    const table: MapTable = { ...original, id: to(original.id) };
    const next: MapTable = { ...table, ...patch };
    // A resized table asked for more seats than it can take grows to take them.
    if (next.width != null && next.height != null) Object.assign(next, fitTableSize(next.shape, next.seats, next.width, next.height));
    // A new size, seat count, shape or angle changes the footprint, so the
    // table is pulled back onto its map if it now pokes off the edge.
    const target = areas.find((a) => a.id === next.hallId);
    if (target) {
      const room = areaSize(target, tables.filter((x) => x.hallId === target.id && x.id !== table.id));
      Object.assign(next, clampTable(next, next, room));
    }
    const body = {
      hallId: next.hallId, label: next.label, seats: next.seats, shape: next.shape as TableShape,
      x: next.x, y: next.y, rotation: next.rotation, width: next.width ?? null, height: next.height ?? null,
    };
    // Only what changed, so a rename that collides does not also resend a move.
    const changed = Object.fromEntries(Object.entries(body).filter(([k, v]) => (table[k as keyof MapTable] ?? null) !== v));
    if (Object.keys(changed).length === 0) return;
    void commit(
      (m) => ({ ...m, tables: m.tables.map((x) => (x.id === table.id ? next : x)) }),
      () => floorMapService.updateTable(table.id, changed),
    );
  };

  const updateArea = (area: MapArea, patch: Partial<{ name: string; kind: AreaKind; mapWidth: number; mapHeight: number }>) => {
    void commit(
      (m) => ({ ...m, areas: m.areas.map((x) => (x.id === area.id ? { ...x, ...patch } : x)) }),
      () => floorMapService.updateArea(area.id, patch),
    );
  };

  /**
   * Write the area's whole drawing.
   *
   * The column holds the array, and there is no per-shape endpoint — so every
   * change to one zone rewrites all of them. Two consequences are handled
   * here rather than discovered later: the drawing is CHECKED first, because a
   * single bad shape is a 400 that refuses every other shape with it; and the
   * cache is patched optimistically like a table move, so dragging a zone is
   * as smooth as dragging a table.
   */
  const writeFeatures = (next: MapFeature[]) => {
    if (!current) return;
    const bad = firstBadFeature(next);
    if (bad !== null) {
      // Which shape, by its position in the list the panel shows, so it can be
      // found. A bare "save failed" on a drawing of forty zones is useless.
      setNotice(t('fm_feature_invalid', { n: bad + 1 }));
      return;
    }
    const area = current;
    void commit(
      (m) => ({ ...m, areas: m.areas.map((a) => (a.id === area.id ? { ...a, mapFeatures: next } : a)) }),
      () => floorMapService.updateArea(area.id, { mapFeatures: next }),
    );
  };

  /** Change one shape, leaving the rest of the drawing alone. */
  const editFeature = (index: number, fn: (f: MapFeature) => MapFeature) => {
    const target = features[index];
    if (!target) return;
    const replaced = fn(target);
    // Nothing changed — a colour re-picked to the same hex, a name committed
    // unedited on blur — so nothing is sent.
    if (JSON.stringify(replaced) === JSON.stringify(target)) return;
    writeFeatures(features.map((f, i) => (i === index ? replaced : f)));
  };

  const addFeature = (kind: MapFeature['kind']) => {
    if (!current) return;
    if (!canAddFeature(features)) {
      setNotice(t('fm_feature_limit', { max: FEATURE_LIMITS.maxFeatures }));
      return;
    }
    const next = [...features, newFeature(kind, stored)];
    // Selected at once: a shape appears in the middle of the map and the next
    // thing anybody does is give it a name, a colour or a place.
    setSelectedFeature(next.length - 1);
    writeFeatures(next);
  };

  const deleteFeature = (index: number) => {
    const target = features[index];
    if (!target) return;
    const name = target.label ?? t(`fm_kind_${target.kind}` as Parameters<typeof translate>[0]);
    if (!window.confirm(t('fm_delete_feature_confirm', { name }))) return;
    setSelectedFeature(null);
    writeFeatures(features.filter((_, i) => i !== index));
  };

  /** Move a shape up or down the painting order — the array IS the z-order. */
  const moveFeatureOrder = (index: number, to: number) => {
    const next = reorderFeature(features, index, to);
    if (next === features) return;
    // The selection follows the shape, not the slot: it is the same zone, and
    // leaving the index behind would select whichever shape took its place.
    setSelectedFeature(to);
    writeFeatures(next);
  };

  const addTable = async () => {
    if (!current) return;
    if (!(await ownLayout(current.id))) return;
    const draft = { shape: 'RECT' as const, seats: 4, rotation: 0 };
    let spot = freeSpot(draft, stored, areaTables, features);
    if (!spot) {
      // Full: put it in the middle and say so, rather than refusing — the
      // supervisor can move it or enlarge the map, and a button that does
      // nothing explains nothing.
      spot = clampTable({ x: stored.width / 2, y: stored.height / 2 }, draft, stored);
      setNotice(t('fm_area_full'));
    }
    const row = await commit(null, () => floorMapService.createTable({
      hallId: current.id, label: nextTableLabel(areaTables.map((x) => x.label)), ...draft, ...spot!,
      // Outside the editors a new table belongs to the day on screen only.
      ...(editing ? {} : { day }),
    }));
    if (row) {
      patchCache((m) => ({ ...m, tables: [...m.tables, row] }));
      setSelectedId(row.id);
    }
  };

  /**
   * Another table exactly like this one — same seats, shape, size and angle —
   * placed right beside it (`spotNear`) under the next free number, and
   * selected, so the next press can move it or duplicate it again. In an
   * editor it joins the standing layout; outside one, like every other change
   * to the furniture, the day's own (`ownLayout`).
   */
  const duplicateTable = async (table: MapTable) => {
    if (!current) return;
    if (!(await ownLayout(current.id))) return;
    const like = {
      shape: table.shape as TableShape, seats: table.seats, rotation: table.rotation,
      width: table.width ?? null, height: table.height ?? null,
    };
    let spot = spotNear({ ...like, x: table.x, y: table.y }, stored, areaTables, features);
    if (!spot) {
      // Full: next to the original anyway, and said — the same as "Add table".
      spot = clampTable({ x: table.x + 40, y: table.y + 40 }, like, stored);
      setNotice(t('fm_area_full'));
    }
    setFlash(null);
    const row = await commit(null, () => floorMapService.createTable({
      hallId: current.id, label: nextTableLabel(areaTables.map((x) => x.label)), ...like, ...spot!,
      ...(editing ? {} : { day }),
    }));
    if (row) {
      patchCache((m) => ({ ...m, tables: [...m.tables, row] }));
      setSelectedId(row.id);
      setFlash(t('fm_duplicated', { label: table.label, copy: row.label }));
    }
  };

  const deleteTable = async (table: MapTable) => {
    if (!window.confirm(t('fm_delete_table_confirm', { label: table.label }))) return;
    const to = await ownLayout(table.hallId);
    if (!to) return;
    const id = to(table.id);
    setSelectedId(null);
    setPicked((prev) => { const next = { ...prev }; delete next[id]; return next; });
    void commit((m) => ({ ...m, tables: m.tables.filter((x) => x.id !== id) }), () => floorMapService.removeTable(id));
  };

  /**
   * Put the selected table on the booking being drafted, or take it off.
   *
   * The whole of what the press used to do, moved behind a button — which is
   * what makes the press free to mean "select" and the drag free to mean
   * "move". It seats the table FULL, or up to what is left of a head count the
   * booking is already priced on (`assigning`), because the server refuses an
   * over-seated booking and the map should stop short of one rather than fail
   * on save.
   */
  const toggleReserved = (table: MapTable) => {
    setPicked((prev) => {
      const next = { ...prev };
      if (table.id in next) { delete next[table.id]; return next; }
      const left = seatCap
        ? seatsRemaining(Object.entries(next).map(([id, g]) => ({ floorTableId: id, guestCount: g })), seatCap)
        : null;
      if (left === 0) return next;
      next[table.id] = left === null ? table.seats : Math.min(table.seats, left);
      return next;
    });
  };

  /** The tables ticked for a merge, in the order they were tapped. */
  const mergingTables = useMemo(
    () => (merging ?? []).map((id) => areaTables.find((x) => x.id === id)).filter((x): x is MapTable => !!x),
    [merging, areaTables],
  );
  /** What one table in their place would be — the whole of the geometry. */
  const mergePreview = useMemo(() => mergeTables(mergingTables), [mergingTables]);

  /**
   * Push the ticked tables together into one.
   *
   * The geometry is `mergeTables`, which is also what the panel has been
   * showing while they were picked — so what is written is the figure they were
   * told, not a second calculation. The first table ticked is the one that
   * stays, which the server pins as well; its row survives, so a booking
   * already on it does too.
   */
  const mergeChosen = async () => {
    if (!current || !mergePreview || !merging || merging.length < 2) return;
    // Onto its own map, like every other table write: the merged table is
    // longer than any of the ones it replaces and can poke off the edge.
    const spot = clampTable(mergePreview, { ...mergePreview, seats: mergePreview.seats }, stored);
    // A merge is a change to the furniture like any other: on a day it lands
    // in that day's own layout, so the copies are what get pushed together.
    const to = await ownLayout(current.id);
    if (!to) return;
    const ids = merging.map(to);
    setBusy(true);
    setFlash(null);
    const row = await commit(null, () => floorMapService.mergeTables({
      tableIds: ids,
      seats: mergePreview.seats,
      width: mergePreview.width,
      height: mergePreview.height,
      rotation: mergePreview.rotation,
      ...spot,
    }));
    setBusy(false);
    if (!row) return;
    // The merged row replaces all of them at once: a refetch would redraw the
    // whole map, and the ones that are gone must not linger on it.
    patchCache((m) => ({ ...m, tables: [...m.tables.filter((x) => !ids.includes(x.id)), row] }));
    setMerging(null);
    setSelectedId(row.id);
    if (booking) {
      // Merging happens while a booking is being taken now, and the reason
      // somebody pushes tables together there is to seat THIS party at them —
      // so the merged table is reserved for it at once. The tables it replaced
      // no longer exist, so their reservations go with them (a booking naming
      // a deleted table would be refused by the server).
      setPicked((prev) => {
        const next: Record<string, number> = {};
        for (const [id, g] of Object.entries(prev)) if (!ids.includes(id)) next[id] = g;
        const left = seatCap
          ? seatsRemaining(Object.entries(next).map(([id, g]) => ({ floorTableId: id, guestCount: g })), seatCap)
          : null;
        if (left !== 0) next[row.id] = left === null ? row.seats : Math.min(row.seats, left);
        return next;
      });
      setFlash(t('fm_merged_reserved', { label: row.label, seats: row.seats }));
      return;
    }
    setFlash(t('fm_merged', { label: row.label, seats: row.seats }));
  };

  const deleteArea = (area: MapArea) => {
    const count = tables.filter((x) => x.hallId === area.id).length;
    if (!window.confirm(t('fm_delete_area_confirm', { name: area.name, count }))) return;
    setSelectedId(null);
    // Through the halls endpoint: an area IS a hall, and that is the one place
    // that decides what removing a hall does. Its tables go with it (cascade).
    void commit(
      (m) => ({ areas: m.areas.filter((x) => x.id !== area.id), tables: m.tables.filter((x) => x.hallId !== area.id) }),
      async () => {
        await hallService.remove(area.id);
        await queryClient.invalidateQueries({ queryKey: ['halls'] });
      },
    );
  };

  /** The printable plan of this area for the chosen day. */
  const printArea = async (area: MapArea) => {
    setFlash(null);
    setBusy(true);
    try {
      const blob = await floorMapService.printArea(area.id, day, locale);
      // Handed to the browser as a download rather than opened: this is a
      // sheet for the pass, and a print dialog is the admin's own choice.
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${area.name.replace(/[^\w.-]+/g, '-')}-${day}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoked on the next tick: revoking immediately cancels the download
      // in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      setNotice(t('fm_print_failed', { message: errorText(error) }));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Create the booking — stage 3's last act, the wizard's step to the next.
   * The tables are what was picked on the plan; the server re-checks them
   * against the day. A typed head count WINS (it is what a banquet is priced
   * on); without one the tables supply the figure.
   *
   * What happens next — the banquet planner, the service-order basket, or back
   * to the map — is the wizard's, so it is handed the new booking rather than
   * this page navigating anywhere.
   */
  const saveBooking = async () => {
    if (!booking || !flow || !current) return;
    const wholeArea = pickedList.length === 0 && wholeChosen;
    if (pickedList.length === 0 && !wholeArea) return;
    const kind = booking.menuKind;
    const seated = pickedList.reduce((sum, s) => sum + s.guestCount, 0);
    const guests = seatCap ?? seated;
    const time = booking.time || '19:00';
    setBusyBooking(true);
    setFlash(null);
    try {
      const fields = {
        customerName: booking.name.trim(),
        customerPhone: booking.phone.trim() || undefined,
        eventDate: new Date(`${day}T${time}`).toISOString(),
        guestCount: guests,
        // "Menu not selected" is an EVENT STATUS this product already has, and
        // is the Events page's own default for a booking nobody has chosen a
        // menu for — so a booking with no kind lands in exactly the state the
        // rest of the app already understands, rather than in a second notion
        // of the same thing. It still holds its tables: only a CANCELLED
        // booking holds nothing (utils/floorBooking.ts).
        status: (kind ? 'CONFIRMED' : 'MENU_NOT_SELECTED') as 'CONFIRMED' | 'MENU_NOT_SELECTED',
        hallId: current.id,
        floorTables: pickedList,
        wholeHall: wholeArea,
        // The kind is recorded on the BOOKING at the moment it is taken, even
        // though the menu itself is chosen next: a party whose supervisor
        // walked away from the dish basket is still a service-order evening,
        // and an evening with no kind at all reads as "not decided" rather
        // than defaulting to a banquet nobody priced.
        ...(kind ? { menuConfig: { sessionKind: kind } as never } : {}),
      };
      // An existing booking (its menu created from the Events page) is
      // updated in place. Its menuConfig is left alone unless a kind was
      // chosen, and the status only moves on from "menu not selected".
      const created = editingNo !== null
        ? await eventService.update(editingNo, {
          ...fields,
          ...(kind ? {} : { status: undefined }),
        })
        : await eventService.create({ ...fields, attemptId: currentAttempt('WIZARD') });
      attemptDone('WIZARD');
      setPicked({});
      await queryClient.invalidateQueries({ queryKey: DAY_KEY(day) });
      flow.onCreated({ eventNumber: created.id, hallId: current.id, guests });
    } catch (error) {
      setNotice(t('fm_booking_failed', { message: errorText(error) }));
    } finally {
      setBusyBooking(false);
    }
  };

  /** Start filling in the tables of a booking that has none. */
  const startAssigning = (b: MapBooking) => {
    setOpenBooking(null);
    setOpenTableId(null);
    setPicked({});
    setFlash(null);
    // Its own area, so the tables being picked are the ones it was booked into.
    if (b.hallId && b.hallId !== current?.id) switchArea(b.hallId);
    setAssigning(b);
  };

  /**
   * Give an existing booking the tables picked on the plan. A PATCH carrying
   * `floorTables` only — everything else about the evening was decided on the
   * Events page and must not be rewritten from here.
   */
  const saveAssignment = async () => {
    if (!assigning || !current || pickedList.length === 0) return;
    setBusyBooking(true);
    setFlash(null);
    try {
      await eventService.update(assigning.eventNumber, { floorTables: pickedList, hallId: current.id });
      const { eventNumber } = assigning;
      setAssigning(null);
      setPicked({});
      await queryClient.invalidateQueries({ queryKey: DAY_KEY(day) });
      await queryClient.invalidateQueries({ queryKey: SCHEDULE_KEY(schedFrom, schedTo) });
      setFlash(t('fm_tables_assigned', { number: String(eventNumber) }));
    } catch (error) {
      setNotice(t('fm_booking_failed', { message: errorText(error) }));
    } finally {
      setBusyBooking(false);
    }
  };

  const createArea = async () => {
    if (!areaForm) return;
    const capacity = Number(areaForm.capacity.replace(/\s/g, ''));
    if (!areaForm.name.trim() || !Number.isInteger(capacity) || capacity <= 0) return;
    const start = defaultAreaSize(areaForm.kind);
    const row = await commit(null, () => floorMapService.createArea({
      name: areaForm.name.trim(), kind: areaForm.kind, capacity, mapWidth: start.width, mapHeight: start.height,
    }));
    if (row) {
      patchCache((m) => ({ ...m, areas: [...m.areas, row] }));
      void queryClient.invalidateQueries({ queryKey: ['halls'] });
      setAreaForm(null);
      // A new area is where the next thing happens, so it opens at once.
      switchArea(row.id);
    }
  };

  // ── Pointer handling ──────────────────────────────────────────────────────

  /** A pointer position in map units, whatever the zoom and scroll. */
  const toMap = (event: { clientX: number; clientY: number }) => {
    const ctm = svgRef.current?.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  const beginDrag = (event: ReactPointerEvent<Element>, next: Drag) => {
    event.stopPropagation();
    // `arranging` rather than `editing`, so a table can be nudged while a
    // booking is being taken. The drawing's own drags are still the drawing
    // editor's — they begin on the feature layer, which takes no pointer
    // events outside it.
    if (!editing && !arranging) return;
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    setDrag(next);
  };

  const onTablePointerDown = (event: ReactPointerEvent<SVGGElement>, table: MapTable) => {
    // While the drawing is being edited the tables take no pointer events at
    // all (see the CSS), so this cannot be reached from there — which is what
    // lets a press land on the zone UNDER a table.
    //
    // Picking tables to merge: a press TICKS the table and does nothing else.
    // No selection and no drag, because during a merge every press on the plan
    // is an answer to "which tables?" — and a drag that also moved one of them
    // would rearrange the room while being asked a question about it.
    if (merging) {
      event.stopPropagation();
      setMerging((prev) => {
        const list = prev ?? [];
        return list.includes(table.id) ? list.filter((id) => id !== table.id) : [...list, table.id];
      });
      return;
    }
    setSelectedId(table.id);
    // The plain day view: a press is about the BOOKING on that table.
    //
    // While one is being DRAFTED the press only selects — the table's own
    // panel then offers everything the layout editor offers plus a
    // highlighted Reserve. It used to add the table there and then, which
    // meant the press could not also mean "show me this table" or "move it",
    // and those are what the layout editor is for.
    if (!editing && !booking && !assigning) {
      setOpenBooking(holders.get(table.id) ?? null);
      setOpenTableId(table.id);
    }
    const p = toMap(event);
    beginDrag(event, { type: 'move', id: table.id, dx: p.x - table.x, dy: p.y - table.y, x: table.x, y: table.y, moved: false });
  };

  const onTableHandlePointerDown = (event: ReactPointerEvent<SVGElement>, table: MapTable) => {
    const current = tableSize(table.shape, table.seats, table);
    beginDrag(event, { type: 'resize-table', id: table.id, ...current, moved: false });
  };

  const onAreaHandlePointerDown = (event: ReactPointerEvent<SVGRectElement>) => {
    const p = toMap(event);
    beginDrag(event, { type: 'resize-area', startX: p.x, startY: p.y, baseW: stored.width, baseH: stored.height, ...stored, moved: false });
  };

  /**
   * A press on the drawing.
   *
   * The whole feature layer takes the press, not each shape, because shapes
   * overlap by design — a zone over a walkway — and an SVG child only receives
   * what is not covered by a sibling above it. `featureAt` answers with the
   * TOPMOST shape under the point, which is the one a person believes they
   * pressed.
   */
  const onFeatureLayerPointerDown = (event: ReactPointerEvent<SVGGElement>) => {
    if (!editingZones) return;
    const p = toMap(event);
    const index = featureAt(features, p.x, p.y);
    setSelectedFeature(index);
    if (index === null) return;
    const box = featureBox(features[index]);
    beginDrag(event, {
      type: 'move-feature', index,
      dx: p.x - box.x, dy: p.y - box.y, baseX: box.x, baseY: box.y, x: box.x, y: box.y, moved: false,
    });
  };

  const onFeatureHandlePointerDown = (event: ReactPointerEvent<SVGElement>, index: number) => {
    const f = features[index];
    if (!f || (f.shape !== 'rect' && f.shape !== 'ellipse')) return;
    beginDrag(event, { type: 'resize-feature', index, width: f.width, height: f.height, moved: false });
  };

  const onVertexPointerDown = (event: ReactPointerEvent<SVGElement>, index: number, at: number) => {
    const f = features[index];
    if (!f || f.shape !== 'polygon') return;
    const [x, y] = f.points[at];
    beginDrag(event, { type: 'move-vertex', index, at, x, y, moved: false });
  };

  const onFeatureLabelPointerDown = (event: ReactPointerEvent<SVGElement>, index: number) => {
    const f = features[index];
    if (!f) return;
    const [x, y] = featureLabelAt(f);
    setSelectedFeature(index);
    beginDrag(event, { type: 'move-label', index, x, y, moved: false });
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = toMap(event);
    if (drag.type === 'move') {
      const x = p.x - drag.dx;
      const y = p.y - drag.dy;
      setDrag({ ...drag, x, y, moved: drag.moved || Math.hypot(x - drag.x, y - drag.y) > DRAG_THRESHOLD });
    } else if (drag.type === 'resize-table') {
      const table = areaTables.find((x) => x.id === drag.id);
      if (!table) return;
      // Measured in the table's own axes, so a table turned 45° still widens
      // along its length. The resize is symmetric about the centre: the
      // handle's distance from it is half the new size.
      const rad = (-table.rotation * Math.PI) / 180;
      const dx = p.x - table.x;
      const dy = p.y - table.y;
      const lx = Math.abs(dx * Math.cos(rad) - dy * Math.sin(rad));
      const ly = Math.abs(dx * Math.sin(rad) + dy * Math.cos(rad));
      const wanted = table.shape === 'ROUND' ? { w: 2 * Math.max(lx, ly), h: 2 * Math.max(lx, ly) } : { w: 2 * lx, h: 2 * ly };
      const fitted = fitTableSize(table.shape, table.seats, wanted.w, wanted.h);
      setDrag({ ...drag, ...fitted, moved: true });
    } else if (drag.type === 'move-feature') {
      const x = p.x - drag.dx;
      const y = p.y - drag.dy;
      setDrag({ ...drag, x, y, moved: drag.moved || Math.hypot(x - drag.baseX, y - drag.baseY) > DRAG_THRESHOLD });
    } else if (drag.type === 'resize-feature') {
      const f = features[drag.index];
      if (!f || (f.shape !== 'rect' && f.shape !== 'ellipse')) return;
      // The top-left corner stays put and the bottom-right follows the finger,
      // which is how the table handle and the map handle both already work.
      setDrag({ ...drag, width: Math.round(p.x - f.x), height: Math.round(p.y - f.y), moved: true });
    } else if (drag.type === 'move-vertex') {
      setDrag({ ...drag, x: p.x, y: p.y, moved: true });
    } else if (drag.type === 'move-label') {
      setDrag({ ...drag, x: p.x, y: p.y, moved: true });
    } else {
      const min = minAreaSize(areaTables);
      const width = Math.max(min.width, Math.round(drag.baseW + p.x - drag.startX));
      const height = Math.max(min.height, Math.round(drag.baseH + p.y - drag.startY));
      setDrag({ ...drag, width, height, moved: true });
    }
  };

  const onPointerUp = () => {
    const done = drag;
    setDrag(null);
    if (!done || !done.moved || !current) return;
    if (done.type === 'resize-area') {
      updateArea(current, { mapWidth: done.width, mapHeight: done.height });
      return;
    }
    if (done.type === 'move-feature') {
      editFeature(done.index, (f) => moveFeature(f, done.x - done.baseX, done.y - done.baseY));
      return;
    }
    if (done.type === 'resize-feature') {
      editFeature(done.index, (f) => resizeFeature(f, done.width, done.height));
      return;
    }
    if (done.type === 'move-vertex') {
      editFeature(done.index, (f) => setPolygonPoint(f, done.at, done.x, done.y));
      return;
    }
    if (done.type === 'move-label') {
      editFeature(done.index, (f) => moveLabelTo(f, done.x, done.y));
      return;
    }
    // By the id the drag began on, or that table's copy for the day if one was
    // made while the drag was in flight.
    const table = areaTables.find((x) => x.id === done.id || x.id === copies.current[`${day}|${done.id}`]);
    if (!table) return;
    if (done.type === 'move') updateTable(table, { x: Math.round(done.x), y: Math.round(done.y) });
    else updateTable(table, { width: done.width, height: done.height });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setSelectedId(null); setSelectedFeature(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Drawing ───────────────────────────────────────────────────────────────

  /**
   * The shape as it stands mid-drag.
   *
   * Deliberately the SAME pure functions the commit uses, so what is on screen
   * during a drag is exactly what is written when the finger comes up. A
   * separate preview transform is a second implementation of the geometry, and
   * the two drift into a shape that jumps on release.
   */
  const previewFeature = (f: MapFeature, i: number): MapFeature => {
    if (!drag) return f;
    if (drag.type === 'move-feature' && drag.index === i) return moveFeature(f, drag.x - drag.baseX, drag.y - drag.baseY);
    if (drag.type === 'resize-feature' && drag.index === i) return resizeFeature(f, drag.width, drag.height);
    if (drag.type === 'move-vertex' && drag.index === i) return setPolygonPoint(f, drag.at, drag.x, drag.y);
    if (drag.type === 'move-label' && drag.index === i) return moveLabelTo(f, drag.x, drag.y);
    return f;
  };

  const renderFeature = (raw: MapFeature, i: number) => {
    const f = previewFeature(raw, i);
    const paint = FEATURE_PAINT[f.kind] ?? FEATURE_PAINT.zone;
    const color = f.color ?? 'var(--adm-accent)';
    const style = { fill: color, fillOpacity: paint.fill, stroke: paint.stroke ? color : 'none', strokeOpacity: paint.stroke, strokeWidth: 3 * unit };
    let body = null;
    if (f.shape === 'rect') body = <rect x={f.x} y={f.y} width={f.width} height={f.height} rx={6 * unit} style={style} />;
    else if (f.shape === 'ellipse') body = <ellipse cx={f.x + f.width / 2} cy={f.y + f.height / 2} rx={f.width / 2} ry={f.height / 2} style={style} />;
    else if (f.shape === 'polygon') body = <polygon points={f.points.map((p) => p.join(',')).join(' ')} style={style} />;
    const [lx, ly] = featureLabelAt(f);
    const picked = editingZones && selectedFeature === i;
    const box = featureBox(f);
    return (
      <g key={i} className={`fm-feature is-${f.kind}${picked ? ' is-picked' : ''}`}>
        {body}
        {/* A standing label has no shape of its own, so in the editor it is
            given a visible anchor — otherwise an unnamed one is invisible and
            cannot be found again to name it. */}
        {editingZones && f.shape === 'point' && (
          <circle className="fm-feature-anchor" cx={f.x} cy={f.y} r={10 * unit} />
        )}
        {picked && (
          <>
            {/* The outline of what is selected, round the shape's box. Drawn
                for every shape including a polygon, so a selected shape reads
                as selected whatever it is. */}
            <rect
              className="fm-feature-frame"
              x={box.x} y={box.y} width={box.width} height={box.height}
              strokeWidth={2 * unit}
            />
            {(f.shape === 'rect' || f.shape === 'ellipse') && (
              <g className="fm-feature-handle" onPointerDown={(e) => onFeatureHandlePointerDown(e, i)}>
                <circle cx={f.x + f.width} cy={f.y + f.height} r={18 * unit} className="fm-hit" />
                <rect
                  x={f.x + f.width - 8 * unit} y={f.y + f.height - 8 * unit}
                  width={16 * unit} height={16 * unit} rx={3 * unit}
                />
              </g>
            )}
            {f.shape === 'polygon' && f.points.map((pt, at) => (
              <g key={at} className="fm-feature-vertex" onPointerDown={(e) => onVertexPointerDown(e, i, at)}>
                <circle cx={pt[0]} cy={pt[1]} r={16 * unit} className="fm-hit" />
                <circle cx={pt[0]} cy={pt[1]} r={7 * unit} />
              </g>
            ))}
          </>
        )}
        {f.label && (
          <text
            className={`fm-feature-label${editingZones ? ' is-draggable' : ''}`}
            x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
            style={{ fontSize: 26 * unit }}
            onPointerDown={editingZones ? (e) => onFeatureLabelPointerDown(e, i) : undefined}
          >
            {f.label}
          </text>
        )}
      </g>
    );
  };

  const renderTable = (table: MapTable) => {
    const moving = drag?.type === 'move' && drag.id === table.id ? drag : null;
    const resizing = drag?.type === 'resize-table' && drag.id === table.id ? drag : null;
    const cx = moving ? moving.x : table.x;
    const cy = moving ? moving.y : table.y;
    const sized = resizing ? { width: resizing.width, height: resizing.height } : table;
    const { width, height } = tableSize(table.shape, table.seats, sized);
    const selected = selectedId === table.id;
    const fill = tableFill(table, holders, seatedAt);
    const labelSize = clampNum(Math.min(width, height) * 0.36, 14, 30);
    return (
      <g
        key={table.id}
        className={[
          'fm-table-group',
          selected ? 'is-selected' : '',
          overlapping.has(table.id) ? 'is-overlapping' : '',
          arranging ? 'is-editable' : '',
          // Inert while the DRAWING is edited, so a press reaches the zone
          // under the table — "tables sit on top of zones" has to be true of
          // the pointer as well as of the paint.
          editingZones ? 'is-inert' : '',
          moving ? 'is-dragging' : '',
          // The day's bookings. Not while editing: there the map is furniture
          // being arranged, and colouring it by an evening's bookings would
          // say a table cannot be moved when it can.
          !editing && holders.has(table.id) ? 'is-taken' : '',
          // Reserved with seats still to sell. A separate class rather than a
          // shade of `is-taken`, so the fill can carry it the way the printed
          // sheet's does.
          !editing && fill === 'partly' ? 'is-partly' : '',
          !editing && table.id in picked ? 'is-picked' : '',
          // Ticked for a merge. Its own class rather than `is-picked`: that
          // one belongs to a booking, and the two never show at once anyway
          // (one is the day view, the other the layout editor).
          merging?.includes(table.id) ? 'is-merging' : '',
        ].filter(Boolean).join(' ')}
        onPointerDown={(e) => onTablePointerDown(e, table)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(table.id); } }}
        role="button"
        tabIndex={0}
        aria-label={`${t('fm_table', { label: table.label })}, ${t('fm_seats')}: ${table.seats}`}
      >
        <g transform={`translate(${cx} ${cy}) rotate(${table.rotation})`}>
          {chairsFor(table.shape, table.seats, sized).map((chair, i) => (
            <rect
              key={i}
              className="fm-chair"
              x={-CHAIR_WIDTH / 2}
              y={-CHAIR_DEPTH / 2}
              width={CHAIR_WIDTH}
              height={CHAIR_DEPTH}
              rx={5}
              transform={`translate(${chair.x} ${chair.y}) rotate(${chair.angle})`}
            />
          ))}
          {table.shape === 'ROUND'
            ? <circle className="fm-top" r={width / 2} />
            : <rect className="fm-top" x={-width / 2} y={-height / 2} width={width} height={height} rx={Math.min(8, width / 6)} />}
          {arranging && selected && (
            // The resize handle, on the table's own corner so it turns with it.
            <g className="fm-table-handle" onPointerDown={(e) => onTableHandlePointerDown(e, table)}>
              <circle cx={width / 2} cy={height / 2} r={18 * unit} className="fm-hit" />
              <rect x={width / 2 - 8 * unit} y={height / 2 - 8 * unit} width={16 * unit} height={16 * unit} rx={3 * unit} />
            </g>
          )}
        </g>
        {/* The number is drawn upright whatever the table's rotation — a label
            turned 45° is a label nobody reads across a room. */}
        <text className="fm-table-label" x={cx} y={cy - labelSize * 0.12} textAnchor="middle" dominantBaseline="middle" style={{ fontSize: labelSize }}>
          {table.label}
        </text>
        <text className="fm-table-seats" x={cx} y={cy + labelSize * 0.72} textAnchor="middle" dominantBaseline="middle" style={{ fontSize: labelSize * 0.5 }}>
          {/* Who has it, when somebody does — the number a waiter reads off
              the map is the party's, not the table's capacity. */}
          {!editing && picked[table.id] !== undefined ? `${picked[table.id]}/${table.seats}`
            // A part-filled table says how full it is, in the sheet's own
            // notation. A full one keeps the party's NAME, which is what a
            // waiter reads off the map, and needs no figure: the table is full.
            : !editing && fill === 'partly' ? `${seatedAt.get(table.id) ?? 0}/${table.seats}`
            : !editing && holders.get(table.id) ? holders.get(table.id)!.customerName
            : table.seats}
        </text>
      </g>
    );
  };

  // ── Panel ─────────────────────────────────────────────────────────────────

  const kindLabel = (kind: string) => (kind === 'OUTDOOR' ? t('fm_kind_outdoor') : t('fm_kind_hall'));

  const tablePanel = (table: MapTable) => {
    const clash = overlapping.has(table.id) && <p className="fm-notice" style={{ margin: '0 0 12px' }}>{t('fm_overlap')}</p>;
    const dims = tableSize(table.shape, table.seats, table);
    const resized = table.width != null && table.height != null;
    const sizeText = `${Math.round(dims.width)} × ${Math.round(dims.height)}`;
    if (!arranging) {
      return (
        <>
          {clash}
          <dl className="fm-facts">
            <dt>{t('fm_table_number')}</dt><dd>{table.label}</dd>
            <dt>{t('fm_seats')}</dt><dd>{table.seats}</dd>
            <dt>{t('fm_shape')}</dt><dd>{table.shape === 'ROUND' ? t('fm_shape_round') : t('fm_shape_rect')}</dd>
            <dt>{t('fm_size')}</dt><dd>{sizeText}</dd>
            <dt>{t('fm_area')}</dt><dd>{current?.name ?? '—'}</dd>
            {/* How full it is on the chosen day. A free table says so rather
                than showing "0 / 6", which reads like a booking for nobody. */}
            <dt>{t('fm_occupancy')}</dt>
            <dd>
              {holders.has(table.id)
                ? t('fm_seats_taken', { seated: seatedAt.get(table.id) ?? table.seats, seats: table.seats })
                : t('fm_free')}
            </dd>
          </dl>
        </>
      );
    }
    return (
      <div className="fm-form">
        <label>
          <span>{t('fm_table_number')}</span>
          {/* Keyed on the table so switching selection resets the draft. */}
          <LabelField key={table.id} value={table.label} onCommit={(label) => updateTable(table, { label })} />
        </label>
        <div>
          <span className="fm-caption">{t('fm_seats')}</span>
          <div className="fm-stepper">
            <button type="button" className="adm-btn-ghost" disabled={table.seats <= MIN_SEATS}
              onClick={() => updateTable(table, { seats: clampSeats(table.seats - 1) })} aria-label="−">−</button>
            <output aria-live="polite">{table.seats}</output>
            <button type="button" className="adm-btn-ghost" disabled={table.seats >= MAX_SEATS}
              onClick={() => updateTable(table, { seats: clampSeats(table.seats + 1) })} aria-label="+">+</button>
          </div>
        </div>
        <div>
          <span className="fm-caption">{t('fm_shape')}</span>
          <div className="fm-segmented">
            {(['RECT', 'ROUND'] as const).map((shape) => (
              <button key={shape} type="button" aria-pressed={table.shape === shape}
                className={table.shape === shape ? 'is-on' : ''}
                // A new shape starts from its automatic size: a long table's
                // proportions mean nothing to a circle.
                onClick={() => table.shape !== shape && updateTable(table, { shape, width: null, height: null })}>
                {shape === 'ROUND' ? t('fm_shape_round') : t('fm_shape_rect')}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="fm-caption">{t('fm_size')}</span>
          <div className="fm-size-row">
            <output>{sizeText}</output>
            <button type="button" className="adm-btn-ghost" disabled={!resized}
              onClick={() => updateTable(table, { width: null, height: null })}>
              {t('fm_auto_size')}
            </button>
          </div>
          <p className="fm-caption" style={{ margin: '6px 0 0' }}>{t('fm_size_hint')}</p>
        </div>
        <button type="button" className="adm-btn-ghost" disabled={table.shape === 'ROUND'}
          onClick={() => updateTable(table, { rotation: nextRotation(table.rotation) })}>
          {t('fm_rotate')}
        </button>
        {/* Below the controls, not above them: a press of "+" can be what
            causes the overlap, and a notice appearing above the stepper would
            push it out from under the next press. */}
        {clash}
        {/* Only in an editor: a table in one day's layout belongs to that day
            of its area, and the server refuses to carry it into another. */}
        {editing && <label>
          <span>{t('fm_area')}</span>
          <select className="adm-input" value={table.hallId}
            onChange={(e) => {
              const target = areas.find((a) => a.id === e.target.value);
              if (!target) return;
              const others = tables.filter((x) => x.hallId === target.id);
              const room = areaSize(target, others);
              const spot = freeSpot(table, room, others, featuresOf(target))
                ?? clampTable({ x: room.width / 2, y: room.height / 2 }, table, room);
              setSelectedId(null);
              updateTable(table, { hallId: target.id, ...spot });
            }}>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>}
        <button type="button" className="adm-btn-ghost" onClick={() => void duplicateTable(table)}>
          ⧉ {t('fm_duplicate_table')}
        </button>
        {/* In the booking wizard the panel says it at its top already. */}
        {flash && !flow && <p className="fm-flash" role="status" style={{ margin: 0 }}>{flash}</p>}
        <button type="button" className="adm-btn-danger" onClick={() => void deleteTable(table)}>{t('fm_delete_table')}</button>
      </div>
    );
  };

  /**
   * Picking the tables to merge.
   *
   * It takes the panel for as long as it is on, in front of whatever table is
   * selected: during a merge the question on the screen is "which tables?",
   * and leaving a table's own form up beside it would offer a seat stepper
   * for a table that is about to stop existing.
   *
   * The seat count is shown BEFORE the merge, not reported after it, because
   * it is the whole reason for the feature — and the cap is said in the same
   * place, so nobody discovers it by finding a table of 40 where they expected
   * 50.
   */
  const mergeForm = () => (
    <div className="fm-form">
      <p className="fm-caption" style={{ margin: 0 }}>{t('fm_merge_hint')}</p>
      <div className="fm-merge-sum">
        <span className="fm-caption">{t('fm_merge_picked', { count: mergingTables.length })}</span>
        {mergePreview ? (
          <>
            <strong>{t('fm_merge_result', { seats: mergePreview.seats })}</strong>
            <span className="fm-caption">
              {mergingTables.map((x) => x.label).join(' + ')}
            </span>
            <span className="fm-caption">{t('fm_merge_keeps', { label: mergingTables[0].label })}</span>
            {mergePreview.dropped > 0 && (
              <p className="fm-notice" style={{ margin: '8px 0 0' }}>
                {t('fm_merge_capped', { max: MAX_SEATS, dropped: mergePreview.dropped })}
              </p>
            )}
          </>
        ) : (
          <span className="fm-caption">{t('fm_merge_pick_more')}</span>
        )}
      </div>
      <button type="button" className="adm-btn-primary" disabled={!mergePreview || busy}
        onClick={() => void mergeChosen()}>
        {t('fm_merge_do')}
      </button>
      <button type="button" className="adm-btn-ghost" onClick={() => setMerging(null)}>{t('cancel')}</button>
    </div>
  );

  /**
   * A selected table, while a booking is being drafted.
   *
   * The highlighted Reserve comes FIRST, because it is the one thing this
   * screen is asking for; then why it cannot be pressed, if it cannot; then
   * the table's own panel, which here is the layout editor's full form. The
   * way back to the booking's own fields is last, since it is the step after
   * this one rather than a way out.
   */
  const bookingTablePanel = (table: MapTable) => {
    const holder = holders.get(table.id);
    const reserved = table.id in picked;
    const left = seatCap
      ? seatsRemaining(pickedList.filter((s) => s.floorTableId !== table.id), seatCap)
      : null;
    const full = !reserved && left === 0;
    return (
      <div className="fm-form">
        <button type="button" className={reserved ? 'adm-btn-ghost' : 'adm-btn-primary fm-book-btn'}
          disabled={!!holder || full}
          onClick={() => toggleReserved(table)}>
          {reserved ? t('fm_release_table', { label: table.label }) : t('fm_reserve_table', { label: table.label })}
        </button>
        {/* Why not, rather than a dead button: a taken table and a full head
            count are two different reasons and both are fixable. */}
        {holder && (
          <p className="fm-notice" style={{ margin: 0 }}>
            {t('fm_table_taken_by', { label: table.label, number: holder.eventNumber, name: holder.customerName })}
          </p>
        )}
        {full && <p className="fm-notice" style={{ margin: 0 }}>{t('fm_seats_left_none')}</p>}
        {reserved && tableSteppers(seatCap).filter(Boolean).length > 0 && (
          <div className="fm-default">
            <span className="fm-caption">{t('guest_count')}</span>
            {tableSteppers(seatCap)}
          </div>
        )}
        {tablePanel(table)}
        {/* In the wizard the way back is at the top, beside Continue. */}
        {!flow && (
          <button type="button" className="adm-btn-ghost" onClick={() => setSelectedId(null)}>
            ‹ {t('fm_back_to_booking')}
          </button>
        )}
      </div>
    );
  };

  const areaPanel = (area: MapArea) => {
    const stats = t('fm_area_stats', { tables: areaTables.length, seats: seatsIn(areaTables) });
    if (mode === 'view') {
      return (
        <dl className="fm-facts">
          <dt>{t('fm_kind')}</dt><dd>{kindLabel(area.kind)}</dd>
          <dt>{t('capacity')}</dt><dd>{area.capacity}</dd>
          <dt>{t('fm_seats')}</dt><dd>{stats}</dd>
          <dt>{t('fm_drawing')}</dt><dd>{t('fm_features_count', { count: features.length })}</dd>
          <dt>{t('fm_layout')}</dt>
          <dd>{dayLayouts.includes(area.id) ? t('fm_layout_day') : t('fm_layout_standing')}</dd>
        </dl>
      );
    }

    // ── The drawing ─────────────────────────────────────────────────────────
    // "Edit map" is about what the room IS: its name, what kind of area it is,
    // and the shapes under the tables. The furniture is the other mode's.
    if (editingZones) {
      return (
        <div className="fm-form">
          <label>
            <span>{t('name')}</span>
            <LabelField key={area.id} value={area.name} maxLength={100} onCommit={(name) => updateArea(area, { name })} />
          </label>
          <div>
            <span className="fm-caption">{t('fm_kind')}</span>
            <div className="fm-segmented">
              {(['HALL', 'OUTDOOR'] as const).map((kind) => (
                <button key={kind} type="button" aria-pressed={area.kind === kind}
                  className={area.kind === kind ? 'is-on' : ''}
                  onClick={() => area.kind !== kind && updateArea(area, { kind })}>
                  {kindLabel(kind)}
                </button>
              ))}
            </div>
          </div>
          <p className="fm-caption" style={{ margin: 0 }}>{t('fm_map_size')}: {stored.width} × {stored.height}</p>

          {/* There is no "default layout" to save or revert to any more:
              what the two editors change IS the default, and a booking's
              rearrangement belongs to its own day (see ownLayout). */}
          {flash && <p className="fm-flash" role="status">{flash}</p>}

          <button type="button" className="adm-btn-danger" onClick={() => deleteArea(area)}>{t('fm_delete_area')}</button>
        </div>
      );
    }

    // ── The table layout ────────────────────────────────────────────────────
    return (
      <div className="fm-form">
        <p className="fm-caption" style={{ margin: 0 }}>{stats}</p>
        <p className="fm-caption" style={{ margin: 0 }}>{t('fm_map_size')}: {stored.width} × {stored.height}</p>
        <button type="button" className="adm-btn-primary" onClick={() => void addTable()}>{t('fm_add_table_here')}</button>
        {/* Merging is NOT here any more: it moved into taking a booking
            (BookingWizardPage, stage 3), because tables are pushed together
            for a party — the moment somebody knows the party is ten. */}
        {flash && <p className="fm-flash" role="status">{flash}</p>}
      </div>
    );
  };

  /**
   * The palette and the list of shapes — ALWAYS up while the drawing is being
   * edited, never a branch of the panel below.
   *
   * It was a part of the area's panel at first, which meant that selecting a
   * shape replaced the one row that adds another: drawing a second zone
   * required deselecting the first, which nothing on the screen said. Adding
   * shapes IS the job in this mode, so it does not get hidden by doing it.
   *
   * The list is in PAINTING ORDER, which is what "send back" and "bring
   * forward" move a shape through — and it is the only way to reach a shape
   * that another one covers completely.
   */
  const drawingPalette = () => (
    <div className="fm-draw">
        <span className="fm-caption">{t('fm_add_shape')}</span>
        <div className="fm-draw-kinds">
          {EDITABLE_KINDS.map((kind) => (
            <button key={kind} type="button" className="adm-btn-ghost"
              disabled={!canAddFeature(features)}
              onClick={() => addFeature(kind)}>
              + {t(`fm_kind_${kind}` as Parameters<typeof translate>[0])}
            </button>
          ))}
        </div>
      <p className="fm-caption" style={{ margin: '8px 0 0' }}>{t('fm_tables_over_zones')}</p>
    </div>
  );

  /**
   * Every shape, in painting order.
   *
   * LAST in the panel, below the selected shape's own controls: it is the
   * tallest block and the least often used, and above them it pushed the
   * controls for the shape somebody had just pressed off the bottom of the
   * screen.
   */
  const drawingList = () => (
      <div className="fm-draw">
        <span className="fm-caption">{t('fm_drawing')} · {features.length}</span>
        {features.length === 0 ? (
          <p className="fm-caption" style={{ margin: '6px 0 0' }}>{t('fm_no_features')}</p>
        ) : (
          <div className="fm-feature-list">
            {features.map((f, i) => (
              <button key={i} type="button"
                className={`fm-feature-row${selectedFeature === i ? ' is-on' : ''}`}
                onClick={() => setSelectedFeature(i)}>
                <i className="fm-swatch" style={{ background: f.color ?? 'var(--adm-accent)' }} />
                <span className="fm-feature-row-name">
                  {f.label || t(`fm_kind_${f.kind}` as Parameters<typeof translate>[0])}
                </span>
                <span className="fm-feature-row-kind">{t(`fm_kind_${f.kind}` as Parameters<typeof translate>[0])}</span>
              </button>
            ))}
          </div>
        )}
      </div>
  );

  /**
   * The shape being edited.
   *
   * Its own panel rather than a branch of the area's, because this is the one
   * place in the product where a drawing is made and it needs the room: a
   * kind, a name, a colour, a shape, its corners and its place in the
   * painting order.
   */
  const featurePanel = (f: MapFeature, index: number) => {
    const box = featureBox(f);
    const isBox = f.shape === 'rect' || f.shape === 'ellipse';
    return (
      <div className="fm-form">
        <div>
          <span className="fm-caption">{t('fm_feature_kind')}</span>
          <div className="fm-segmented is-wrap">
            {EDITABLE_KINDS.map((kind) => (
              <button key={kind} type="button" aria-pressed={f.kind === kind}
                className={f.kind === kind ? 'is-on' : ''}
                onClick={() => f.kind !== kind && editFeature(index, (x) => ({ ...x, kind }))}>
                {t(`fm_kind_${kind}` as Parameters<typeof translate>[0])}
              </button>
            ))}
          </div>
          {/* Where nobody is seated. Said here because it is the whole
              difference between a zone and the pool, and it is invisible
              otherwise until somebody wonders why a table will not go there. */}
          <p className="fm-caption" style={{ margin: '8px 0 0' }}>
            {f.kind === 'water' || f.kind === 'stage' ? t('fm_feature_blocking') : t('fm_feature_seatable')}
          </p>
        </div>

        <label>
          <span>{t('fm_feature_name')}</span>
          {/* Clearable, unlike a table number: a zone with no name is an
              ordinary thing, and an empty name must DELETE the key rather than
              store an empty string, which the server refuses. */}
          <LabelField key={`${index}-label`} value={f.label ?? ''} maxLength={FEATURE_LIMITS.labelMax} allowEmpty
            onCommit={(label) => editFeature(index, (x) => withLabel(x, label))} />
        </label>

        <div>
          <span className="fm-caption">{t('fm_feature_color')}</span>
          <div className="fm-colors">
            <ColorField
              key={`${index}-color`}
              value={f.color ?? DEFAULT_FEATURE_COLOR[f.kind]}
              label={t('fm_feature_color')}
              onCommit={(color) => editFeature(index, (x) => withColor(x, color))}
            />
            {FEATURE_PALETTE.map((hex) => (
              <button key={hex} type="button" className={`fm-color${f.color === hex ? ' is-on' : ''}`}
                style={{ background: hex }} title={hex} aria-label={hex}
                onClick={() => editFeature(index, (x) => withColor(x, hex))} />
            ))}
          </div>
        </div>

        <div>
          <span className="fm-caption">{t('fm_feature_shape')}</span>
          {f.shape === 'point' ? (
            <p className="fm-caption" style={{ margin: '6px 0 0' }}>{t('fm_shape_point_hint')}</p>
          ) : (
            <>
              <div className="fm-segmented">
                {(['rect', 'ellipse'] as const).map((shape) => (
                  <button key={shape} type="button" aria-pressed={f.shape === shape}
                    className={f.shape === shape ? 'is-on' : ''}
                    onClick={() => editFeature(index, (x) => setBoxShape(x, shape))}>
                    {shape === 'rect' ? t('fm_shape_rect') : t('fm_shape_ellipse')}
                  </button>
                ))}
                <button type="button" aria-pressed={f.shape === 'polygon'}
                  className={f.shape === 'polygon' ? 'is-on' : ''}
                  onClick={() => f.shape !== 'polygon' && editFeature(index, toPolygon)}>
                  {t('fm_shape_polygon')}
                </button>
              </div>
              {/* The way to an arbitrary outline without a freehand tool: draw
                  the rectangle the zone roughly is, make it a polygon, then
                  drag its corners onto the real walls. */}
              {f.shape !== 'polygon' && (
                <p className="fm-caption" style={{ margin: '8px 0 0' }}>{t('fm_polygon_hint')}</p>
              )}
              {f.shape === 'polygon' && (
                <div className="fm-size-row">
                  <span className="fm-caption">{t('fm_corners', { count: f.points.length })}</span>
                  <div className="fm-stepper">
                    <button type="button" className="adm-btn-ghost"
                      disabled={f.points.length <= FEATURE_LIMITS.polygonMin}
                      title={t('fm_remove_corner')} aria-label={t('fm_remove_corner')}
                      onClick={() => editFeature(index, (x) => removePolygonCorner(x, x.shape === 'polygon' ? x.points.length - 1 : 0))}>−</button>
                    <button type="button" className="adm-btn-ghost"
                      disabled={f.points.length >= FEATURE_LIMITS.polygonMax}
                      title={t('fm_add_corner')} aria-label={t('fm_add_corner')}
                      onClick={() => editFeature(index, addPolygonCorner)}>+</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {isBox && (
          <p className="fm-caption" style={{ margin: 0 }}>
            {t('fm_size')}: {Math.round(box.width)} × {Math.round(box.height)}
          </p>
        )}

        {/* Where the name sits. Dragged on the plan; this is the way back. */}
        {f.label && (
          <div className="fm-size-row">
            <span className="fm-caption">{f.labelAt ? t('fm_name_moved') : t('fm_name_centred')}</span>
            <button type="button" className="adm-btn-ghost" disabled={!f.labelAt}
              onClick={() => editFeature(index, clearLabelAt)}>
              {t('fm_centre_name')}
            </button>
          </div>
        )}

        {/* The painting order. A zone drawn after a walkway simply covers it,
            and without this there is no way back but deleting one of them. */}
        <div>
          <span className="fm-caption">{t('fm_feature_order', { n: index + 1, of: features.length })}</span>
          <div className="fm-size-row">
            <button type="button" className="adm-btn-ghost" disabled={index === 0}
              onClick={() => moveFeatureOrder(index, index - 1)}>{t('fm_send_back')}</button>
            <button type="button" className="adm-btn-ghost" disabled={index >= features.length - 1}
              onClick={() => moveFeatureOrder(index, index + 1)}>{t('fm_bring_forward')}</button>
          </div>
        </div>

        <button type="button" className="adm-btn-danger" onClick={() => deleteFeature(index)}>
          {t('fm_delete_feature')}
        </button>
      </div>
    );
  };

  /**
   * A booking the admin clicked on the map.
   *
   * `clicked` is the table they pressed, when they pressed one: its own
   * seated-of-capacity is answered first, because that is the question the
   * click asked. The rest of the card is about the whole booking.
   */
  const bookingCard = (b: MapBooking, clicked?: MapTable | null) => (
    <div className="fm-booking-card">
      {clicked && (
        <div className="fm-seatcount">
          <span className="fm-caption">{t('fm_table', { label: clicked.label })}</span>
          <strong>{t('fm_seats_taken', {
            seated: b.wholeHall ? clicked.seats : (seatedAt.get(clicked.id) ?? clicked.seats),
            seats: clicked.seats,
          })}</strong>
          {/* Only when there are any, and never for a whole-area booking: the
              room is let as one, so its spare seats are not for sale. */}
          {!b.wholeHall && (clicked.seats - (seatedAt.get(clicked.id) ?? clicked.seats)) > 0 && (
            <span className="fm-caption">
              {t('fm_seats_free', { count: clicked.seats - (seatedAt.get(clicked.id) ?? clicked.seats) })}
            </span>
          )}
        </div>
      )}
      <dl className="fm-facts">
        <dt>{t('fm_booking')}</dt><dd>#{b.eventNumber}</dd>
        <dt>{t('fm_booked_by')}</dt><dd>{b.customerName}</dd>
        {b.customerPhone && (<><dt>{t('customer_phone')}</dt><dd>{b.customerPhone}</dd></>)}
        <dt>{t('event_time')}</dt><dd>{clockOf(b.eventDate)}</dd>
        <dt>{t('guest_count')}</dt><dd>{b.guestCount}</dd>
        <dt>{t('status')}</dt><dd>{b.status}</dd>
        <dt>{t('fm_chosen_tables')}</dt>
        <dd>
          {b.wholeHall ? t('fm_whole_area_taken')
            : assignsNoTables(b) ? t('fm_no_tables_yet')
            : b.floorTables
              .map((x) => tables.find((y) => y.id === x.floorTableId)?.label)
              .filter(Boolean).join(', ')}
        </dd>
        {b.notes && (<><dt>{t('notes')}</dt><dd>{b.notes}</dd></>)}
      </dl>
      {/* The remedy for a booking with no tables, and the reason one is
          listed at all: pick them on the plan rather than retyping the
          evening on the Events page. */}
      {assignsNoTables(b) && !editing && (
        <button type="button" className="adm-btn-primary" onClick={() => startAssigning(b)}>
          {t('fm_assign_tables')}
        </button>
      )}
      <button type="button" className="adm-btn-ghost"
        onClick={() => navigate(`${eventsPath(role)}?event=${b.eventNumber}`)}>
        {t('fm_open_event')}
      </button>
      <button type="button" className="adm-btn-ghost"
        onClick={() => { setOpenBooking(null); setOpenTableId(null); }}>{t('done')}</button>
    </div>
  );

  /**
   * The chosen tables with the guests at each.
   *
   * `cap` is the head count the booking was made for, or null when the tables
   * themselves supply it: a new booking from the map has no figure typed
   * anywhere, while an existing one is already priced on its own — so there the
   * stepper stops when the seats reach it.
   */
  const tableSteppers = (cap: number | null) => {
    const left = cap === null ? null : seatsRemaining(pickedList, cap);
    return pickedList.map((s) => {
      const table = tables.find((x) => x.id === s.floorTableId);
      if (!table) return null;
      return (
        <div key={s.floorTableId} className="fm-size-row">
          <span>{t('fm_table', { label: table.label })}</span>
          <div className="fm-stepper">
            <button type="button" className="adm-btn-ghost" disabled={s.guestCount <= 1}
              onClick={() => setPicked((p) => ({ ...p, [s.floorTableId]: s.guestCount - 1 }))}>−</button>
            <output>{s.guestCount}</output>
            <button type="button" className="adm-btn-ghost" disabled={s.guestCount >= table.seats || left === 0}
              onClick={() => setPicked((p) => ({ ...p, [s.floorTableId]: s.guestCount + 1 }))}>+</button>
          </div>
        </div>
      );
    });
  };

  /** Filling in the tables of a booking that arrived without any. */
  const assignForm = (b: MapBooking) => {
    const seated = pickedList.reduce((sum, s) => sum + s.guestCount, 0);
    return (
      <div className="fm-form">
        <dl className="fm-facts">
          <dt>{t('fm_booking')}</dt><dd>#{b.eventNumber}</dd>
          <dt>{t('fm_booked_by')}</dt><dd>{b.customerName}</dd>
          <dt>{t('event_time')}</dt><dd>{clockOf(b.eventDate)}</dd>
        </dl>
        <p className="fm-caption" style={{ margin: 0 }}>
          {b.guestCount > 0
            ? t('fm_seated_of', { seated, of: b.guestCount })
            : t('fm_total_guests', { count: seated })}
        </p>
        {pickedList.length === 0 && <p className="fm-caption" style={{ margin: 0 }}>{t('fm_assign_hint')}</p>}
        {tableSteppers(b.guestCount > 0 ? b.guestCount : null)}
        <button type="button" className="adm-btn-primary"
          disabled={busyBooking || pickedList.length === 0}
          onClick={() => void saveAssignment()}>
          {t('save')}
        </button>
        <button type="button" className="adm-btn-ghost" onClick={() => { setAssigning(null); setPicked({}); }}>
          {t('cancel')}
        </button>
      </div>
    );
  };

  /**
   * The booking being taken — stage 3 of the wizard.
   *
   * What was typed on the stages before is shown as FACTS with one way back to
   * change it, not as fields again: a second copy of the name field here is a
   * second place to type it, and the two would disagree. What this stage asks
   * for is the tables — reserve, re-seat, merge — and the one primary button
   * says what pressing it leads to.
   */
  const bookingForm = () => {
    if (!flow || !booking) return null;
    const seated = pickedList.reduce((sum, s) => sum + s.guestCount, 0);
    const kindText = booking.menuKind === 'banquet' ? t('menu_kind_banquet')
      : booking.menuKind === 'dining' ? t('menu_kind_dining')
      : t('menu_kind_skip');
    return (
      <div className="fm-form">
        <dl className="fm-facts">
          <dt>{t('bw_stage_type')}</dt><dd>{kindText}</dd>
          <dt>{t('fm_booked_by')}</dt><dd>{booking.name}</dd>
          {booking.phone && (<><dt>{t('customer_phone')}</dt><dd>{booking.phone}</dd></>)}
          <dt>{t('fm_day')}</dt><dd>{day} · {booking.time}</dd>
          {seatCap !== null && (<><dt>{t('guest_count')}</dt><dd>{seatCap}</dd></>)}
        </dl>

        <p className="fm-caption" style={{ margin: 0 }}>
          {nothing
            ? t('fm_pick_or_whole')
            : wholeChosen
            ? (canTakeWholeArea ? t('fm_whole_area') : t('fm_whole_area_unavailable'))
            : seatCap !== null
              ? t('fm_seated_of', { seated, of: seatCap })
              : t('fm_total_guests', { count: seated })}
        </p>
        {tableSteppers(seatCap)}

        {/* Merging lives HERE now, not in the layout editor: tables are pushed
            together for a party, and this is the moment somebody knows the
            party is ten. The merged table is reserved for the booking at once
            (see mergeChosen). */}
        <button type="button" className="adm-btn-ghost" disabled={areaTables.length < 2}
          onClick={() => { setSelectedId(null); setFlash(null); setMerging([]); }}>
          {t('fm_merge')}
        </button>

        {/* Nothing chosen is not "the whole area" any more — it says what is
            missing instead of letting an entire venue out by default. */}
        {nothing && <p className="fm-caption fm-need-tables" role="status" style={{ margin: 0 }}>{t('fm_need_tables')}</p>}
      </div>
    );
  };

  // ── Page ──────────────────────────────────────────────────────────────────

  // Continue stays shut until the booking holds a table (or the whole area).
  const nothing = pickedList.length === 0 && !wholeChosen;
  const nextLabel = booking?.menuKind === 'banquet' ? t('bw_next_banquet')
    : booking?.menuKind === 'dining' ? t('bw_next_dining')
    : t('bw_next_skip');

  return (
    <main className={`fm-page${flow ? ' is-flow' : ''}`}>
      {/* In the wizard the stage list and its tip take the title's place. */}
      {flow && flow.header}
      <div className="fm-head">
        {!flow && (
          <div>
            <h1 className="adm-title" style={{ margin: 0 }}>{t('fm_title')}</h1>
            <p className="fm-caption" style={{ margin: '6px 0 0' }}>{t('fm_subtitle')}</p>
          </div>
        )}
        <div className="fm-toolbar">
          {flow && (
            <button type="button" className="adm-btn-ghost fm-flow-back" onClick={flow.onBack}>
              ‹ {t('fm_back_to_booking')}
            </button>
          )}
          {/* "+ New booking" is not here any more: it is in the section's
              header beside the Tablet link (SupervisorLayout), and opens the
              booking wizard as a page of its own. */}
          {arranging && (
            <button type="button" className="adm-btn-ghost" disabled={!current} onClick={() => void addTable()}>
              {t('fm_add_table')}
            </button>
          )}
          {/* Merging belongs to taking a booking. Up here as well as in the
              booking's panel because the panel belongs to whatever is
              SELECTED — with a table selected the panel's own button is off
              the screen, and nothing says deselecting would bring it back. */}
          {/* The whole area is its OWN, clearly marked choice beside the plan —
              never what an empty selection silently means. Choosing it drops
              any picked tables; picking a table drops it again. */}
          {booking && !merging && (
            <button type="button"
              className={`fm-whole-btn ${wholeChosen ? 'adm-btn-primary is-on' : 'adm-btn-ghost'}`}
              aria-pressed={wholeChosen}
              disabled={!current || (!wholeChosen && !canTakeWholeArea)}
              title={!canTakeWholeArea ? t('fm_whole_area_unavailable') : undefined}
              onClick={() => {
                if (wholeChosen) { setWholeChosen(false); return; }
                setPicked({});
                setSelectedId(null);
                setWholeChosen(true);
              }}>
              {wholeChosen ? `✓ ${t('fm_whole_area_chosen')}` : `▣ ${t('fm_book_whole_area')}`}
            </button>
          )}
          {booking && !merging && (
            <button type="button" className="adm-btn-ghost" disabled={!current || areaTables.length < 2}
              onClick={() => { setSelectedId(null); setFlash(null); setMerging([]); }}>
              {t('fm_merge')}
            </button>
          )}
          {/* Two editors, never both: each is a toggle that leaves the other
              off, and `switchMode` is the one place that drops the selections
              and any drag in flight — a table selected in the layout editor
              means nothing to the drawing editor. */}
          {/* Not while a booking is being taken: the wizard's stage 3 already
              arranges tables, and the drawing is not what a booking is about. */}
          {!flow && (
            <>
              <button type="button" className={editingTables ? 'adm-btn-primary' : 'adm-btn-ghost'}
                aria-pressed={editingTables} disabled={!current}
                onClick={() => switchMode(editingTables ? 'view' : 'tables')}>
                {editingTables ? t('fm_done') : t('fm_edit_tables')}
              </button>
              <button type="button" className={editingZones ? 'adm-btn-primary' : 'adm-btn-ghost'}
                aria-pressed={editingZones} disabled={!current}
                onClick={() => switchMode(editingZones ? 'view' : 'zones')}>
                {editingZones ? t('fm_done') : t('fm_edit')}
              </button>
            </>
          )}
          {flow && booking && (
            <button type="button" className="adm-btn-primary fm-book-btn fm-flow-next"
              disabled={busyBooking || !booking.name.trim() || nothing || !!merging || (wholeChosen && !canTakeWholeArea)}
              title={nothing ? t('fm_need_tables') : undefined}
              onClick={() => void saveBooking()}>
              {busyBooking ? t('loading') : nextLabel} ›
            </button>
          )}
        </div>
      </div>

      {/* One tab per area. Each area is its own map; this is how you move between them. */}
      <div className="fm-tabs" role="tablist" aria-label={t('fm_areas')}>
        {areas.map((a) => {
          const n = tables.filter((x) => x.hallId === a.id).length;
          const on = current?.id === a.id;
          return (
            <button key={a.id} type="button" role="tab" aria-selected={on}
              className={`fm-tab${on ? ' is-on' : ''}${a.kind === 'OUTDOOR' ? ' is-outdoor' : ''}`}
              onClick={() => switchArea(a.id)}>
              <span className="fm-tab-name">{a.name}</span>
              <span className="fm-tab-meta">{kindLabel(a.kind)} · {n}</span>
            </button>
          );
        })}
        {/* Creating a venue is a map-level act, so it belongs to "Edit map"
            rather than to the table layout. */}
        {editingZones && (
          <button type="button" className="fm-tab fm-tab-add" onClick={() => setAreaForm({ name: '', kind: 'OUTDOOR', capacity: '' })}>
            + {t('fm_add_area')}
          </button>
        )}
      </div>

      {/* The day the map is a picture OF. Which tables are taken depends
          entirely on it, so it sits with the tabs rather than in a panel. */}
      {/* In the wizard the DAY was chosen on the details stage, and the way to
          change it is "Change details" — two date fields for one booking
          would be two answers to one question. Only the legend stays. */}
      {!editing && flow && (
        <div className="fm-daybar" role="status">
          <span className="fm-caption">{t('fm_day')}: <strong>{day}</strong></span>
          {/* What the callout says on the plain map, said here in one line:
              the stage's tip already explains what to press, so a second
              box saying it again only pushes the plan down the screen. */}
          {current && dayLayouts.includes(current.id) && (
            <span className="fm-day-own">{t('fm_layout_day_note')}</span>
          )}
          <span className="fm-flow-picked">
            {pickedList.length === 0
              ? (wholeChosen
                ? (canTakeWholeArea ? t('fm_whole_area') : t('fm_whole_area_unavailable'))
                : t('fm_pick_or_whole'))
              : t('fm_picked_tables', {
                count: pickedList.length,
                labels: pickedList
                  .map((s) => areaTables.find((x) => x.id === s.floorTableId)?.label)
                  .filter(Boolean).join(', '),
              })}
          </span>
          <span className="fm-legend">
            <span><i className="fm-swatch" style={{ background: 'var(--fm-free)' }} />{t('fm_free')}</span>
            <span><i className="fm-swatch" style={{ background: 'var(--fm-partly)' }} />{t('fm_partly')}</span>
            <span><i className="fm-swatch" style={{ background: 'var(--fm-taken)' }} />{t('fm_taken')}</span>
            <span>{t('fm_occupancy_summary', { taken: takenHere, total: areaTables.length })}</span>
          </span>
        </div>
      )}
      {!editing && !flow && (
        <div className="fm-daybar">
          <label className="fm-caption" htmlFor="fm-day">{t('fm_day')}</label>
          <input id="fm-day" type="date" className="adm-input" value={day}
            onChange={(e) => {
              // The map is a picture of one day, so everything being done to
              // one day's bookings ends with it.
              setDay(e.target.value || dayKey(new Date()));
              setOpenBooking(null);
              setOpenTableId(null);
              setAssigning(null);
              setPicked({});
            }} />
          <button type="button" className="adm-btn-ghost" onClick={() => setDay(dayKey(new Date()))}>
            {t('fm_today')}
          </button>
          {/* Said, because the plan for this day is not the one the editors
              show: its tables were rearranged for a booking on it. */}
          {current && dayLayouts.includes(current.id) && (
            <span className="fm-day-own">{t('fm_layout_day_note')}</span>
          )}
          <button type="button" className="adm-btn-ghost" aria-pressed={scheduleOpen}
            onClick={() => { setScheduleOpen((v) => !v); setScheduleShown(true); }}>
            {t('fm_schedule')}
          </button>
          <button type="button" className="adm-btn-ghost" disabled={!current || busy}
            onClick={() => current && void printArea(current)}>
            {t('fm_print_map')}
          </button>
          <span className="fm-legend">
            <span><i className="fm-swatch" style={{ background: 'var(--fm-free)' }} />{t('fm_free')}</span>
            <span><i className="fm-swatch" style={{ background: 'var(--fm-partly)' }} />{t('fm_partly')}</span>
            <span><i className="fm-swatch" style={{ background: 'var(--fm-taken)' }} />{t('fm_taken')}</span>
            <span>{t('fm_occupancy_summary', { taken: takenHere, total: areaTables.length })}</span>
            {/* Only when there are any: a standing "0 part-filled" is noise. */}
            {partlyHere > 0 && <span>{t('fm_partly_summary', { count: partlyHere })}</span>}
          </span>
        </div>
      )}

      {/* Bookings in this room that hold no table yet — the ones the Events
          page makes, which the map used to leave out entirely. Drawn as a
          notice rather than on the plan: they take no table, and picking one
          for them would invent an arrangement nobody made. */}
      {!editing && !flow && pendingHere.length > 0 && (
        <section className="fm-pending">
          <p className="fm-pending-head">{t('fm_pending_head', { count: pendingHere.length })}</p>
          <p className="fm-caption" style={{ margin: 0 }}>{t('fm_pending_hint')}</p>
          <div className="fm-pending-list">
            {pendingHere.map((b) => (
              <button key={b.id} type="button" className="fm-sched-row"
                onClick={() => { setAssigning(null); setPicked({}); setOpenBooking(b); }}>
                <span className="fm-sched-when">{clockOf(b.eventDate)}</span>
                <span className="fm-sched-who">#{b.eventNumber} {b.customerName}</span>
                <span className="fm-sched-what">{t('guest_count')}: {b.guestCount}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* While a booking is being drafted the instruction is a CALLOUT, not a
          line of grey caption: the next thing that has to happen is a press on
          the plan, and nothing else on the screen asks for it. It also carries
          the count, so "I have picked three" is answerable without counting
          the steppers in the panel. */}
      {flow ? null : booking ? (
        <div className="fm-callout" role="status">
          <strong>{t('fm_new_booking_hint')}</strong>
          <span>
            {pickedList.length === 0
              ? (canTakeWholeArea ? t('fm_whole_area') : t('fm_whole_area_unavailable'))
              : t('fm_picked_tables', {
                count: pickedList.length,
                labels: pickedList
                  .map((s) => areaTables.find((x) => x.id === s.floorTableId)?.label)
                  .filter(Boolean).join(', '),
              })}
          </span>
        </div>
      ) : (
        <p className="fm-caption" style={{ margin: '12px 0' }}>
          {merging ? t('fm_merge_hint')
            : editingTables ? t('fm_hint_edit')
            : editingZones ? t('fm_hint_zones')
            : assigning ? t('fm_assign_hint')
            : t('fm_hint_view')}
        </p>
      )}
      {/* In the wizard the flash is said in the booking's panel instead: every
          line above the plan is a line taken off the plan's height. */}
      {flash && !flow && <p className="fm-flash" role="status" style={{ margin: '0 0 10px' }}>{flash}</p>}
      {notice && <p className="fm-notice" role="alert">{notice}</p>}

      {areaForm && (
        <form className="adm-card fm-area-form" onSubmit={(e) => { e.preventDefault(); void createArea(); }}>
          <label>
            <span>{t('name')}</span>
            <input className="adm-input" value={areaForm.name} maxLength={100} autoFocus
              onChange={(e) => setAreaForm({ ...areaForm, name: e.target.value })} />
          </label>
          <label>
            <span>{t('fm_kind')}</span>
            <select className="adm-input" value={areaForm.kind}
              onChange={(e) => setAreaForm({ ...areaForm, kind: e.target.value as AreaKind })}>
              <option value="HALL">{t('fm_kind_hall')}</option>
              <option value="OUTDOOR">{t('fm_kind_outdoor')}</option>
            </select>
          </label>
          <label>
            <span>{t('capacity')}</span>
            <input className="adm-input" inputMode="numeric" value={areaForm.capacity}
              onChange={(e) => setAreaForm({ ...areaForm, capacity: e.target.value.replace(/[^\d\s]/g, '') })} />
          </label>
          <div className="fm-area-form-actions">
            <button type="button" className="adm-btn-ghost" onClick={() => setAreaForm(null)}>{t('cancel')}</button>
            <button type="submit" className="adm-btn-primary"
              disabled={!areaForm.name.trim() || !(Number(areaForm.capacity.replace(/\s/g, '')) > 0)}>
              {t('fm_create')}
            </button>
          </div>
        </form>
      )}

      {scheduleOpen && (
        <section className="adm-card fm-sched-card">
          <p className="adm-heading" style={{ marginTop: 0 }}>{t('fm_schedule')}</p>
          <p className="fm-caption" style={{ margin: '0 0 10px' }}>{schedFrom} — {schedTo}</p>
          <div className="fm-sched">
            {(schedule?.bookings ?? []).length === 0 && (
              <p className="fm-caption" style={{ margin: 0 }}>{t('fm_schedule_empty')}</p>
            )}
            {(schedule?.bookings ?? []).map((b) => {
              const when = new Date(b.eventDate);
              const bookingDay = dayKey(when);
              const area = areas.find((a) => a.id === b.hallId);
              return (
                <button key={b.id} type="button"
                  className={`fm-sched-row${bookingDay < dayKey(new Date()) ? ' is-past' : ''}`}
                  onClick={() => {
                    // Jumping to a booking moves the map to its day and its
                    // area, which is what "show me this one" means.
                    setDay(bookingDay);
                    if (b.hallId) switchArea(b.hallId);
                    setOpenBooking(b);
                    setScheduleOpen(false);
                  }}>
                  <span className="fm-sched-when">{bookingDay} · {clockOf(when)}</span>
                  <span className="fm-sched-who">#{b.eventNumber} {b.customerName}</span>
                  <span className="fm-sched-what">
                    {area?.name ?? '—'} · {b.wholeHall ? t('fm_whole_area_taken')
                      : b.floorTables.map((x) => tables.find((y) => y.id === x.floorTableId)?.label).filter(Boolean).join(', ')}
                    {' · '}{b.guestCount}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="fm-layout">
        <section className="adm-card fm-canvas-card">
          <div className="fm-zoom">
            <button type="button" className="adm-btn-ghost" aria-label={t('fm_zoom_out')} title={t('fm_zoom_out')}
              disabled={zoom <= ZOOM_STEPS[0]}
              onClick={() => setZoom(ZOOM_STEPS[Math.max(0, ZOOM_STEPS.indexOf(zoom) - 1)])}>−</button>
            <button type="button" className="adm-btn-ghost" onClick={() => setZoom(1)}>{t('fm_zoom_fit')}</button>
            <button type="button" className="adm-btn-ghost" aria-label={t('fm_zoom_in')} title={t('fm_zoom_in')}
              disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
              onClick={() => setZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, ZOOM_STEPS.indexOf(zoom) + 1)])}>+</button>
          </div>

          {isLoading ? null : !current ? (
            <p className="adm-empty" style={{ margin: 0 }}>{t('fm_empty')}</p>
          ) : (
            <div className="fm-scroll" ref={scrollRef} style={flow && fitHeight ? { height: fitHeight } : undefined}>
              <svg
                ref={svgRef}
                key={current.id}
                className={`fm-svg${editing ? ' is-editing' : ''}${editingZones ? ' is-drawing' : ''}${current.kind === 'OUTDOOR' ? ' is-outdoor' : ''}${booking || assigning ? ' is-booking' : ''}`}
                viewBox={`0 0 ${size.width} ${size.height}`}
                style={flow && fitHeight && zoom === 1 ? { width: '100%', height: '100%' } : { width: `${zoom * 100}%` }}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                role="application"
                aria-label={current.name}
              >
                <defs>
                  <pattern id="fm-grid" width="40" height="40" patternUnits="userSpaceOnUse">
                    <circle cx="1" cy="1" r="1.4" className="fm-grid-dot" />
                  </pattern>
                  <clipPath id="fm-clip"><rect width={size.width} height={size.height} /></clipPath>
                </defs>
                {/* Bare floor. A press on a painted shape never reaches this —
                    the shape is above it and is not its child — so this is
                    "nothing was pressed" and clears both selections. */}
                <rect className="fm-ground" width={size.width} height={size.height}
                  onPointerDown={() => { setSelectedId(null); setSelectedFeature(null); }} />
                <rect width={size.width} height={size.height} fill="url(#fm-grid)" pointerEvents="none" />
                {/* The drawing takes a press ONLY while it is being edited.
                    Anywhere else a press on a zone is a press on the floor —
                    leaving it clickable would have a zone swallow the press
                    meant for the table standing on it. */}
                <g
                  clipPath="url(#fm-clip)"
                  className={`fm-features${editingZones ? ' is-editing' : ''}`}
                  pointerEvents={editingZones ? 'auto' : 'none'}
                  onPointerDown={editingZones ? onFeatureLayerPointerDown : undefined}
                >
                  {features.map(renderFeature)}
                </g>
                {areaTables.map(renderTable)}
                {/* Reserved as a whole: said over the plan, because no single
                    table carries that fact. */}
                {!editing && wholeAreaBooking && (
                  <g pointerEvents="none">
                    <rect width={size.width} height={size.height} fill="rgba(var(--lx-m, 148,163,184), 0.18)" />
                    <text x={size.width / 2} y={size.height / 2} textAnchor="middle" dominantBaseline="middle"
                      style={{ fontSize: 42 * unit, fontWeight: 800, fill: 'var(--adm-text)', opacity: 0.6 }}>
                      {t('fm_whole_area_taken')} · #{wholeAreaBooking.eventNumber}
                    </text>
                  </g>
                )}
                {editing && (
                  <rect
                    className="fm-resize"
                    x={size.width - 30 * unit} y={size.height - 30 * unit} width={24 * unit} height={24 * unit} rx={4 * unit}
                    onPointerDown={onAreaHandlePointerDown}
                  />
                )}
              </svg>
            </div>
          )}
        </section>

        <aside className="adm-card fm-panel">
          <h3 className="adm-heading" style={{ marginTop: 0 }}>
            {merging ? t('fm_merge')
              : (booking || assigning) && selectedTable ? t('fm_table', { label: selectedTable.label })
              : booking ? t('fm_new_booking')
              : assigning ? t('fm_assign_tables')
              : openBooking ? t('fm_booking')
              : selectedShape ? (selectedShape.label || t(`fm_kind_${selectedShape.kind}` as Parameters<typeof translate>[0]))
              : selectedTable ? t('fm_table', { label: selectedTable.label })
              : current?.name ?? t('floor_map')}
          </h3>
          {/* The drawing's palette and layer list, up for as long as the
              drawing is being edited. */}
          {editingZones && drawingPalette()}
          {/* The wizard's flash lives here, above whatever the panel shows —
              after a merge that is the merged table, not the booking form. */}
          {flow && current && <AreaPhotos key={current.id} area={current} label={t('fm_area_photos')} />}
          {flow && flash && <p className="fm-flash" role="status" style={{ margin: '0 0 12px' }}>{flash}</p>}
          {/* What the panel is about, in order of what the admin just did:
              a booking being drafted, one being given its tables, a booking
              they clicked, then the map. */}
          {/* A merge being picked out comes first: every press on the plan is
              an answer to it, so nothing else may hold the panel. */}
          {merging ? mergeForm()
            // While a booking is being drafted, a SELECTED table takes the
            // panel: that is where Reserve lives, and where the table's own
            // layout controls are. With nothing selected the panel is the
            // booking's own fields.
            : (booking || assigning) && selectedTable ? bookingTablePanel(selectedTable)
            : booking ? bookingForm()
            : assigning ? assignForm(assigning)
            : openBooking ? bookingCard(openBooking, areaTables.find((x) => x.id === openTableId) ?? null)
            // The shape comes before the table: while the drawing is being
            // edited a table is not what any press is about.
            : selectedShape && selectedFeature !== null ? featurePanel(selectedShape, selectedFeature)
            : selectedTable ? tablePanel(selectedTable)
            : current ? areaPanel(current)
            : <p className="fm-caption" style={{ margin: 0 }}>{t('fm_nothing_selected')}</p>}
          {editingZones && drawingList()}
        </aside>
      </div>

      <style>{`
        /* Stage 3 of the booking wizard: the plan takes the whole screen. The
           wizard puts this page in a full-screen layer of its own; here it
           drops the reading width and gives the plan the height. */
        .fm-page.is-flow {
          max-width: none; min-height: 100vh; padding: 14px 20px 20px;
          display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 16px; align-content: start;
        }
        /* Everything spans the page except the area tabs and the toolbar,
           which share one row — on the plain map they are two. */
        .fm-page.is-flow > * { grid-column: 1 / -1; min-width: 0; }
        .fm-page.is-flow > .fm-tabs { grid-column: 1; grid-row: 2; margin-top: 10px; }
        .fm-page.is-flow > .fm-head { grid-column: 2; grid-row: 2; align-self: end; margin-top: 10px; }
        .fm-page.is-flow .fm-daybar { margin: 10px 0; }
        .fm-page.is-flow > .fm-flash, .fm-page.is-flow > .fm-notice { margin: 0 0 10px; }
        .fm-flow-picked { font-size: 13px; font-weight: 600; color: var(--adm-accent); }
        /* The whole area is a deliberate choice, so it is a button nobody can
           miss: an accent outline while it is on offer, filled once chosen. */
        .fm-whole-btn { font-weight: 700; border: 2px solid var(--adm-accent) !important; }
        .fm-whole-btn.is-on { box-shadow: 0 0 0 3px rgba(var(--adm-accent-rgb), 0.3); }
        .fm-whole-btn:disabled { border-style: dashed !important; opacity: 0.55; }
        .fm-flow-next { margin-left: auto; min-width: 170px; font-weight: 800; }
        .fm-photos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 0 0 12px; }
        .fm-photo {
          position: relative; display: block; padding: 0; border: 1px solid var(--adm-line); border-radius: 4px;
          overflow: hidden; aspect-ratio: 3 / 2; cursor: zoom-in; background: rgba(var(--adm-accent-rgb), 0.08);
        }
        .fm-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .fm-photo:focus-visible { outline: 2px solid var(--adm-accent); outline-offset: 1px; }
        .fm-photo-more {
          position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
          font-weight: 800; font-size: 15px; color: #ffffff; background: rgba(4, 47, 36, 0.62);
        }
        .fm-need-tables { color: var(--lx-fcd34d, #fcd34d); font-weight: 600; }
        .fm-day-own {
          font-size: 12.5px; font-weight: 700; padding: 3px 9px; border-radius: 999px;
          color: var(--lx-fde68a, #fde68a); background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.4);
        }
        /* The stage strip, a size down above the plan — on a desktop only;
           a phone has its own one-row strip (BookingWizardPage). */
        @media (min-width: 761px) {
          .fm-page.is-flow .bw-title { font-size: 20px; }
          .fm-page.is-flow .bw-stage { padding: 6px 10px; }
          .fm-page.is-flow .bw-stage-num { flex-basis: 24px; height: 24px; font-size: 12px; }
          .fm-page.is-flow .bw-tip { padding: 10px 16px; font-size: 15px; }
        }
        .fm-page.is-flow .bw-stages-wrap { gap: 8px; }
        .fm-page.is-flow .fm-scroll { max-height: none; }
        /* The zoom buttons float over the plan's corner rather than taking a
           row of the height the plan is fitted into. */
        .fm-page.is-flow .fm-canvas-card { position: relative; }
        .fm-page.is-flow .fm-zoom { position: absolute; top: 20px; right: 20px; z-index: 2; margin: 0; }
        .fm-page.is-flow .fm-layout { grid-template-columns: minmax(0, 1fr) 340px; }
        .fm-page.is-flow .fm-panel { top: 14px; max-height: calc(100vh - 28px); overflow-y: auto; }
        .fm-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
        .fm-toolbar { display: flex; gap: 8px; flex-wrap: wrap; align-items: stretch; }
        .fm-caption { font-size: 13px; color: rgba(var(--adm-text-rgb), calc(0.6 + var(--lx-boost, 0))); }
        .fm-notice {
          margin: 0 0 14px; padding: 10px 14px; border-radius: 4px; font-size: 13px;
          color: var(--lx-fecaca, #fecaca); background: rgba(220, 38, 38, 0.12); border: 1px solid rgba(220, 38, 38, 0.35);
        }

        .fm-tabs {
          display: flex; gap: 6px; margin-top: 18px; overflow-x: auto; padding-bottom: 2px;
          border-bottom: 1px solid var(--adm-line); scrollbar-width: thin;
        }
        .fm-tab {
          flex: 0 0 auto; display: grid; gap: 2px; text-align: left; cursor: pointer;
          padding: 9px 16px 10px; border: 1px solid transparent; border-bottom: 0; border-radius: 4px 4px 0 0;
          background: transparent; color: rgba(var(--adm-text-rgb), calc(0.7 + var(--lx-boost, 0)));
          margin-bottom: -1px;
        }
        .fm-tab:hover { color: var(--adm-text); background: rgba(var(--adm-text-rgb), 0.04); }
        .fm-tab.is-on {
          color: var(--adm-accent); background: rgba(var(--adm-surface-rgb), 0.9);
          border-color: var(--adm-line); box-shadow: inset 0 2px 0 var(--adm-accent);
        }
        .fm-tab-name { font-size: 14px; font-weight: 700; }
        .fm-tab-meta { font-size: 11px; color: rgba(var(--adm-text-rgb), calc(0.5 + var(--lx-boost, 0))); }
        .fm-tab-add { color: var(--adm-accent); font-size: 13px; font-weight: 700; align-self: center; }

        .fm-layout { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
        .fm-canvas-card { padding: 12px !important; min-width: 0; }
        .fm-zoom { display: flex; gap: 6px; justify-content: flex-end; margin-bottom: 10px; }
        .fm-zoom button { min-width: 36px; }
        .fm-scroll { overflow: auto; max-height: 76vh; border-radius: 4px; background: rgba(var(--adm-bg-rgb), 0.55); }
        .fm-svg { display: block; min-width: 100%; height: auto; user-select: none; -webkit-user-select: none; }
        .fm-ground { fill: rgba(var(--adm-surface-rgb), 0.6); }
        .fm-svg.is-outdoor .fm-ground { fill: rgba(var(--adm-accent-rgb), 0.05); }
        .fm-grid-dot { fill: rgba(var(--adm-text-rgb), 0.1); }
        .fm-feature-label {
          font-weight: 800; letter-spacing: 0.02em; fill: var(--adm-text);
          paint-order: stroke; stroke: rgba(var(--adm-bg-rgb), 0.7); stroke-width: 5px;
        }
        .fm-feature.is-label .fm-feature-label { fill: rgba(var(--adm-text-rgb), 0.75); font-weight: 700; }
        .fm-resize { fill: var(--adm-accent); opacity: 0.85; cursor: nwse-resize; touch-action: none; }

        /* ── The drawing editor ──────────────────────────────────────────────
           Every one of these rules is scoped to .is-editing on the feature
           layer, so nothing about the drawing changes on the day view or on
           the printed sheet: outside the editor a zone is paint, with no
           cursor, no frame and no handles. */
        .fm-features.is-editing { cursor: pointer; touch-action: none; }
        .fm-features.is-editing .fm-feature:hover > rect,
        .fm-features.is-editing .fm-feature:hover > ellipse,
        .fm-features.is-editing .fm-feature:hover > polygon { fill-opacity: 0.5; }
        .fm-feature-frame {
          fill: none; stroke: var(--adm-accent); stroke-dasharray: 10 7;
          pointer-events: none;
        }
        .fm-feature-handle { cursor: nwse-resize; touch-action: none; }
        .fm-feature-handle rect { fill: var(--adm-accent); stroke: rgb(var(--adm-bg-rgb)); stroke-width: 2; }
        .fm-feature-vertex { cursor: move; touch-action: none; }
        .fm-feature-vertex circle:last-of-type {
          fill: rgb(var(--adm-bg-rgb)); stroke: var(--adm-accent); stroke-width: 3;
        }
        /* The anchor of a standing label, which otherwise has no shape at all
           — an unnamed one would be invisible and impossible to select. */
        .fm-feature-anchor {
          fill: rgba(var(--adm-accent-rgb), 0.35); stroke: var(--adm-accent); stroke-width: 2;
        }
        .fm-feature-label.is-draggable { cursor: move; touch-action: none; }
        /* Tables are paint only while the drawing is edited, so a press goes
           to the shape beneath them. They stay VISIBLE — the whole point of a
           zone is what stands on it. */
        .fm-table-group.is-inert { pointer-events: none; cursor: default; }

        .fm-draw {
          display: grid; gap: 6px; padding: 12px; border-radius: 4px;
          border: 1px solid var(--adm-line); background: rgba(var(--adm-text-rgb), 0.03);
        }
        .fm-draw-kinds { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
        .fm-draw-kinds button { flex: 1 1 auto; padding: 8px 10px; }
        .fm-feature-list { display: grid; gap: 4px; margin-top: 6px; max-height: 220px; overflow: auto; padding-right: 4px; }
        .fm-feature-row {
          display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; align-items: center;
          padding: 7px 9px; border-radius: 4px; cursor: pointer; text-align: left;
          border: 1px solid var(--adm-line); background: rgba(var(--adm-text-rgb), 0.03);
          color: inherit;
        }
        .fm-feature-row.is-on { border-color: var(--adm-accent); background: rgba(var(--adm-accent-rgb), 0.12); }
        /* min-width: 0 on the name, or a long zone name makes the row wider
           than the panel and the overflow is CLIPPED by .adm-bg with no
           scrollbar to say so. */
        .fm-feature-row-name { font-size: 14px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .fm-feature-row-kind { font-size: 12.5px; color: rgba(var(--adm-text-rgb), calc(0.5 + var(--lx-boost, 0))); }
        .fm-colors { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; }
        .fm-color-input {
          width: 44px; height: 30px; padding: 0; border: 1px solid var(--adm-line);
          border-radius: 4px; background: transparent; cursor: pointer;
        }
        .fm-color {
          width: 30px; height: 30px; border-radius: 4px; cursor: pointer;
          border: 1px solid var(--adm-line);
        }
        .fm-color.is-on { box-shadow: 0 0 0 2px var(--adm-accent); }
        .fm-segmented.is-wrap { flex-wrap: wrap; }
        .fm-segmented.is-wrap button { flex: 1 0 33%; }

        /* The three states, declared ONCE. The legend swatches used to repeat
           these as literals beside the rules, so changing a fill changed the
           plan and left the legend describing the old one. */
        .fm-page {
          max-width: 1600px; margin: 0 auto; padding: 28px 20px; position: relative; z-index: 1;
          --fm-free: rgb(var(--adm-surface-rgb));
          --fm-taken: rgba(239, 68, 68, 0.92);
          --fm-taken-line: #ef4444;
          --fm-taken-ink: #fff5f5;
          --fm-partly: #fde047;
          --fm-partly-line: #fde047;
          --fm-partly-ink: #3a2c05;
        }

        .fm-table-group { cursor: pointer; outline: none; }
        .fm-table-group.is-editable { cursor: grab; touch-action: none; }
        .fm-table-group.is-dragging { cursor: grabbing; opacity: 0.85; }
        .fm-top { fill: rgb(var(--adm-surface-rgb)); stroke: rgba(var(--adm-accent-rgb), 0.8); stroke-width: 2; }
        .fm-chair { fill: rgba(var(--adm-text-rgb), 0.28); stroke: rgba(var(--adm-text-rgb), 0.6); stroke-width: 1.5; }
        .fm-table-group.is-selected .fm-top, .fm-table-group:focus-visible .fm-top { stroke: var(--adm-accent); stroke-width: 4; }
        .fm-table-group.is-selected .fm-chair { stroke: var(--adm-accent); }
        .fm-table-group.is-overlapping .fm-top, .fm-table-group.is-overlapping .fm-chair { stroke: var(--lx-f87171, #f87171); }
        /* Taken on the chosen day: RED, and still filled, so a photograph of
           the screen or a colour-blind reader has the fill to go on as well.
           The red stops short of the brightest available because the table
           NUMBER is printed on it in light ink: at rgba(239,68,68,0.92) the
           number holds 3.6:1 and the table holds 3.9:1 against the ground,
           and a brighter red buys visibility by taking it off the number. */
        .fm-table-group.is-taken .fm-top { fill: var(--fm-taken); stroke: var(--fm-taken-line); }
        .fm-table-group.is-taken .fm-chair { opacity: 0.4; }
        .fm-table-group.is-taken .fm-table-label,
        .fm-table-group.is-taken .fm-table-seats { fill: var(--fm-taken-ink); font-weight: 700; }
        /* Reserved, with seats still to sell: YELLOW, the same answer the
           printed sheet gives, so the two documents agree about the same room.
           Outlined like taken, because it IS taken — what differs is how much.

           The yellow is fully opaque and deliberately far more saturated than
           the gold accent: is-picked paints a drafting booking in that gold,
           and at the first yellow tried the two sat 4.5 apart in OKLab, so a
           part-filled table and one you had just picked looked identical. At
           this yellow they are 21 apart, and 20 under both common kinds of
           colour blindness. */
        .fm-table-group.is-partly .fm-top { fill: var(--fm-partly); stroke: var(--fm-partly-line); }
        .fm-table-group.is-partly .fm-chair { opacity: 0.7; }
        /* Dark ink, not the accent: gold on yellow cannot be read, and the
           number is the thing this table is being drawn for. */
        .fm-table-group.is-partly .fm-table-label,
        .fm-table-group.is-partly .fm-table-seats { fill: var(--fm-partly-ink); font-weight: 800; }
        /* Picked for the booking being drafted. */
        .fm-table-group.is-picked .fm-top { fill: rgba(var(--adm-accent-rgb), 0.85); stroke: var(--adm-accent); }
        .fm-table-group.is-picked .fm-table-label,
        .fm-table-group.is-picked .fm-table-seats { fill: var(--adm-accent-ink, #04120d); }
        /* Ticked to be merged. Filled in the accent like a picked table — the
           two never appear together (one is the day view, the other the
           layout editor) — and dashed as well, because this is a table about
           to stop existing rather than one being used. */
        .fm-table-group.is-merging .fm-top {
          fill: rgba(var(--adm-accent-rgb), 0.85); stroke: var(--adm-accent);
          stroke-width: 4; stroke-dasharray: 12 7;
        }
        /* Taking a booking: the one highlighted control in the toolbar, and
           it keeps a hairline ring so it reads as the primary act even beside
           two other primary-looking buttons. */
        .fm-book-btn { box-shadow: 0 0 0 1px rgba(var(--adm-accent-rgb), 0.55), 0 6px 18px rgba(var(--adm-accent-rgb), 0.18); }

        /* The instruction, while a booking is being drafted. */
        .fm-callout {
          display: grid; gap: 4px; margin: 12px 0; padding: 11px 14px; border-radius: 6px;
          border: 1px solid rgba(var(--adm-accent-rgb), 0.45);
          background: rgba(var(--adm-accent-rgb), 0.1);
          font-size: 13px;
        }
        .fm-callout strong { font-size: 13.5px; color: var(--adm-accent); }
        .fm-callout span { color: rgba(var(--adm-text-rgb), calc(0.75 + var(--lx-boost, 0))); }

        /* THE PLAN BECKONS. A free table is what the admin is being asked to
           press, so while a booking is being drafted every bookable table
           carries a dashed accent ring that breathes. Only the free ones: a
           taken table cannot be picked, and inviting a press on one would be
           an invitation to a 409.

           Scoped to .is-booking so nothing about the plan changes at any other
           time, and switched off under reduced motion like every other
           animation here — the ring itself stays, which is the part that
           carries the meaning. */
        .fm-svg.is-booking .fm-table-group:not(.is-taken):not(.is-partly):not(.is-picked) .fm-top {
          stroke: var(--adm-accent); stroke-dasharray: 9 6;
          animation: fm-beckon 2.2s ease-in-out infinite;
        }
        @keyframes fm-beckon {
          0%, 100% { stroke-opacity: 0.45; }
          50% { stroke-opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .fm-svg.is-booking .fm-table-group .fm-top { animation: none; stroke-opacity: 0.9; }
        }

        .fm-table-group.is-merging .fm-table-label,
        .fm-table-group.is-merging .fm-table-seats { fill: var(--adm-accent-ink, #04120d); }
        /* What the merged table will be, while they are still being picked. */
        .fm-merge-sum {
          display: grid; gap: 4px; padding: 12px; border-radius: 4px;
          border: 1px solid rgba(var(--adm-accent-rgb), 0.35);
          background: rgba(var(--adm-accent-rgb), 0.08);
        }
        .fm-merge-sum strong { font-size: 18px; font-weight: 800; color: var(--adm-accent); }

        /* The day bar carries a date, four controls and a legend. Given one
           flat row they run together and the legend crowds the buttons, so it
           is a bordered strip with its own rhythm: the controls on one line,
           the legend pushed to the end and onto its own line once there is no
           room for both. */
        .fm-daybar {
          display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
          margin: 18px 0 0; padding: 12px 14px;
          border: 1px solid var(--adm-line); border-radius: 6px;
          background: rgba(var(--adm-text-rgb), 0.03);
        }
        .fm-daybar > label { margin-right: -4px; }
        .fm-daybar input[type="date"] { max-width: 190px; }
        .fm-legend {
          display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
          margin-left: auto; padding-left: 14px;
          border-left: 1px solid var(--adm-line);
          font-size: 12px; color: rgba(var(--adm-text-rgb), calc(0.6 + var(--lx-boost, 0)));
        }
        @media (max-width: 900px) {
          /* No room for both: the legend takes the next line, and the rule
             that separated them would then be a stray vertical tick. */
          .fm-legend { margin-left: 0; padding-left: 0; border-left: 0; width: 100%; }
        }
        .fm-legend span { display: inline-flex; align-items: center; gap: 6px; }
        .fm-swatch { width: 14px; height: 10px; border-radius: 2px; border: 1px solid var(--adm-line); display: inline-block; }
        /* .adm-card sets no padding of its own, and an inline !important is
           silently DROPPED by React — which is how this card came to have none
           at all and its text sat against the edge. It belongs here. (No
           backticks in this block: it lives inside a template literal.) */
        .fm-sched-card { padding: 18px !important; margin-top: 18px; }
        .fm-booking-card { display: grid; gap: 10px; }
        /* The clicked table's own count, above the booking it belongs to. */
        .fm-seatcount {
          display: grid; gap: 2px; padding: 10px 12px; border-radius: 4px;
          border: 1px solid rgba(var(--adm-accent-rgb), 0.35);
          background: rgba(var(--adm-accent-rgb), 0.08);
        }
        .fm-seatcount strong { font-size: 18px; font-weight: 800; color: var(--adm-accent); font-variant-numeric: tabular-nums; }
        /* Bookings in this room with no tables yet. An amber notice, not the
           red one: nothing has gone wrong, there is something to finish. */
        .fm-pending {
          display: grid; gap: 8px; margin: 14px 0 0; padding: 12px 14px; border-radius: 6px;
          border: 1px solid rgba(217, 119, 6, 0.45); background: rgba(217, 119, 6, 0.1);
        }
        .fm-pending-head { margin: 0; font-size: 13px; font-weight: 700; color: var(--lx-fcd34d, #fcd34d); }
        .fm-pending-list { display: grid; gap: 8px; max-height: 200px; overflow: auto; padding-right: 4px; }
        .fm-booking-card .fm-facts { margin-bottom: 4px; }
        /* Room for the scrollbar, so the last row is not sliced by it. */
        .fm-sched { display: grid; gap: 10px; max-height: 340px; overflow: auto; padding-right: 4px; }
        .fm-sched-row {
          display: grid; gap: 3px; padding: 10px 12px; border-radius: 4px;
          border: 1px solid var(--adm-line); border-left: 2px solid rgba(var(--adm-accent-rgb), 0.5);
          background: rgba(var(--adm-text-rgb), 0.03); cursor: pointer; text-align: left;
        }
        .fm-sched-row.is-past { opacity: 0.6; }
        .fm-sched-when { font-size: 12px; color: var(--adm-accent); font-weight: 700; }
        .fm-sched-who { font-size: 13px; font-weight: 600; }
        .fm-sched-what { font-size: 11px; color: rgba(var(--adm-text-rgb), calc(0.55 + var(--lx-boost, 0))); }
        .fm-table-label { font-weight: 800; fill: var(--adm-text); pointer-events: none; }
        .fm-table-seats { font-weight: 600; fill: rgba(var(--adm-text-rgb), 0.55); pointer-events: none; }
        .fm-table-handle { cursor: nwse-resize; touch-action: none; }
        .fm-table-handle rect { fill: var(--adm-accent); stroke: rgb(var(--adm-bg-rgb)); stroke-width: 2; }
        .fm-table-handle .fm-hit { fill: transparent; }

        .fm-panel { position: sticky; top: 84px; padding: 18px !important; }
        .fm-form { display: grid; gap: 14px; }
        .fm-form label, .fm-area-form label { display: grid; gap: 6px; font-size: 13px; }
        .fm-stepper { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
        .fm-stepper output { min-width: 32px; text-align: center; font-size: 20px; font-weight: 800; }
        .fm-stepper button { min-width: 40px; }
        .fm-size-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 6px; }
        .fm-size-row output { font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
        .fm-segmented { display: flex; margin-top: 6px; border: 1.5px solid rgba(var(--adm-accent-rgb), 0.55); border-radius: 4px; overflow: hidden; }
        .fm-segmented button {
          flex: 1; min-height: 40px; padding: 8px 6px; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer;
          background: transparent; border: 0; color: var(--adm-title);
        }
        .fm-segmented button.is-on { background: var(--adm-accent); color: var(--adm-accent-ink); }
        .fm-segmented button:not(.is-on):hover { background: rgba(var(--adm-accent-rgb), 0.1); }
        /* Every button beside the plan and over it: grey text on a grey ground
           could not be read from a step back. A clear outline, the title ink
           and one size of type; the filled buttons are untouched. */
        .fm-page .adm-btn-ghost {
          font-size: 14px; font-weight: 700; color: var(--adm-title);
          background: rgb(var(--adm-surface-rgb)); border: 1.5px solid rgba(var(--adm-accent-rgb), 0.55);
        }
        .fm-page .adm-btn-ghost:hover:not(:disabled) { background: rgba(var(--adm-accent-rgb), 0.12); border-color: var(--adm-accent); }
        .fm-page .adm-btn-ghost:disabled {
          color: rgba(var(--adm-text-rgb), 0.72); border-color: rgba(var(--adm-text-rgb), 0.28); border-style: dashed; cursor: not-allowed;
        }
        /* The wizard's toolbar shares its row with the area tabs. */
        .fm-page.is-flow .fm-toolbar button { padding-left: 11px; padding-right: 11px; }
        .fm-panel .adm-btn-primary, .fm-panel .adm-btn-danger { min-height: 44px; font-size: 15px; font-weight: 700; }
        .fm-panel .adm-btn-ghost { min-height: 40px; }
        .fm-panel .fm-stepper .adm-btn-ghost { font-size: 20px; line-height: 1; }
        .fm-panel .fm-caption, .fm-panel label > span { font-size: 14px; }
        .fm-panel .fm-facts { font-size: 15px; }
        .fm-panel .fm-facts dd { font-weight: 700; }
        .fm-default {
          display: grid; gap: 8px; padding: 12px; border-radius: 4px;
          border: 1px solid var(--adm-line); background: rgba(var(--adm-text-rgb), 0.03);
        }
        .fm-flash {
          margin: 2px 0 0; font-size: 12px; font-weight: 600; color: var(--adm-accent);
        }
        .fm-facts { display: grid; grid-template-columns: auto 1fr; gap: 8px 14px; margin: 0; font-size: 14px; }
        .fm-facts dt { color: rgba(var(--adm-text-rgb), calc(0.55 + var(--lx-boost, 0))); }
        .fm-facts dd { margin: 0; font-weight: 600; }
        .fm-area-form { display: grid; grid-template-columns: 2fr 1fr 1fr auto; gap: 12px; align-items: end; margin-bottom: 16px; padding: 16px !important; }
        .fm-area-form-actions { display: flex; gap: 8px; }

        @media (max-width: 1100px) {
          .fm-layout, .fm-page.is-flow .fm-layout { grid-template-columns: minmax(0, 1fr); }
          .fm-panel { position: static; }
          .fm-page.is-flow .fm-panel { max-height: none; overflow: visible; }
        }
        @media (max-width: 640px) {
          .fm-page, .fm-page.is-flow { padding: 16px; }
          /* One column on a phone: the tools go under the tabs again. */
          .fm-page.is-flow { grid-template-columns: minmax(0, 1fr); }
          .fm-page.is-flow > .fm-head { grid-column: 1; grid-row: auto; }
          .fm-page.is-flow > .fm-tabs { grid-row: auto; }
          .fm-area-form { grid-template-columns: 1fr; }
          .fm-toolbar { width: 100%; }
          .fm-toolbar button { flex: 1; }
        }
      `}</style>
    </main>
  );
};

/**
 * The colour picker for a shape.
 *
 * It holds its own draft for one reason that is easy to get wrong: a
 * controlled `value` with no `onChange` makes React render the input
 * **read-only**, so the swatch could be opened, a colour chosen, and nothing
 * whatever would happen. (It did. A browser found it; no test here would
 * have.) So `onChange` keeps the draft, which also gives a live preview in the
 * swatch, and the WRITE waits for the blur — a colour input fires
 * continuously while the picker is dragged, and each of those events would be
 * a request that rewrites the whole drawing.
 */
const ColorField = ({ value, onCommit, label }: { value: string; onCommit: (next: string) => void; label: string }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      type="color"
      className="fm-color-input"
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== value) onCommit(draft); }}
    />
  );
};

/**
 * A text field that commits on blur or Enter, never per keystroke: every commit
 * is a request, and a table number half-typed on the way to "12" would collide
 * with table 1.
 */
const LabelField = ({ value, onCommit, maxLength = 20, allowEmpty = false }: {
  value: string;
  onCommit: (next: string) => void;
  maxLength?: number;
  /**
   * Whether clearing the field means something.
   *
   * A table number cannot be blank — every table has one — so there an empty
   * field is a half-typed edit and is put back. A ZONE's name can be taken
   * away, and refusing to do so would leave a label nobody can remove.
   */
  allowEmpty?: boolean;
}) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commitDraft = () => {
    const next = draft.trim();
    if (!next && !allowEmpty) { setDraft(value); return; }
    if (next !== value) onCommit(next);
  };
  return (
    <input
      className="adm-input"
      value={draft}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitDraft}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitDraft(); } if (e.key === 'Escape') setDraft(value); }}
    />
  );
};
