"use client";

import { useCallback, useEffect, useState } from "react";

import { FailureNotice } from "@/components/app/FailureNotice";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { copy } from "@/i18n";
import { toFailure, type Failure } from "@/lib/failure";
import { dayTaskName } from "@/lib/dailyTasks";
import { askCatchUp, getCatchUp, type CatchUpState, type CaughtUp } from "@/lib/hazuki";

const t = copy.hazuki.catchUp;

/**
 * 页首电话键左边的「拜托叶月」键（GLOSSARY.md「叶月补领」）：只在她（七草叶月）的对话页出现。
 * 点开一个对话框，写着昨天没做完哪几项、补上能拿几次抽奖、她要拿走哪件礼物；点「拜托她」她就补上，
 * 并把她的吐槽显示在这里（也留在她的对话里）。昨天都做完了、今天补过了、背包空了时按钮禁用。
 */
export function CatchUpButton({ headerKey }: { headerKey: string }) {
  const [state, setState] = useState<CatchUpState | null>(null);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<CaughtUp | null>(null);
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const refresh = useCallback(() => {
    getCatchUp().then(setState, () => setState(null));
  }, []);

  useEffect(refresh, [refresh]);

  const ask = async () => {
    setAsking(true);
    setFailure(null);
    try {
      setDone(await askCatchUp());
      refresh();
    } catch (e) {
      setFailure(toFailure(e));
    } finally {
      setAsking(false);
    }
  };

  const disabled = state === null || !state.can;
  const tip = state?.done ? t.done : state && state.missed.length === 0 ? t.nothing : t.tip;

  return (
    <>
      <span title={tip}>
        <Button
          variant="ghost"
          size="icon-lg"
          className={headerKey}
          aria-label={t.label}
          disabled={disabled}
          focusableWhenDisabled
          onClick={() => setOpen(true)}
        >
          {/* 事务员的工牌：一个牌子的形状，上面一条挂绳和一个头像 */}
          <svg viewBox="0 0 24 24" className="size-5 text-her-mark" fill="none" aria-hidden>
            <path d="M9 2.5h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <rect x="4.5" y="5.5" width="15" height="16" rx="2.4" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="12" cy="11" r="2.1" stroke="currentColor" strokeWidth="1.4" />
            <path d="M8.6 17.4c.6-1.6 5.8-1.6 6.8 0" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </Button>
      </span>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.title}</DialogTitle>
            <DialogDescription>{t.description}</DialogDescription>
          </DialogHeader>
          {failure && <FailureNotice failure={failure} />}
          {done ? (
            <div className="flex flex-col gap-3">
              {done.said.map((s, i) => (
                <p key={i} className="text-body whitespace-pre-wrap">
                  {s.zh}
                </p>
              ))}
              <p className="text-meta text-muted-foreground">{t.rewarded(done.draws, done.gift)}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2 text-body text-muted-foreground">
              {state?.done ? (
                <p>{t.done}</p>
              ) : !state || state.missed.length === 0 ? (
                <p>{t.nothing}</p>
              ) : (
                <>
                  <p>{t.missed(state.missed.map(dayTaskName).join("、"), state.draws)}</p>
                  <p>{state.gift ? t.takes(state.gift) : t.noGift}</p>
                </>
              )}
            </div>
          )}
          <DialogFooter>
            {done ? (
              <Button variant="outline" onClick={() => setOpen(false)}>
                {t.close}
              </Button>
            ) : (
              <Button onClick={ask} disabled={asking || disabled}>
                {asking ? <Spinner /> : null}
                {t.ask}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
