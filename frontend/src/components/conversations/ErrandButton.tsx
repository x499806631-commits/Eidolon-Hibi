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
import { askErrand, getErrandState, type ErrandDone, type ErrandState } from "@/lib/hazuki";

const t = copy.hazuki.errand;

/**
 * 页首电话键左边的「拜托她」键（GLOSSARY.md「叶月的事务」）：只在她（七草叶月）的对话页出现。
 * 点开一个对话框，说清楚今天还差什么、要不要券，点「拜托她」她就替制作人把今天的每日任务全做完，
 * 并把她的那句吐槽显示在这里。她的好感满了不用券；没满用一张拜托券。
 * 今天的任务已经做完时按钮禁用。
 */
export function ErrandButton({ headerKey }: { headerKey: string }) {
  const [state, setState] = useState<ErrandState | null>(null);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<ErrandDone | null>(null);
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const refresh = useCallback(() => {
    getErrandState().then(setState, () => setState(null));
  }, []);

  useEffect(refresh, [refresh]);

  const ask = async () => {
    setAsking(true);
    setFailure(null);
    try {
      setDone(await askErrand());
      refresh();
    } catch (e) {
      setFailure(toFailure(e));
    } finally {
      setAsking(false);
    }
  };

  const disabled = state === null || !state.can;
  const tip = state?.done ? t.done : state?.free ? t.free : t.tip;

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
              <p className="text-meta text-muted-foreground">
                {t.rewarded(done.draws, done.tickets)}
              </p>
            </div>
          ) : (
            <p className="text-body text-muted-foreground">
              {state?.done
                ? t.done
                : state?.free
                  ? t.free
                  : t.needTicket(state?.tickets ?? 0)}
            </p>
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
