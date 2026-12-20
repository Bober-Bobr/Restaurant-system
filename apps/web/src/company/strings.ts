import { useAdminStore } from '../store/admin.store';
import type { Locale } from '../utils/locale';

// The Company Owner's own words. NOT in utils/translate.ts on purpose: that file
// is every sentence of the product in three languages, and this app would have to
// download it before drawing a single note.
const en = {
  nav_overview: 'Overview', nav_notes: 'Notes', nav_reports: 'Reports', nav_more: 'More',
  loading: 'Loading…', load_failed: 'Could not load. Check the connection.', retry: 'Try again',
  sign_out: 'Sign out', language: 'Language', yes_delete: 'Delete',
  // overview
  days: '{n} days', custom: 'Dates', from: 'From', to: 'To', restaurant: 'Restaurant', all_restaurants: 'All restaurants',
  sales: 'Sales', sales_hint: 'Banquet invoices + small-banquet invoices + closed food-service orders',
  profit: 'Profit', loss: 'Loss', profit_hint: 'From the expense ledger, the same figure as in Reports',
  no_ledger: 'Nobody keeps the expense ledger, so there is no profit to show',
  without_ledger: 'Restaurants with no expense ledger, left out of spending: {n}',
  vs_before: 'against the {n} days before', no_comparison: 'nothing to compare with', was: 'the period before: {v}',
  banquet: 'Banquets', small_banquet: 'Small banquets', dining: 'Food service',
  bookings: 'Bookings', guests: 'Guests', invoiced: 'Invoiced', collected: 'Collected', owed: 'Still owed', cancelled: 'Cancelled',
  orders: 'Orders', revenue: 'Revenue', average_order: 'Average order', spent: 'Spent',
  by_month: 'Sales by month', by_restaurant: 'Restaurants', no_sales: 'No sales in this period',
  not_kept: 'ledger not kept', more_in_reports: 'Full reports',
  // notes
  search: 'Search notes', all: 'All', income: 'Income', expense: 'Expense', note: 'Note', plain_notes: 'Notes',
  incomes: 'Income', expenses: 'Expenses', balance: 'Balance',
  new_note: 'New note', new_income: 'New income', new_expense: 'New expense', add: 'Add',
  pinned: 'Pinned', today: 'Today', yesterday: 'Yesterday', ahead: 'Upcoming',
  untitled: 'Untitled', empty: 'No notes yet. Press + to write the first one.', none_match: 'Nothing found.',
  load_more: 'Show more', filters: 'Filters', any_category: 'Any category', deleted_notes: 'Recently deleted',
  deleted_empty: 'Nothing here.', back: 'Back', month_before: 'Previous month', month_after: 'Next month',
  no_category: 'No category', by_category: 'By category', no_money: 'No income or expenses this month.',
  pick_note: 'Choose a note on the left, or write a new one.',
  title: 'Title', text: 'Write here…', amount_sum: "Amount, so'm", amount_usd: 'Amount, $', date: 'Date', category: 'Category',
  no_restaurant: 'No restaurant', new_category: 'New category…', suggestions: 'Suggestions', category_name: 'Category name', cancel: 'Cancel',
  checklist: 'Checklist', item: 'Item', remove_item: 'Remove item', pin: 'Pin', unpin: 'Unpin',
  delete: 'Delete', deleted: 'Note deleted', undo: 'Undo', restore: 'Restore', delete_forever: 'Delete for good',
  confirm_forever: 'Delete this note for good? It cannot be recovered.', not_found: 'This note is not there any more.',
  saving: 'Saving…', saved: 'Saved', not_saved: 'Not saved. Kept on this device.', unsaved: 'Editing…',
  action_failed: 'That did not work. Try again.',
  categories: 'Note categories', no_categories: 'No categories yet. You can add one while writing a note.',
  confirm_category: 'Delete the category “{name}”? Its notes stay, without a category.',
  // the suggested categories
  cat_rent: 'Rent', cat_tax: 'Taxes', cat_salary: 'Salaries', cat_goods: 'Purchases', cat_utilities: 'Utilities',
  cat_repair: 'Repairs', cat_marketing: 'Advertising', cat_sales: 'Sales', cat_invest: 'Investment', cat_loan: 'Loans',
};
export type StringKey = keyof typeof en;

const ru: Record<StringKey, string> = {
  nav_overview: 'Обзор', nav_notes: 'Заметки', nav_reports: 'Отчёты', nav_more: 'Ещё',
  loading: 'Загрузка…', load_failed: 'Не удалось загрузить. Проверьте связь.', retry: 'Повторить',
  sign_out: 'Выйти', language: 'Язык', yes_delete: 'Удалить',
  days: '{n} дней', custom: 'Даты', from: 'С', to: 'По', restaurant: 'Ресторан', all_restaurants: 'Все рестораны',
  sales: 'Продажи', sales_hint: 'Счета банкетов + счета малых банкетов + закрытые заказы общего питания',
  profit: 'Прибыль', loss: 'Убыток', profit_hint: 'По книге расходов, та же цифра, что в отчётах',
  no_ledger: 'Книгу расходов никто не ведёт, поэтому прибыль показать нельзя',
  without_ledger: 'Рестораны без книги расходов, их траты не учтены: {n}',
  vs_before: 'к предыдущим {n} дням', no_comparison: 'сравнить не с чем', was: 'в предыдущем периоде: {v}',
  banquet: 'Банкеты', small_banquet: 'Малые банкеты', dining: 'Общее питание',
  bookings: 'Брони', guests: 'Гости', invoiced: 'Выставлено', collected: 'Получено', owed: 'Осталось получить', cancelled: 'Отменено',
  orders: 'Заказы', revenue: 'Выручка', average_order: 'Средний заказ', spent: 'Потрачено',
  by_month: 'Продажи по месяцам', by_restaurant: 'Рестораны', no_sales: 'За этот период продаж нет',
  not_kept: 'книга не ведётся', more_in_reports: 'Подробные отчёты',
  search: 'Поиск по заметкам', all: 'Все', income: 'Доход', expense: 'Расход', note: 'Заметка', plain_notes: 'Заметки',
  incomes: 'Доходы', expenses: 'Расходы', balance: 'Итог',
  new_note: 'Новая заметка', new_income: 'Новый доход', new_expense: 'Новый расход', add: 'Добавить',
  pinned: 'Закреплённые', today: 'Сегодня', yesterday: 'Вчера', ahead: 'Предстоящие',
  untitled: 'Без названия', empty: 'Заметок пока нет. Нажмите +, чтобы написать первую.', none_match: 'Ничего не найдено.',
  load_more: 'Показать ещё', filters: 'Фильтры', any_category: 'Любая категория', deleted_notes: 'Недавно удалённые',
  deleted_empty: 'Здесь пусто.', back: 'Назад', month_before: 'Предыдущий месяц', month_after: 'Следующий месяц',
  no_category: 'Без категории', by_category: 'По категориям', no_money: 'В этом месяце нет доходов и расходов.',
  pick_note: 'Выберите заметку слева или создайте новую.',
  title: 'Заголовок', text: 'Текст заметки…', amount_sum: 'Сумма, сум', amount_usd: 'Сумма, $', date: 'Дата', category: 'Категория',
  no_restaurant: 'Без ресторана', new_category: 'Новая категория…', suggestions: 'Подсказки', category_name: 'Название категории', cancel: 'Отмена',
  checklist: 'Список дел', item: 'Пункт', remove_item: 'Убрать пункт', pin: 'Закрепить', unpin: 'Открепить',
  delete: 'Удалить', deleted: 'Заметка удалена', undo: 'Вернуть', restore: 'Восстановить', delete_forever: 'Удалить навсегда',
  confirm_forever: 'Удалить заметку навсегда? Вернуть её будет нельзя.', not_found: 'Этой заметки больше нет.',
  saving: 'Сохранение…', saved: 'Сохранено', not_saved: 'Не сохранено. Текст остался на этом устройстве.', unsaved: 'Редактируется…',
  action_failed: 'Не получилось. Попробуйте ещё раз.',
  categories: 'Категории заметок', no_categories: 'Категорий пока нет. Добавить можно, когда пишете заметку.',
  confirm_category: 'Удалить категорию «{name}»? Её заметки останутся, но без категории.',
  cat_rent: 'Аренда', cat_tax: 'Налоги', cat_salary: 'Зарплаты', cat_goods: 'Закупки', cat_utilities: 'Коммунальные',
  cat_repair: 'Ремонт', cat_marketing: 'Реклама', cat_sales: 'Продажи', cat_invest: 'Вложения', cat_loan: 'Кредиты',
};

const uz: Record<StringKey, string> = {
  nav_overview: 'Umumiy', nav_notes: 'Qaydlar', nav_reports: 'Hisobotlar', nav_more: 'Yana',
  loading: 'Yuklanmoqda…', load_failed: 'Yuklab bolmadi. Aloqani tekshiring.', retry: 'Qayta urinish',
  sign_out: 'Chiqish', language: 'Til', yes_delete: 'Ochirish',
  days: '{n} kun', custom: 'Sanalar', from: 'Dan', to: 'Gacha', restaurant: 'Restoran', all_restaurants: 'Barcha restoranlar',
  sales: 'Savdo', sales_hint: 'Banket hisoblari + kichik banket hisoblari + yopilgan umumiy ovqatlanish buyurtmalari',
  profit: 'Foyda', loss: 'Zarar', profit_hint: 'Xarajatlar daftaridan, hisobotlardagi raqam bilan bir xil',
  no_ledger: 'Xarajatlar daftarini hech kim yuritmaydi, shuning uchun foydani korsatib bolmaydi',
  without_ledger: 'Xarajatlar daftari yuritilmaydigan restoranlar, xarajati hisobga kirmagan: {n}',
  vs_before: 'oldingi {n} kunga nisbatan', no_comparison: 'solishtirish uchun malumot yoq', was: 'oldingi davrda: {v}',
  banquet: 'Banketlar', small_banquet: 'Kichik banketlar', dining: 'Umumiy ovqatlanish',
  bookings: 'Bronlar', guests: 'Mehmonlar', invoiced: 'Hisoblangan', collected: 'Olingan', owed: 'Qolgan qarz', cancelled: 'Bekor qilingan',
  orders: 'Buyurtmalar', revenue: 'Tushum', average_order: 'Ortacha buyurtma', spent: 'Sarflangan',
  by_month: 'Oylar boyicha savdo', by_restaurant: 'Restoranlar', no_sales: 'Bu davrda savdo yoq',
  not_kept: 'daftar yuritilmaydi', more_in_reports: 'Toliq hisobotlar',
  search: 'Qaydlardan qidirish', all: 'Barchasi', income: 'Daromad', expense: 'Xarajat', note: 'Qayd', plain_notes: 'Qaydlar',
  incomes: 'Daromadlar', expenses: 'Xarajatlar', balance: 'Qoldiq',
  new_note: 'Yangi qayd', new_income: 'Yangi daromad', new_expense: 'Yangi xarajat', add: 'Qoshish',
  pinned: 'Qadalgan', today: 'Bugun', yesterday: 'Kecha', ahead: 'Kelgusi',
  untitled: 'Nomsiz', empty: 'Hali qayd yoq. Birinchisini yozish uchun + ni bosing.', none_match: 'Hech narsa topilmadi.',
  load_more: 'Yana korsatish', filters: 'Filtrlar', any_category: 'Har qanday turkum', deleted_notes: 'Yaqinda ochirilgan',
  deleted_empty: 'Bu yer bosh.', back: 'Orqaga', month_before: 'Oldingi oy', month_after: 'Keyingi oy',
  no_category: 'Turkumsiz', by_category: 'Turkumlar boyicha', no_money: 'Bu oyda daromad va xarajat yoq.',
  pick_note: 'Chapdan qaydni tanlang yoki yangisini yozing.',
  title: 'Sarlavha', text: 'Shu yerga yozing…', amount_sum: 'Summa, som', amount_usd: 'Summa, $', date: 'Sana', category: 'Turkum',
  no_restaurant: 'Restoransiz', new_category: 'Yangi turkum…', suggestions: 'Takliflar', category_name: 'Turkum nomi', cancel: 'Bekor qilish',
  checklist: 'Royxat', item: 'Band', remove_item: 'Bandni olib tashlash', pin: 'Qadash', unpin: 'Qadashni bekor qilish',
  delete: 'Ochirish', deleted: 'Qayd ochirildi', undo: 'Qaytarish', restore: 'Tiklash', delete_forever: 'Butunlay ochirish',
  confirm_forever: 'Qayd butunlay ochirilsinmi? Uni qaytarib bolmaydi.', not_found: 'Bu qayd endi yoq.',
  saving: 'Saqlanmoqda…', saved: 'Saqlandi', not_saved: 'Saqlanmadi. Matn shu qurilmada qoldi.', unsaved: 'Tahrirlanmoqda…',
  action_failed: 'Bajarilmadi. Qayta urinib koring.',
  categories: 'Qayd turkumlari', no_categories: 'Hali turkum yoq. Qayd yozayotganda qoshish mumkin.',
  confirm_category: '«{name}» turkumi ochirilsinmi? Qaydlari qoladi, faqat turkumsiz.',
  cat_rent: 'Ijara', cat_tax: 'Soliqlar', cat_salary: 'Maoshlar', cat_goods: 'Xaridlar', cat_utilities: 'Kommunal',
  cat_repair: 'Tamirlash', cat_marketing: 'Reklama', cat_sales: 'Savdo', cat_invest: 'Sarmoya', cat_loan: 'Kreditlar',
};

export const STRINGS: Record<Locale, Record<StringKey, string>> = { en, ru, uz };

export type T = (key: StringKey, params?: Record<string, string | number>) => string;

export function translateCompany(key: StringKey, locale: Locale, params: Record<string, string | number> = {}): string {
  return STRINGS[locale][key].replace(/\{(\w+)\}/g, (whole, name) => (name in params ? String(params[name]) : whole));
}

export function useT(): { t: T; locale: Locale } {
  const locale = useAdminStore((state) => state.locale);
  return { t: (key, params) => translateCompany(key, locale, params), locale };
}

/** Suggested categories by kind. Choosing one makes it an ordinary category of the author's. */
export const SUGGESTED: Record<'NOTE' | 'INCOME' | 'EXPENSE', StringKey[]> = {
  NOTE: [],
  INCOME: ['cat_sales', 'cat_invest', 'cat_loan'],
  EXPENSE: ['cat_rent', 'cat_tax', 'cat_salary', 'cat_goods', 'cat_utilities', 'cat_repair', 'cat_marketing', 'cat_loan'],
};

// Chrome has no Uzbek month names ("2026 M10"), so the three sets are ours.
const MONTHS: Record<Locale, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  uz: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
};

/** "October 2026" from `2026-10`. */
export function monthName(month: string, locale: Locale): string {
  const [year, no] = month.split('-').map(Number);
  return `${MONTHS[locale][no - 1]} ${year}`;
}

/** "Oct": the short form the charts use. */
export const monthShort = (month: string, locale: Locale) => MONTHS[locale][Number(month.slice(5, 7)) - 1].slice(0, 3);

/** "20 Dec", with the year only when it is another one. */
export function dayShort(day: string, locale: Locale, thisYear: string): string {
  // Russian says "3 мая", the one month whose short form changes after a number.
  const month = locale === 'ru' && day.slice(5, 7) === '05' ? 'мая' : monthShort(day, locale);
  return `${Number(day.slice(8, 10))} ${locale === 'en' ? month : month.toLowerCase()}${day.slice(0, 4) === thisYear ? '' : ` ${day.slice(0, 4)}`}`;
}
