"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { copy } from "@/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { chooseTicket, type HeldTicket, type TicketKind } from "@/lib/tickets";
import { cn } from "@/lib/utils";

import { HazukiPanel } from "./HazukiPanel";
import {
  ChoiceTicketIcon,
  DateTicketIcon,
  DiaryKeyIcon,
  FavorTicketIcon,
  LetterTicketIcon,
  LikedGiftTicketIcon,
  PhotoTicketIcon,
} from "@/theme/icons";

const t = copy.gifts.tickets;

export const TICKET_ICONS: Record<TicketKind, typeof DateTicketIcon> = {
  liked_gift: LikedGiftTicketIcon,
  letter: LetterTicketIcon,
  diary_key: DiaryKeyIcon,
  photo: PhotoTicketIcon,
  date: DateTicketIcon,
  favor: FavorTicketIcon,
  hazuki: FavorTicketIcon,
  choice: ChoiceTicketIcon,
};

/** 一种券的方块：和礼物插画同样的 `bg-muted` 圆角正方形，中间是这种券的图标。 */
export function TicketTile({ kind, size }: { kind: TicketKind; size: "small" | "large" | "fill" }) {
  const Icon = TICKET_ICONS[kind];
  return (
    <span
      aria-hidden
      className={cn(
        "relative flex aspect-square items-center justify-center rounded-2xl bg-muted",
        size === "small" ? "size-16 shrink-0" : size === "large" ? "w-40" : "w-full",
      )}
    >
      <Icon className={size === "small" ? "size-7" : "size-12"} strokeWidth={1.5} />
    </span>
  );
}

/**
 * 体验券（DESIGN.md「礼物页」）：有券时才出现，标题下每种一行（描边圆角块）：64px 的券方块、「券名 ×n」、
 * 一句它是做什么的，右边「使用」；日记钥匙在日记页上用，右边是「去日记页」。
 */
export function Tickets({
  tickets,
  choosable = [],
  onUse,
  onDiary,
  onChosen,
}: {
  tickets: HeldTicket[];
  /** 自选券现在能变成的几种。 */
  choosable?: readonly TicketKind[];
  onUse: (kind: TicketKind) => void;
  onDiary: () => void;
  /** 一张自选券变好了：重读一次礼物状态。 */
  onChosen?: () => void;
}) {
  return (
    <section aria-label={t.title} className="flex flex-col gap-2">
      <h2 className="text-header">{t.title}</h2>
      <ul className="flex flex-col gap-2">
        {tickets.map(({ kind, count }) => (
          <li key={kind} className="flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4">
            <TicketTile kind={kind} size="small" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="flex items-baseline gap-2">
                <span className="text-body font-medium">{t.kinds[kind].name}</span>
                <span aria-hidden className="text-sm text-muted-foreground tabular-nums">
                  {t.count(count)}
                </span>
                <span className="sr-only">{t.label(count)}</span>
              </p>
              <p className="text-subtitle text-muted-foreground">{t.kinds[kind].note}</p>
            </div>
            {kind === "hazuki" ? (
              <HazukiOpen />
            ) : kind === "choice" ? (
              <ChooseOne kinds={choosable} onChosen={onChosen} />
            ) : kind === "diary_key" ? (
              <Button variant="outline" onClick={onDiary}>
                {t.toDiary}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => onUse(kind)}>
                {t.use}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 自选券那一行的「选一种」：列出现在能变成的几种，点一种就换好。 */
function ChooseOne({ kinds, onChosen }: { kinds: readonly TicketKind[]; onChosen?: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" disabled={busy || kinds.length === 0} />}>
        {t.choose}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t.chooseTitle}</DropdownMenuLabel>
          {kinds.map((kind) => (
            <DropdownMenuItem
              key={kind}
              onClick={() => {
                setBusy(true);
                chooseTicket(kind)
                  .then(() => onChosen?.())
                  .catch(() => undefined)
                  .finally(() => setBusy(false));
              }}
            >
              {t.kinds[kind].name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 叶月券那一行的「打开」：点开她的三合一面板（代做、叫起床、托人和好）。 */
function HazukiOpen() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {t.openPanel}
      </Button>
      <HazukiPanel open={open} onOpenChange={setOpen} />
    </>
  );
}
