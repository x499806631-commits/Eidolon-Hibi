"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { encode } from "uqr";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { copy } from "@/i18n";
import {
  ApiError,
  listMobileDevices,
  revokeMobileDevice,
  startMobilePair,
  type HostCandidate,
  type MobileDevice,
  type MobilePairStart,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { CheckIcon, CopyIcon, DownloadApkIcon, RefreshCodeIcon, TrashIcon } from "@/theme/icons";

const t = copy.settings.mobile;
const APK_PATH = "/mobile/eidolon-companion.apk";
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

function isUsableUrl(raw: string): boolean {
  try {
    const parsed = new URL(normalizeServerUrl(raw));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function formatLastActive(epochSeconds: number): string {
  if (!Number.isFinite(epochSeconds)) return "";
  return new Date(epochSeconds * 1000).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function QrCodeSvg({ value, label }: { value: string; label: string }) {
  const path = useMemo(() => {
    const { size, data } = encode(value, { ecc: "M", border: 2 });
    const parts: string[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (data[y]?.[x]) parts.push(`M${x},${y}h1v1h-1z`);
      }
    }
    return { size, d: parts.join("") };
  }, [value]);

  return (
    <div className="inline-flex rounded-xl border bg-white p-3 text-black shadow-xs">
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${path.size} ${path.size}`}
        className="size-48"
        shapeRendering="crispEdges"
      >
        <path d={path.d} fill="currentColor" />
      </svg>
    </div>
  );
}

/**
 * 电脑端「连接手机伴侣 APP」弹窗：生成 5 分钟一次性配对码与二维码，列出候选局域网/组网地址，
 * 管理已绑定手机，并在已有编译产物时提供同端口扫码下载 APK。
 */
export function MobilePairDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [tab, setTab] = useState<"pair" | "apk">("pair");
  const [pair, setPair] = useState<MobilePairStart | null>(null);
  const [devices, setDevices] = useState<MobileDevice[]>([]);
  const [serverUrl, setServerUrl] = useState("");
  const [apkAvailable, setApkAvailable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const candidates = useMemo<HostCandidate[]>(() => {
    const list: HostCandidate[] = [];
    const seen = new Set<string>();
    if (typeof window !== "undefined" && !LOCAL_HOSTNAMES.has(window.location.hostname)) {
      const origin = window.location.origin.replace(/\/+$/, "");
      list.push({ label: t.currentOrigin, url: origin, kind: "custom" });
      seen.add(origin);
    }
    for (const item of pair?.candidates ?? []) {
      const normalized = item.url.replace(/\/+$/, "");
      if (!seen.has(normalized)) {
        seen.add(normalized);
        list.push({ ...item, url: normalized });
      }
    }
    return list;
  }, [pair]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [started, paired] = await Promise.all([startMobilePair(), listMobileDevices()]);
      setPair(started);
      setDevices(paired);
      setServerUrl((prev) => {
        if (prev.trim()) return prev;
        if (typeof window !== "undefined" && !LOCAL_HOSTNAMES.has(window.location.hostname)) {
          return window.location.origin.replace(/\/+$/, "");
        }
        return started.candidates[0]?.url ?? "";
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.loadError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab("pair");
    void loadAll();
    fetch(APK_PATH, { method: "HEAD", cache: "no-store" })
      .then((res) => setApkAvailable(res.ok))
      .catch(() => setApkAvailable(false));
  }, [open, loadAll]);

  const normalizedUrl = normalizeServerUrl(serverUrl);
  const urlValid = isUsableUrl(serverUrl);
  const qrPayload =
    pair && urlValid ? JSON.stringify({ v: 1, server: normalizedUrl, code: pair.code }) : null;
  const apkUrl = urlValid ? `${normalizedUrl}${APK_PATH}` : null;

  async function handleCopyCode() {
    if (!pair) return;
    try {
      await navigator.clipboard.writeText(pair.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable on non-HTTPS LAN origins; ignore silently.
    }
  }

  async function handleRevoke(deviceId: string) {
    setRevokingId(deviceId);
    try {
      await revokeMobileDevice(deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.loadError);
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.title}</DialogTitle>
          <DialogDescription>{t.description}</DialogDescription>
        </DialogHeader>

        {apkAvailable && (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            <Button
              variant={tab === "pair" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setTab("pair")}
            >
              {t.tabPair}
            </Button>
            <Button
              variant={tab === "apk" ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setTab("apk")}
            >
              {t.tabApk}
            </Button>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="mobile-server-url" className="text-xs font-medium text-foreground">
            {t.addressLabel}
          </label>
          {candidates.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {candidates.map((item) => {
                const selected = normalizedUrl === item.url;
                const tag =
                  item.kind === "vpn"
                    ? t.kindVpn
                    : item.kind === "lan"
                      ? t.kindLan
                      : null;
                return (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => setServerUrl(item.url)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-muted/60 text-foreground hover:bg-muted",
                    )}
                  >
                    {tag ? `${tag} · ` : ""}
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
          <Input
            id="mobile-server-url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder={t.addressPlaceholder}
            autoComplete="off"
            spellCheck={false}
          />
          <p className="text-xs text-muted-foreground">{t.addressHint}</p>
        </div>

        {tab === "pair" ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border bg-muted/30 p-4">
            {loading && !pair ? (
              <div className="flex h-48 items-center justify-center gap-2 text-muted-foreground">
                <Spinner className="size-4" />
                <span>{t.loading}</span>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-2 py-6 text-center">
                <p className="text-sm text-destructive">{error}</p>
                <Button variant="outline" size="sm" onClick={() => void loadAll()}>
                  <RefreshCodeIcon className="size-4" />
                  {t.refreshCode}
                </Button>
              </div>
            ) : qrPayload && pair ? (
              <>
                <QrCodeSvg value={qrPayload} label={t.title} />
                <div className="flex flex-col items-center gap-1">
                  <span className="text-xs text-muted-foreground">{t.codeLabel}</span>
                  <div className="flex items-center gap-2">
                    <code className="rounded-md bg-background px-3 py-1 font-mono text-xl font-semibold tracking-widest">
                      {pair.code}
                    </code>
                    <Button variant="outline" size="icon-sm" onClick={handleCopyCode} aria-label={t.copyCode}>
                      {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      onClick={() => void loadAll()}
                      disabled={loading}
                      aria-label={t.refreshCode}
                    >
                      <RefreshCodeIcon className={cn("size-4", loading && "animate-spin")} />
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <p className="py-8 text-center text-xs text-muted-foreground">{t.addressRequired}</p>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-xl border bg-muted/30 p-4 text-center">
            {apkUrl ? (
              <>
                <QrCodeSvg value={apkUrl} label={t.tabApk} />
                <p className="text-xs text-muted-foreground">{t.apkHint}</p>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<a href={APK_PATH} download="eidolon-companion.apk" />}
                >
                  <DownloadApkIcon className="size-4" />
                  {t.apkDownloadButton}
                </Button>
              </>
            ) : (
              <p className="py-8 text-xs text-muted-foreground">{t.addressRequired}</p>
            )}
          </div>
        )}

        <Separator />

        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t.devicesTitle}</h3>
          {devices.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t.devicesEmpty}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {devices.map((device) => (
                <li
                  key={device.id}
                  className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{device.device_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {t.lastActive(formatLastActive(device.last_active_at))}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={revokingId === device.id}
                    onClick={() => void handleRevoke(device.id)}
                  >
                    <TrashIcon className="size-4" />
                    {revokingId === device.id ? t.unbinding : t.unbind}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
