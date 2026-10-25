"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { MarkedAvatar } from "@/components/app/MarkedAvatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useDirectory } from "@/components/conversations/ConversationDirectory";
import { listNotices, noticeHref, readNotice, type Notice } from "@/lib/notices";
import { AnnouncementsBellIcon } from "@/theme/icons";

const NOTICES = {
  bell: "通知",
  title: "通知",
  note: "来信和日记，点一条就去看。",
  letter: "给你写了一封信",
  diary: "写了一篇日记",
  none: "还没有新通知",
  close: "关闭",
};
const t = NOTICES;

/**
 * 对话列表页首的铃铛和它打开的通知弹窗（GLOSSARY.md「通知」）：没看过的来信和日记，
 * 按时间最新在前混排，每条一个偶像。有未读时铃铛右上角一个小红点；点一条就把它记成
 * 读过，然后跳到信箱或日记那一页。列表载入时拉一次，切回这个标签页时再拉一次；
 * 拉不到就保持上一次的。
 */
export function Announcements({ userId }: { userId: string | null }) {
  const { characters } = useDirectory();
  const router = useRouter();
  const [notices, setNotices] = useState<Notice[] | null>(null);
  const [isOpen, setOpen] = useState(false);
  const [going, setGoing] = useState(false);
  const hasUnread = Boolean(userId && notices && notices.length > 0);
  const here = (id: string) => characters?.find((c) => c.id === id);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const load = () =>
      listNotices().then(
        (all) => !cancelled && setNotices(all),
        () => {}, // 通知不是要紧的事，拉不到就保持上一次的
      );
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId]);

  const open = (notice: Notice) => {
    setGoing(true);
    void readNotice(notice).finally(() => {
      setNotices((all) => (all ? all.filter((n) => n !== notice) : all));
      router.push(noticeHref(notice));
      setOpen(false);
      setGoing(false);
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.bell}
            className="relative text-muted-foreground"
          />
        }
      >
        <AnnouncementsBellIcon className="size-4" />
        {hasUnread && (
          <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-destructive" />
        )}
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.note}</DialogDescription>
        </DialogHeader>
        {notices && notices.length > 0 ? (
          <ul className="flex max-h-[60dvh] flex-col divide-y overflow-y-auto">
            {notices.map((notice) => {
              const her = here(notice.character_id);
              return (
                <li key={`${notice.kind}-${notice.id}`}>
                  <button
                    type="button"
                    disabled={going}
                    onClick={() => open(notice)}
                    className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-accent/40 disabled:opacity-60"
                  >
                    <MarkedAvatar
                      name={her?.name ?? notice.character_id}
                      src={her?.avatar_url ?? undefined}
                      size="sm"
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-medium">
                        {her?.name ?? notice.character_id}
                      </span>
                      <span className="truncate text-meta text-muted-foreground">
                        {notice.kind === "letter" ? t.letter : t.diary}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.none}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            {t.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
