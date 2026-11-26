import { useState } from "react";

import { imageColorScale } from "@/lib/imageColor";

type Props = {
  name: string;
  src: string | null;
  color: string;
  size: "sm" | "md" | "lg";
  isDark: boolean;
  showRing?: boolean;
};

const SIZES = {
  sm: "size-9 text-xs",
  md: "size-14 text-base",
  lg: "size-10 text-sm",
} as const;

export function IdolAvatar({ name, src, color, size, isDark, showRing = false }: Props) {
  const [failed, setFailed] = useState(false);
  const scale = imageColorScale(color);
  const markColor = isDark ? scale.mark.dark : scale.mark.light;
  const fallbackBg = isDark ? scale.button.bg.dark : scale.button.bg.light;
  const fallbackFg = isDark ? scale.button.fg.dark : scale.button.fg.light;
  const initial = name.trim().slice(0, 1) || "★";

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full ${SIZES[size]}`}
      style={
        showRing
          ? { boxShadow: `0 0 0 2px ${markColor}` }
          : undefined
      }
    >
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          onError={() => setFailed(true)}
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <div
          className="flex size-full items-center justify-center font-semibold"
          style={{ backgroundColor: fallbackBg, color: fallbackFg }}
        >
          {initial}
        </div>
      )}
    </div>
  );
}
