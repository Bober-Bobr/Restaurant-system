/**
 * Which product a menu read is for. The two sell from one dish table and each
 * switches off the categories it has no use for, so a read of the menu — and a
 * save of the exclusions — has to name one.
 */
export type MenuScope = 'banquet' | 'catering' | 'smallBanquet';

// Both lists, as the settings endpoint returns them.
export type ExcludedCategories = Record<MenuScope, MenuItem['category'][]>;

export type EventMenuSelection = {
  id: string;
  // `nameI18n` is sent by the API's event include and was simply missing here,
  // so a selection could not be named in the reader's language.
  menuItem: Pick<MenuItem, 'id' | 'name' | 'nameI18n' | 'category'>;
  quantity: number;
  unitPriceCents: number;
};

// A partial (installment) payment towards the event invoice, in tiyin.
export type EventPayment = {
  id: string;
  amountCents: number;
  note?: string | null;
  /** Who took it. Null on payments made before names were recorded. */
  createdBy?: string | null;
  createdAt: string;
};

export type EventActivityKind =
  | 'CREATED' | 'UPDATED' | 'RESCHEDULED' | 'PAYMENT' | 'PAYMENT_REMOVED' | 'TOTAL_CHANGED';

/** One act in a booking's history — see the API's event.activity.ts. */
export type EventActivity = {
  id: string;
  kind: EventActivityKind;
  actor: string | null;
  actorRole: string | null;
  amountCents: number | null;
  detail: {
    changes?: { field: string; from?: string | number | null; to?: string | number | null }[];
    comment?: string;
  } | null;
  createdAt: string;
};

/**
 * A change to an invoice's TOTAL (up or down), made on the Invoices page. The
 * two totals are the server's snapshot either side of it; an increase always
 * carries a comment.
 */
export type EventAdjustment = {
  id: string;
  /** Signed: positive raised the total, negative lowered it. */
  amountCents: number;
  previousTotalCents: number;
  newTotalCents: number;
  comment: string;
  createdBy?: string | null;
  createdAt: string;
};

/** The show-and-music tier a service order's summary asks for, per guest. */
export type DiningEntertainment = {
  ratePerPersonCents: number;
  guests: number;
  totalCents: number;
};

// Full tablet menu-selection snapshot persisted on an event so it round-trips
// between the admin Events page and the Tablet page.
export type EventMenuConfig = {
  hotAppetizerIds?: string[];
  firstCourseId?: string;
  secondCourseIds: string[];
  thirdCourseIds: string[];
  replacements: Record<string, string>;
  // Included package items the guest took off the table. Their price comes off
  // the per-person rate — see utils/tablePricing.ts.
  removedPackageItemIds?: string[];
  childHotAppetizerIds?: string[];
  childFirstCourseId?: string;
  childSecondCourseIds: string[];
  childThirdCourseIds: string[];
  childReplacements: Record<string, string>;
  // Selected paid "Extras": menu-item id → quantity (per-guest handled elsewhere).
  extras: Record<string, number>;
  // Additional paid restaurant services chosen on the Summary page.
  extraServiceIds?: string[];
  // Which kind of kiosk session took this booking — 'dining' for a General
  // Dining table, absent for every banquet booking (including all the ones
  // taken before the two were told apart). `menuConfig` is a free-form JSON
  // column, so recording it needed no migration.
  sessionKind?: 'banquet' | 'dining';
  /**
   * The total the kiosk CONFIRMED, in tiyin — package, extras, children's
   * table, services and any discount or manual figure already applied. The
   * Invoices page bills this rather than re-deriving it (utils/invoice.ts).
   */
  invoiceTotalCents?: number;
  /**
   * The food-service order placed for this booking, as a SNAPSHOT.
   *
   * Written when the supervisor composes the order from the floor map, and
   * what the Events page reads. The `Order` row is the operational record the
   * waiter works from; this is the booking's own copy of what was agreed, and
   * it is here rather than fetched because the Events page lists hundreds of
   * bookings and a request per card is not a page.
   *
   * The two cannot drift: a small-banquet order's dishes cannot be amended
   * from the floor at all (see utils/workArea.ts — `editItems` is false there,
   * and the server refuses it, not just the screen).
   */
  diningOrder?: {
    orderId: string;
    placedAt: string;
    /** The note for the kitchen, so editing the order later starts from it. */
    comment?: string;
    /** Snapshotted like OrderItem, for the same reason: this is a record. */
    lines: { menuItemId: string | null; name: string; quantity: number; unitPriceCents: number }[];
    portions: number;
    /** The DISHES — what the lines add up to. Charges below are separate. */
    totalCents: number;
    /** The service charge on the dishes, and its rate (15). Absent on orders placed before it. */
    serviceChargeCents?: number;
    serviceChargePercent?: number;
    /** The show-and-music tier chosen on the summary. Absent on orders placed before it. */
    entertainment?: DiningEntertainment;
  };
};

export type Event = {
  id: number;
  menuConfig?: EventMenuConfig | null;
  customerName: string;
  customerPhone?: string;
  secondCustomerName?: string;
  secondCustomerPhone?: string;
  eventDate: string;
  // Set when the event was rescheduled: the date it was moved FROM (old → new).
  originalEventDate?: string | null;
  guestCount: number;
  // Prepaid deposit in tiyin (1/100 so'm); subtracted from the event total.
  depositCents?: number;
  // Partial payments recorded against the invoice.
  payments?: EventPayment[];
  // Changes to the invoice total, oldest first.
  adjustments?: EventAdjustment[];
  // Deadline for settling the debt (outstanding balance after the event starts).
  debtDeadline?: string | null;
  status: 'DRAFT' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'MENU_NOT_SELECTED';
  eventType?: 'RESERVATION' | 'BANQUET' | 'WEDDING' | 'BIRTHDAY' | 'PRIVATE_PARTY' | 'CORPORATE' | 'FOTIHA_TUI' | 'NACHOR_OSHI';
  birthdayPersonName?: string;
  brideName?: string;
  groomName?: string;
  honoreePersonName?: string;
  region?: 'US' | 'CA' | 'GB' | 'DE' | 'FR' | 'IT' | 'ES' | 'RU' | 'CN' | 'JP' | 'KR' | 'AU' | 'UZ' | 'EU';
  hallId?: string;
  tableCategoryId?: string;
  childrenTableCategoryId?: string;
  childrenCount?: number;
  hall?: Hall;
  tableCategory?: TableCategory;
  selections?: EventMenuSelection[];
  notes?: string;
  /**
   * Where this booking sits on the floor map: the tables it holds with the
   * guests at each, or the whole area. Absent on a booking made from a form
   * with no table picker — the map shows those as "no tables assigned".
   */
  floorTables?: { floorTableId: string; guestCount: number; floorTable?: { label: string; hallId: string } }[];
  wholeHall?: boolean;
  /** Which book it is in: banquets or Small Banquets. */
  section?: 'BANQUET' | 'SMALL_BANQUET';
  /** Who took the booking and who changed it last; null when it predates the record. */
  createdBy?: string | null;
  createdAt?: string;
  lastChangedBy?: string | null;
  lastChangedAt?: string | null;
};

export type Hall = {
  id: string;
  name: string;
  capacity: number;
  description?: string;
  photoUrl?: string;
  photos?: string[];
  isActive: boolean;
};

// An additional paid service the restaurant offers alongside the banquet
// (decor, photographer, live music…). Guests pick these on the Summary page.
export type ExtraService = {
  id: string;
  name: string;
  description?: string | null;
  // Price in tiyin (1/100 so'm).
  priceCents: number;
  // Photo/video URLs served from /uploads.
  media?: string[];
  isActive: boolean;
  sortOrder: number;
};

export type TableCategoryPackageItem = {
  id: string;
  servings: number;
  menuItem: Pick<MenuItem, 'id' | 'name' | 'description' | 'nameI18n' | 'descriptionI18n' | 'category' | 'priceCents' | 'photoUrl' | 'isBestseller'>;
};

export type TableType = 'ADULT' | 'CHILDREN';
// Banquet event type a table category belongs to (guest picks one first on the tablet).
export type TableEventType = 'NAHOR' | 'FOTIHA' | 'TUI' | 'OTHERS';

export type TableCategory = {
  id: string;
  name: string;
  includedCategories: string;
  ratePerPerson: number;
  discountPercent?: number;
  tableType?: TableType;
  eventType?: TableEventType;
  // How many hot appetizers a guest may pick for this set menu (default 3).
  hotAppetizerCount?: number;
  description?: string;
  photoUrl?: string;
  photos?: string[];
  // MenuItem ids allowed as free substitutions for this table category only.
  // null/undefined = fall back to the legacy global MenuItem.tabletStatus 'FREE'.
  freeSubstitutionItemIds?: string[] | null;
  isActive: boolean;
  sortOrder?: number;
  packageItems?: TableCategoryPackageItem[];
};

// Defined next to the rules that operate on it, and re-exported here so the two
// can never drift apart.
import type { TabletStatus } from '../utils/tabletStatus';
export type { TabletStatus };

export type DishI18n = { en?: string; ru?: string; uz?: string };

export type MenuItem = {
  id: string;
  name: string;
  description?: string;
  nameI18n?: DishI18n | null;
  descriptionI18n?: DishI18n | null;
  category:
    | 'SOUPS' | 'PIZZA' | 'COLD_APPETIZERS' | 'GRILL' | 'PASTRY' | 'HOT_APPETIZERS'
    | 'BEER_SNACKS' | 'DESSERT' | 'LAMB_DISHES' | 'BEEF_DISHES' | 'CHICKEN_DISHES'
    | 'SIDE_DISHES' | 'PASTA' | 'SOFT_DRINKS' | 'STEAKS' | 'ENERGY_DRINKS'
    | 'SALADS_OIL' | 'SALADS_MAYO' | 'COFFEE' | 'SUSHI_ROLLS'
    | 'DRIED_FRUITS' | 'CANDIES'
    | 'FIRST_COURSE' | 'SECOND_COURSE' | 'THIRD_COURSE' | 'SWEETS' | 'FRUITS'
    | 'ALCOHOL' | 'LEMONADES' | 'NON_ALCOHOLIC_COCKTAILS' | 'ALCOHOLIC_COCKTAILS'
    | 'MILKSHAKES' | 'TEA_MENU' | 'FRESH_JUICES' | 'LIQUEURS';
  // The price in the READER's system — the server resolves which of the three
  // (banquet, small banquets, catering) from the caller, so this is always the
  // one this screen may show and edit.
  priceCents: number;
  /** Switched off in the reader's system (Settings → single dishes). */
  disabled?: boolean;
  photoUrl?: string;
  isActive: boolean;
  showOnTablet?: boolean;
  tabletStatus?: TabletStatus;
  isBestseller?: boolean;
  isOutOfStock?: boolean;
  sortOrder?: number;
  subcategoryId?: string | null;
  subcategory?: Subcategory | null;
};

export type Subcategory = {
  id: string;
  name: string;
  category: MenuItem['category'];
  sortOrder?: number;
  hidden?: boolean;
};

// ── Restaurant Manager expense ledger ──
export type ProductExpense = {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  amountSum: number; // whole so'm
  /** The same line in DOLLARS (US cents), beside the so'm amount and never added to it. */
  amountUsdCents: number;
  /** The hall it was for: null = automatic, 'ALL' = the whole restaurant, else a hall id. */
  hall?: string | null;
  sortOrder: number;
  eventId: string;
};

export type SalaryExpense = {
  id: string;
  name: string;
  amountSum: number; // whole so'm
  /** The same line in DOLLARS (US cents), beside the so'm amount and never added to it. */
  amountUsdCents: number;
  /** The hall it was for: null = automatic, 'ALL' = the whole restaurant, else a hall id. */
  hall?: string | null;
  sortOrder: number;
  eventId: string;
};

export type AdditionalExpense = {
  id: string;
  name: string;
  amountSum: number; // whole so'm
  /** The same line in DOLLARS (US cents), beside the so'm amount and never added to it. */
  amountUsdCents: number;
  /** The hall it was for: null = automatic, 'ALL' = the whole restaurant, else a hall id. */
  hall?: string | null;
  sortOrder: number;
  eventId: string;
};

// Spend on the "Additional Services" product — its own section, separate from
// AdditionalExpense (which is any unplanned cost).
export type ServiceExpense = {
  id: string;
  name: string;
  amountSum: number; // whole so'm
  /** The same line in DOLLARS (US cents), beside the so'm amount and never added to it. */
  amountUsdCents: number;
  /** The hall it was for: null = automatic, 'ALL' = the whole restaurant, else a hall id. */
  hall?: string | null;
  sortOrder: number;
  eventId: string;
};

/** A hall as the ledger names it: both sections, retired ones included. */
export type LedgerHall = { id: string; name: string; section: string; isActive: boolean };

export type DayEventType = 'NAHOR' | 'FOTIHA' | 'TUI' | 'OTHERS';

/** A booking as the ledger shows it: read from its invoice, never stored in the ledger. */
export type LedgerBooking = {
  id: string;
  eventNumber: number;
  section: string;
  status: string;
  customerName: string;
  eventDate: string;
  guestCount: number;
  /** What the event is; its time of day is the department. Missing only from an older server. */
  eventType?: string | null;
  hallId?: string | null;
  hallName?: string | null;
  totalSum: number; // whole so'm, the ledger's unit
  totalCents: number; // the same, in tiyin, as on the invoice
  paidCents: number;
  outstandingCents: number;
};

/** One line of a department's default expenses (the API's utils/expenseDefaults.ts). */
export type DefaultExpenseLine = {
  kind: 'PRODUCT' | 'SALARY' | 'ADDITIONAL';
  name: string; quantity: number; unit: string;
  amountSum: number; amountUsdCents: number; hall: string | null;
};
export type ExpenseDefault = { type: DayEventType; updatedAt: string; lines: DefaultExpenseLine[] };

export type DayEvent = {
  id: string;
  /** Missing only when the server is older than this page. */
  bookings?: LedgerBooking[];
  type: DayEventType;
  dayId: string;
  bookingName: string | null;
  guestCount: number;
  pricePerGuestSum: number; // whole so'm
  /** The per-guest price in DOLLARS (US cents). Multiplied by the same guest count. */
  pricePerGuestUsdCents: number;
  report: string | null;
  // null = guest revenue is the bookings plus guests x price; a number overrides it.
  manualGuestsSum: number | null;
  /** The same override in DOLLARS (US cents). Each currency falls back to its own multiplication. */
  manualGuestsUsdCents: number | null;
  /** Where the guests without a booking sat; the same values as a line's `hall`. */
  hall?: string | null;
  /** What "automatic" means in this department: its one working hall, or null. */
  autoHall?: string | null;
  /** When its default expenses were filled in, or cleared by hand; null = never. */
  defaultsAt?: string | null;
  products: ProductExpense[];
  salaries: SalaryExpense[];
  additionals: AdditionalExpense[];
  services: ServiceExpense[];
};

export type DayExtraExpense = {
  id: string;
  name: string;
  amountSum: number; // whole so'm
  /** The same line in DOLLARS (US cents), beside the so'm amount and never added to it. */
  amountUsdCents: number;
  /** The hall it was for: null = automatic, 'ALL' = the whole restaurant, else a hall id. */
  hall?: string | null;
  sortOrder: number;
  dayId: string;
};

export type ExpenseDay = {
  id: string;
  date: string; // YYYY-MM-DD
  allocatedSum: number; // whole so'm
  report: string | null;
  isClosed: boolean;
  closedAt: string | null;
  managerId: string;
  /** The same for the day's own expenses. */
  autoHall?: string | null;
  events: DayEvent[];
  extras: DayExtraExpense[];
};

export type PricingSummary = {
  eventId: number;
  guestCount: number;
  subtotalCents: number;
  serviceFeeCents: number;
  taxCents: number;
  totalCents: number;
  perGuestCents: number;
};
