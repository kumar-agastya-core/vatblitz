import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Locale = "de" | "en";

const LOCALE_STORAGE_KEY = "lexwareai-locale";

interface LocaleState {
  locale: Locale;
  setLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({
      locale: "de",
      setLocale: (locale) => set({ locale }),
    }),
    {
      name: LOCALE_STORAGE_KEY,
    },
  ),
);

/**
 * Apply the given locale to <html lang="…"> for accessibility. Safe to call
 * outside React (e.g. from a subscription) since it only touches the DOM.
 */
export function applyDocumentLocale(locale: Locale) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
}

// Keep <html lang> in sync whenever the locale changes anywhere in the app.
if (typeof window !== "undefined") {
  useLocaleStore.subscribe((state) => applyDocumentLocale(state.locale));
}
