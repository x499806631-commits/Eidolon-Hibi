import type { CSSProperties } from "react";

import { imageColorScale, type ModePair } from "@/lib/imageColor";

const pick = (pair: ModePair, isDark: boolean) => (isDark ? pair.dark : pair.light);

/** Injects a character's WCAG-checked impression color palette into a chat or call subtree. */
export function herVars(color: string, isDark: boolean): CSSProperties {
  const s = imageColorScale(color);
  return {
    "--primary": pick(s.accent, isDark),
    "--primary-foreground": pick(s.onAccent, isDark),
    "--her-wall": pick(s.wall, isDark),
    "--her-mark": pick(s.mark, isDark),
    "--her-button": pick(s.button.bg, isDark),
    "--her-button-fg": pick(s.button.fg, isDark),
    "--her-call-deep": s.call.deep,
  } as CSSProperties;
}
