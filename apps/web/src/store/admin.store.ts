import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { defaultLocale, type Locale } from '../utils/locale';

type AdminState = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
};

export const useAdminStore = create<AdminState>()(
  persist(
    (set) => ({
      locale: defaultLocale,
      setLocale: (locale) => set({ locale }),
    }),
    { name: 'admin-store' }
  )
);
