// Deleting cafeteria (Fushati) data from the administrator console (docs/FUSHATI-DELETE.md). Pure and import-free: the route and the tests share it.
//
// Four things can be deleted, each as one list of steps that is run in ONE database batch, children before the tables they hang on
// (the foreign keys of Fushati are all ON DELETE RESTRICT, so the order is what makes a delete possible):
//
//   accounts    the cafeteria accounts of students ("students inside Fushati"), with their ledger, purchases and bank transfers
//   cafeteria   one whole cafeteria with everything under it (accounts as above, menu, stock, staff assignments, visits, alerts)
//   menu        menu items, with their stock history (past purchases keep the item name they were sold under)
//   user        one cafeteria administrator or agent, with sign-in history, visits, invitations and subscription payments
//
// Every step has ONE bound value: the JSON list of ids (accounts, menu) or the single id (cafeteria, user). The same WHERE is used to
// count what a step would delete, so the preview and the deletion can never disagree about what they touch.

export const FUSHATI_LIMITS = {
  /** Accounts or menu items one deletion may remove. More is done in several runs. */
  run: 500,
  /** Rows per page of the account list on screen. */
  page: 50,
  /** Accounts one search may match. */
  matched: 10000,
  exclude: 1000,
  /** Receipt files deleted per call to the file store. */
  fileChunk: 1000,
  /** Bytes of one request body. */
  body: 120_000,
  text: 100,
} as const;

export type Kind = 'accounts' | 'cafeteria' | 'menu' | 'user';

export type Step = {
  table: string;
  /** What the step removes: the part of the statement after `WHERE`. It holds exactly one `?`. */
  where: string;
  ar: string;
  en: string;
  /** The column that names a private file (a bank receipt) kept outside the database, deleted together with the row. */
  file?: 'receipt_key';
  /** The row the whole deletion is about; its count is what the administrator confirms. */
  primary?: true;
};

const IDS = '(SELECT value FROM json_each(?))';

export const ACCOUNT_STEPS: readonly Step[] = [
  {table: 'fushati_ledger', where: `account_id IN ${IDS}`, ar: 'قيود الرصيد', en: 'Balance entries'},
  {table: 'fushati_purchases', where: `account_id IN ${IDS}`, ar: 'المشتريات', en: 'Purchases'},
  {table: 'fushati_transfers', where: `account_id IN ${IDS}`, ar: 'حوالات الأهل وإيصالاتها', en: 'Parents\' bank transfers and their receipts', file: 'receipt_key'},
  {table: 'fushati_online_payments', where: `account_id IN ${IDS}`, ar: 'عمليات الشحن الإلكتروني', en: 'Online top-ups'},
  {table: 'fushati_attendance_alerts', where: `EXISTS (SELECT 1 FROM fushati_accounts a WHERE a.cafeteria_id = fushati_attendance_alerts.cafeteria_id AND a.student_id = fushati_attendance_alerts.student_id AND a.id IN ${IDS})`, ar: 'تنبيهات الغياب', en: 'Absence alerts'},
  {table: 'fushati_accounts', where: `id IN ${IDS}`, ar: 'حسابات الطلاب في المقصف', en: 'Students\' cafeteria accounts', primary: true},
];

const OF_CAFETERIA = '(SELECT id FROM fushati_menu_items WHERE cafeteria_id = ?)';
export const CAFETERIA_STEPS: readonly Step[] = [
  {table: 'fushati_ledger', where: 'account_id IN (SELECT id FROM fushati_accounts WHERE cafeteria_id = ?)', ar: 'قيود الرصيد', en: 'Balance entries'},
  {table: 'fushati_purchases', where: 'cafeteria_id = ?', ar: 'المشتريات', en: 'Purchases'},
  {table: 'fushati_transfers', where: 'cafeteria_id = ?', ar: 'حوالات الأهل وإيصالاتها', en: 'Parents\' bank transfers and their receipts', file: 'receipt_key'},
  {table: 'fushati_online_payments', where: 'cafeteria_id = ?', ar: 'عمليات الشحن الإلكتروني', en: 'Online top-ups'},
  {table: 'fushati_attendance_alerts', where: 'cafeteria_id = ?', ar: 'تنبيهات الغياب', en: 'Absence alerts'},
  {table: 'fushati_accounts', where: 'cafeteria_id = ?', ar: 'حسابات الطلاب في المقصف', en: 'Students\' cafeteria accounts'},
  {table: 'fushati_visits', where: 'cafeteria_id = ?', ar: 'زيارات الموظفين', en: 'Staff visits'},
  {table: 'fushati_stock_movements', where: `menu_item_id IN ${OF_CAFETERIA}`, ar: 'حركات المخزون', en: 'Stock movements'},
  {table: 'fushati_inventory', where: `menu_item_id IN ${OF_CAFETERIA}`, ar: 'المخزون', en: 'Stock levels'},
  {table: 'fushati_menu_items', where: 'cafeteria_id = ?', ar: 'أصناف القائمة', en: 'Menu items'},
  {table: 'fushati_assignments', where: 'cafeteria_id = ?', ar: 'تعيينات الموظفين', en: 'Staff assignments'},
  {table: 'fushati_cafeterias', where: 'id = ?', ar: 'المقصف', en: 'The cafeteria', primary: true},
];

export const MENU_STEPS: readonly Step[] = [
  {table: 'fushati_stock_movements', where: `menu_item_id IN ${IDS}`, ar: 'حركات المخزون', en: 'Stock movements'},
  {table: 'fushati_inventory', where: `menu_item_id IN ${IDS}`, ar: 'المخزون', en: 'Stock levels'},
  {table: 'fushati_menu_items', where: `id IN ${IDS}`, ar: 'أصناف القائمة', en: 'Menu items', primary: true},
];

export const USER_STEPS: readonly Step[] = [
  {table: 'fushati_visits', where: 'user_id = ?', ar: 'زيارات الموظف', en: 'Visits'},
  {table: 'fushati_invites', where: 'user_id = ?', ar: 'روابط الدعوة', en: 'Invitations'},
  {table: 'fushati_password_resets', where: 'user_id = ?', ar: 'روابط استعادة كلمة المرور', en: 'Password reset links'},
  {table: 'fushati_assignments', where: 'user_id = ?', ar: 'تعيينات المقاصف', en: 'Cafeteria assignments'},
  {table: 'fushati_subscription_payments', where: 'user_id = ?', ar: 'مدفوعات الاشتراك وإيصالاتها', en: 'Subscription payments and their receipts', file: 'receipt_key'},
  {table: 'fushati_subscriptions', where: 'user_id = ?', ar: 'حالة الاشتراك', en: 'Subscription status'},
  {table: 'khotwa_login_stamps', where: "role IN ('fushati_admin', 'fushati_agent') AND account_key = ?", ar: 'سجل الدخول', en: 'Sign-in history'},
  {table: 'fushati_users', where: 'id = ?', ar: 'الحساب', en: 'The account', primary: true},
];

export const STEPS: Record<Kind, readonly Step[]> = {accounts: ACCOUNT_STEPS, cafeteria: CAFETERIA_STEPS, menu: MENU_STEPS, user: USER_STEPS};

/** Every table the steps may touch, for the test that checks nothing is forgotten when a Fushati table is added. */
export const STEP_TABLES: readonly string[] = [...new Set(Object.values(STEPS).flat().map((step) => step.table))];

/** Fushati tables that are deliberately NOT deleted by any step, with the reason. A new `fushati_` table must be in one list or the other. */
export const KEPT_TABLES: Record<string, string> = {
  fushati_audit: 'the history of what administrators did; a deletion adds to it, it never removes from it',
  fushati_subscription_settings: 'one row of platform settings (price, bank account of the subscription), not data of a cafeteria or a person',
};

export const deleteStep = (step: Step): string => `DELETE FROM ${step.table} WHERE ${step.where}`;
export const countStep = (step: Step): string => `SELECT COUNT(*) AS n FROM ${step.table} WHERE ${step.where}`;
export const filesStep = (step: Step): string | null => (step.file ? `SELECT ${step.file} AS file FROM ${step.table} WHERE ${step.where} AND ${step.file} <> ''` : null);

/** The money in the accounts a deletion would remove: what they hold now, and what parents paid in (approved transfers). Accounts and cafeterias only. */
export function moneySql(kind: Kind): {balance: string; transfers: string} | null {
  if (kind === 'accounts') {
    return {
      balance: `SELECT COALESCE(SUM(balance_minor), 0) AS n FROM fushati_accounts WHERE id IN ${IDS}`,
      // `?1` is the one value bound by the caller, used twice: what parents paid in is the approved bank transfers plus the online payments that were credited.
      transfers: "SELECT COALESCE(SUM(amount_minor), 0) + (SELECT COALESCE(SUM(amount_minor), 0) FROM fushati_online_payments WHERE status = 'paid' AND account_id IN (SELECT value FROM json_each(?1))) AS n FROM fushati_transfers WHERE status = 'approved' AND account_id IN (SELECT value FROM json_each(?1))",
    };
  }
  if (kind === 'cafeteria') {
    return {
      balance: 'SELECT COALESCE(SUM(balance_minor), 0) AS n FROM fushati_accounts WHERE cafeteria_id = ?',
      transfers: "SELECT COALESCE(SUM(amount_minor), 0) + (SELECT COALESCE(SUM(amount_minor), 0) FROM fushati_online_payments WHERE status = 'paid' AND cafeteria_id = ?1) AS n FROM fushati_transfers WHERE status = 'approved' AND cafeteria_id = ?1",
    };
  }
  return null;
}

/** What the administrator types to confirm: the school's code for what belongs to a school, the person's full name for a staff account. Case and extra spaces do not matter. */
export function confirmMatches(typed: unknown, expected: string): boolean {
  const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  return typeof typed === 'string' && plain(expected) !== '' && plain(typed) === plain(expected);
}

export const REQUEST_ID = /^[A-Za-z0-9-]{1,64}$/;
