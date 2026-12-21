import type { AdminRole } from '../store/auth.store';
import type { TranslationKey } from './translate';

/** What each role is called, in the reader's language. One list for every page that names one. */
export const ROLE_LABEL_KEY: Record<AdminRole, TranslationKey> = {
  CHIEF_ADMIN: 'chief_admin_role',
  MANAGER: 'manager_role',
  OWNER: 'owner_role',
  COMPANY_OWNER: 'company_owner_role',
  ADMIN: 'administrator_role',
  CATERING_ADMIN: 'catering_admin_role',
  RESTAURANT_MANAGER: 'restaurant_manager_role',
  EMPLOYEE: 'employee_role',
  KITCHEN: 'kitchen_role',
  NFC_MAKER: 'nfc_maker_role',
  SUPERVISOR: 'supervisor_role',
  SMALL_KITCHEN: 'small_kitchen_role',
  HOSTESS: 'hostess_role',
  PERFORMER: 'performer_role',
  HOST: 'host_role',
  CATERING_EMPLOYEE: 'food_employee_role',
};
