"use client";

import { useCallback, useEffect, useState } from "react";

import { FailureNotice } from "@/components/app/FailureNotice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { copy } from "@/i18n";
import { askMakeUp, askWake } from "@/lib/favors";
import { getGiftState, type GiftCharacter } from "@/lib/gifts";
import { dayTaskName } from "@/lib/dailyTasks";
import { askCatchUp, getCatchUp, type CatchUpState, type CaughtUp } from "@/lib/hazuki";
import { toFailure, type Failure } from "@/lib/failure";

const t = copy.hazuki.panel;
const HER = "hazuki";

/**
 * 叶月券点开的三合一面板（GLOSSARY.md「叶月券」）：补上昨天的每日任务（GLOSSARY.md「叶月补领」）、叫起床、托人和好。
 * 她的好感满了，这三样都不用券、不用礼物；其他拜托（换称呼、结拜、办聚会）仍然走礼物页的流程。
 */
export function HazukiPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [errand, setErrand] = useState<CatchUpState | null>(null);
  const [characters, setCharacters] = useState<GiftCharacter[]>([]);
  const [done, setDone] = useState<CaughtUp | null>(null);
  const [busy, setBusy] = useState<"errand" | "wake" | "make_up" | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [at, setAt] = useState("07:00");
  const [days, setDays] = useState(1);
  const [target, setTarget] = useState("");

  const refresh = useCallback(() => {
    getCatchUp().then(setErrand, () => setErrand(null));
    getGiftState().then(
      (state) => {
        setCharacters(state.characters);
        const fallen = state.characters.filter((c) => c.cooling || c.tier === "cold" || c.tier === "distant");
        setTarget((current) => current || fallen[0]?.id || "");
      },
      () => setCharacters([]),
    );
  }, []);

  useEffect(() => {
    if (open) {
      setSaid([]);
      setDone(null);
      setFailure(null);
      refresh();
    }
  }, [open, refresh]);

  const fallen = characters.filter((c) => c.cooling || c.tier === "cold" || c.tier === "distant");

  const run = async (what: "errand" | "wake" | "make_up") => {
    setBusy(what);
    setFailure(null);
    setSaid([]);
    try {
      if (what === "errand") {
        setDone(await askCatchUp());
        refresh();
      } else if (what === "wake") {
        await askWake(HER, at, days, []);
        setSaid([t.wakeDone(at, days)]);
        refresh();
      } else {
        await askMakeUp(HER, target, []);
        setSaid([t.makeUpDone(characters.find((c) => c.id === target)?.id ?? target)]);
        refresh();
      }
    } catch (e) {
      setFailure(toFailure(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.description}</DialogDescription>
        </DialogHeader>
        {failure && <FailureNotice failure={failure} />}
        {done && (
          <div className="flex flex-col gap-2">
            {done.said.map((s, i) => (
              <p key={i} className="text-body whitespace-pre-wrap">
                {s.zh}
              </p>
            ))}
            <p className="text-meta text-muted-foreground">{copy.hazuki.catchUp.rewarded(done.draws, done.gift)}</p>
          </div>
        )}
        {said.map((line) => (
          <p key={line} className="text-body">
            {line}
          </p>
        ))}

        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2 rounded-2xl border px-4 py-3">
            <p className="text-body font-medium">{t.errand.title}</p>
            <p className="text-meta text-muted-foreground">
              {errand && errand.missed.length > 0
                ? copy.hazuki.catchUp.missed(errand.missed.map(dayTaskName).join("、"), errand.draws)
                : t.errand.note}
            </p>
            <Button
              className="self-start"
              disabled={busy !== null || !errand?.can}
              onClick={() => run("errand")}
            >
              {busy === "errand" ? <Spinner /> : null}
              {errand?.done ? t.errand.done : t.errand.ask}
            </Button>
          </section>

          <section className="flex flex-col gap-2 rounded-2xl border px-4 py-3">
            <p className="text-body font-medium">{t.wake.title}</p>
            <p className="text-meta text-muted-foreground">{t.wake.note}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="time"
                aria-label={t.wake.at}
                value={at}
                onChange={(e) => setAt(e.target.value)}
                className="w-28"
              />
              <Input
                type="number"
                min={1}
                max={7}
                aria-label={t.wake.days}
                value={days}
                onChange={(e) => setDays(Math.min(7, Math.max(1, Number(e.target.value) || 1)))}
                className="w-20"
              />
              <Button disabled={busy !== null} onClick={() => run("wake")}>
                {busy === "wake" ? <Spinner /> : null}
                {t.wake.ask}
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-2 rounded-2xl border px-4 py-3">
            <p className="text-body font-medium">{t.makeUp.title}</p>
            <p className="text-meta text-muted-foreground">{t.makeUp.note}</p>
            {fallen.length === 0 ? (
              <p className="text-meta text-muted-foreground">{t.makeUp.none}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t.makeUp.who}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  {fallen.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}
                    </option>
                  ))}
                </select>
                <Button disabled={busy !== null || !target} onClick={() => run("make_up")}>
                  {busy === "make_up" ? <Spinner /> : null}
                  {t.makeUp.ask}
                </Button>
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
