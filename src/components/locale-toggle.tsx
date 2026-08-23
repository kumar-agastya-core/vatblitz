import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { applyDocumentLocale, useLocaleStore } from "@/lib/i18n/locale-store";
import { useT } from "@/lib/i18n/use-translation";

/**
 * Global DE/EN language switcher. Mirrors the hydration-safety pattern used by
 * ThemeToggle: render a stable default until mounted, then read the persisted
 * value on the client to avoid hydration mismatches on SSR'd routes.
 */
export function LocaleToggle() {
  const { t } = useT();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    applyDocumentLocale(useLocaleStore.getState().locale);
  }, []);

  const effectiveLocale = mounted ? locale : "de";

  const toggle = () => {
    const next = effectiveLocale === "de" ? "en" : "de";
    setLocale(next);
    applyDocumentLocale(next);
  };

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggle}
      aria-label={t("localeToggle.switchTo", {
        lang: effectiveLocale === "de" ? t("localeToggle.english") : t("localeToggle.german"),
      })}
      className="w-11 font-medium"
    >
      {effectiveLocale === "de" ? "DE" : "EN"}
    </Button>
  );
}
