"use client";

import { useEffect, useRef, useState } from "react";

import { AnnouncementBody } from "@/components/app/AnnouncementBody";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import {
  keepReadUpTo,
  listAnnouncements,
  newestPublished,
  readUpTo,
  unread,
  type Announcement,
} from "@/lib/announcements";

const t = {
  title: "公告",
  empty: "还没有公告",
  close: "关闭",
  read: "已读",
  unread: "未读",
  pinned: "置顶",
  failed: "公告没拉到",
  loading: "正在拉公告…",
};

/** 小喇叭图标：写公告那件事，回到页首（通知铃铛管的是来信和日记）。 */
function HornIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden>
      <path
        d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M17 9.5a4 4 0 0 1 0 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M9 15v4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function publishedOn(at: string, zone?: string): string {
  const when = new Date(at);
  return when.toLocaleDateString("zh-CN", {
    timeZone: zone,
    month: "long",
    day: "numeric",
  });
}

/**
 * 页首的小喇叭和它打开的公告弹窗（GLOSSARY.md「公告」「未读公告」）：管理员写的、给所有人看的
 * 那几页。有未读时右上角一个小圆点；「已读」把列表里的都记成读过（只记在这台设备上，按用户分开）。
 */
export function AnnouncementsBoard({ userId }: { userId: string | null }) {
  const [announcements, setAnnouncements] = useState<Announcement[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const [opened, setOpened] = useState<Announcement[] | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const shown = isOpen ? (opened ?? announcements) : announcements;
  const readAt = userId ? readUpTo(userId) : null;
  const unreadIn = (list: Announcement[] | null) =>
    userId && list ? unread(list, readAt) : new Set<string>();
  const hasUnread = unreadIn(announcements).size > 0;
  const unreadShown = unreadIn(shown);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      listAnnouncements().then(
        (all) => {
          if (cancelled) return;
          setAnnouncements(all);
          setLoadFailed(false);
        },
        () => !cancelled && setLoadFailed(true),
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
  }, []);

  const openChange = (open: boolean) => {
    if (open) setOpened(announcements);
    setOpen(open);
  };

  const markRead = () => {
    const upTo = shown && newestPublished(shown);
    if (userId && upTo) keepReadUpTo(userId, upTo);
    setOpen(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={openChange}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.title}
            className="relative text-muted-foreground"
          />
        }
      >
        <HornIcon />
        {hasUnread && (
          <span aria-hidden className="absolute top-1 right-1 size-2 rounded-full bg-destructive" />
        )}
      </DialogTrigger>
      <DialogContent
        ref={popup}
        initialFocus={popup}
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
        </DialogHeader>
        {shown && shown.length > 0 ? (
          <ul className="-mx-4 max-h-[70dvh] min-h-0 overflow-y-auto px-4">
            {shown.map((a, i) => (
              <li key={a.id}>
                {i > 0 && <Separator className="my-4" />}
                <p className="mb-2 flex items-center gap-2 text-meta text-muted-foreground tabular-nums">
                  {publishedOn(a.published_at)}
                  {a.pinned && <Badge variant="outline">{t.pinned}</Badge>}
                  {unreadShown.has(a.id) && <Badge variant="secondary">{t.unread}</Badge>}
                </p>
                <AnnouncementBody body={a.body} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{shown ? t.empty : loadFailed ? t.failed : t.loading}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        )}
        <DialogFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            {t.close}
          </Button>
          <Button type="button" onClick={markRead} disabled={!shown || shown.length === 0}>
            {t.read}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
