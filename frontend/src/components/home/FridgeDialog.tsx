"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { copy } from "@/i18n";
import type { FridgeNote } from "@/lib/home";
import { cn } from "@/lib/utils";

const t = copy.home.fridge;

/** 便签上那张小纸条的颜色，按顺序发。 */
const STICKY = ["bg-sticky-1", "bg-sticky-2", "bg-sticky-3", "bg-sticky-4", "bg-sticky-5"];

/**
 * 冰箱上的便签（GLOSSARY.md「冰箱」）：她们来家里玩过之后留下的，最新的五张。点一张看全文，
 * 再点「回到冰箱」回到这几张。现在还没做「请她们来家里」，所以在做出来之前这里是空的。
 */
export function FridgeDialog({
  open,
  onOpenChange,
  notes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notes: FridgeNote[];
}) {
  const [chosen, setChosen] = useState<FridgeNote | null>(null);

  const close = (next: boolean) => {
    if (!next) setChosen(null);
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{chosen ? chosen.name : t.title}</DialogTitle>
          <DialogDescription>{chosen ? t.noteLabel(chosen.name) : t.description}</DialogDescription>
        </DialogHeader>
        {chosen ? (
          <div className="flex flex-col gap-4">
            <div
              className={cn(
                "rounded-xl p-5 text-body whitespace-pre-wrap text-foreground shadow-sm",
                STICKY[notes.findIndex((n) => n.id === chosen.id) % STICKY.length],
              )}
            >
              {chosen.message}
            </div>
            <Button variant="outline" className="self-start" onClick={() => setChosen(null)}>
              {t.back}
            </Button>
          </div>
        ) : notes.length === 0 ? (
          <p className="text-body text-muted-foreground">{t.empty}</p>
        ) : (
          <ul className="grid max-h-[60vh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
            {notes.slice(0, 5).map((note, i) => (
              <li key={note.id}>
                <button
                  type="button"
                  aria-label={t.noteLabel(note.name)}
                  onClick={() => setChosen(note)}
                  className={cn(
                    "flex h-full w-full flex-col gap-1 rounded-lg p-3 text-left shadow-sm outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-3 focus-visible:ring-ring/50",
                    STICKY[i % STICKY.length],
                  )}
                >
                  <span className="text-meta font-medium text-foreground">{note.name}</span>
                  <span className="line-clamp-4 text-meta whitespace-pre-wrap text-foreground/80">{note.note}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
