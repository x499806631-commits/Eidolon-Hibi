import { Check, Loader2, X } from "lucide-react";

import type { OutfitCard } from "@/lib/standOutfit";

type Props = {
  cards: readonly OutfitCard[] | null;
  loading: boolean;
  selectedId: string;
  onSelect: (outfitId: string) => void;
  onClose: () => void;
};

export function StandOutfitSheet({ cards, loading, selectedId, onSelect, onClose }: Props) {
  return (
    <div
      role="dialog"
      aria-label="切换衣装"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end bg-black/60 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="safe-bottom flex max-h-[72dvh] w-full flex-col rounded-t-3xl border-t border-white/15 bg-neutral-900 text-white"
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <h3 className="text-sm font-semibold">更换立绘衣装</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭换装"
            className="flex size-9 items-center justify-center rounded-full bg-white/10"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex h-36 items-center justify-center gap-2 text-xs text-white/70">
              <Loader2 className="size-4 animate-spin" />
              <span>正在读取衣装清单…</span>
            </div>
          ) : !cards || cards.length === 0 ? (
            <p className="py-10 text-center text-xs text-white/60">暂时没有可选的衣装</p>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {cards.flatMap((card) =>
                (["everyday", "stage"] as const)
                  .map((look) => ({ look, outfit: card[look] }))
                  .filter(
                    (item): item is { look: "everyday" | "stage"; outfit: NonNullable<typeof item.outfit> } =>
                      item.outfit !== null,
                  )
                  .map(({ look, outfit }) => {
                    const active = outfit.id === selectedId;
                    return (
                      <button
                        key={outfit.id}
                        type="button"
                        onClick={() => {
                          onSelect(outfit.id);
                          onClose();
                        }}
                        className={`relative flex items-center gap-2.5 rounded-2xl border p-2 text-left transition-colors ${
                          active
                            ? "border-white bg-white/20"
                            : "border-white/10 bg-white/5 active:bg-white/15"
                        }`}
                      >
                        <img
                          src={outfit.thumbnail}
                          alt={card.name}
                          loading="lazy"
                          className="size-12 shrink-0 rounded-xl bg-black/30 object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-white">{card.name}</p>
                          <p className="mt-0.5 text-[11px] text-white/60">
                            {look === "stage" ? "演出服" : "私服"}
                          </p>
                        </div>
                        {active && <Check className="size-4 shrink-0 text-white" />}
                      </button>
                    );
                  }),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
