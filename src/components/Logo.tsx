/** Vatblitz mark. Uses /logo-mark.png as a mask, so it is black/white and follows the theme (currentColor). */
export function LogoMark({ className = "h-4 w-[0.8em]" }: { className?: string }) {
  const m = "url(/logo-mark.png) center / contain no-repeat";
  return <span aria-hidden="true" className={`inline-block aspect-[738/927] bg-current ${className}`} style={{ WebkitMask: m, mask: m }} />;
}

/** Mark in a rounded tile (primary colors, flips with the theme). */
export function LogoTile({ className = "size-8" }: { className?: string }) {
  return <div className={`flex aspect-square items-center justify-center rounded-lg bg-primary text-primary-foreground ${className}`}><LogoMark className="h-[76%]" /></div>;
}

/** Tile + wordmark: "vat" bold, "blitz" light. */
export function Logo({ className = "" }: { className?: string }) {
  return <div className={`flex items-center gap-2.5 ${className}`}><LogoTile className="size-9" /><span className="text-xl leading-none tracking-tight"><span className="font-bold">vat</span><span className="font-light">blitz</span></span></div>;
}
