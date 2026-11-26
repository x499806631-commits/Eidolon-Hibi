import { Activity, CheckCircle2, ChevronLeft, Loader2, LogOut, XCircle } from "lucide-react";
import { useState } from "react";

import {
  isValidServerUrl,
  normalizeServerUrl,
  type AvatarSet,
  type ConnectionConfig,
  type MobilePreferences,
  type ThemePreference,
} from "@/lib/connectionStore";
import { ApiError, checkStandReachable, mobilePing, type MobilePing } from "@/lib/mobileApi";

type Props = {
  conn: ConnectionConfig;
  prefs: MobilePreferences;
  sampleStandUrl: string | null;
  onUpdateServerUrl: (nextUrl: string) => void;
  onUpdatePrefs: (next: MobilePreferences) => void;
  onUnbind: () => Promise<void>;
  onClose: () => void;
};

type DiagResult = {
  latencyMs: number | null;
  ping: MobilePing | null;
  pingError: string | null;
  standOk: boolean | null;
};

export function ConnectionSettingsSheet({
  conn,
  prefs,
  sampleStandUrl,
  onUpdateServerUrl,
  onUpdatePrefs,
  onUnbind,
  onClose,
}: Props) {
  const [urlInput, setUrlInput] = useState(conn.serverUrl);
  const [urlSavedNotice, setUrlSavedNotice] = useState<string | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diag, setDiag] = useState<DiagResult | null>(null);
  const [unbinding, setUnbinding] = useState(false);

  async function runDiagnostics(targetUrl = conn.serverUrl) {
    setDiagRunning(true);
    setDiag(null);
    const cleanTarget = normalizeServerUrl(targetUrl);
    const testConn: ConnectionConfig = { ...conn, serverUrl: cleanTarget };
    const started = performance.now();
    try {
      const ping = await mobilePing(testConn);
      const latencyMs = Math.round(performance.now() - started);
      let standOk: boolean | null = null;
      if (sampleStandUrl) {
        const probeUrl = sampleStandUrl.startsWith(conn.serverUrl)
          ? `${cleanTarget}${sampleStandUrl.slice(conn.serverUrl.length)}`
          : sampleStandUrl;
        standOk = await checkStandReachable(probeUrl);
      }
      setDiag({ latencyMs, ping, pingError: null, standOk });
    } catch (e) {
      setDiag({
        latencyMs: null,
        ping: null,
        pingError: e instanceof ApiError ? e.message : "无法连接到电脑，请检查地址与网络。",
        standOk: null,
      });
    } finally {
      setDiagRunning(false);
    }
  }

  function handleSaveUrl() {
    const clean = normalizeServerUrl(urlInput);
    if (!isValidServerUrl(clean)) {
      setUrlSavedNotice("地址格式不正确，例如 http://192.168.1.10:3000");
      return;
    }
    onUpdateServerUrl(clean);
    setUrlSavedNotice("已更新电脑地址");
    void runDiagnostics(clean);
  }

  async function handleUnbind() {
    setUnbinding(true);
    try {
      await onUnbind();
    } finally {
      setUnbinding(false);
    }
  }

  const themeOptions: { value: ThemePreference; label: string }[] = [
    { value: "system", label: "跟随系统" },
    { value: "light", label: "浅色" },
    { value: "dark", label: "深色" },
  ];

  const avatarOptions: { value: AvatarSet; label: string }[] = [
    { value: "default", label: "默认头像" },
    { value: "scsp", label: "SCSP 头像" },
  ];

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <header className="safe-top flex h-14 shrink-0 items-center gap-2 border-b border-border px-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="返回"
          className="flex size-10 items-center justify-center rounded-full active:bg-muted"
        >
          <ChevronLeft className="size-6" />
        </button>
        <h2 className="text-base font-semibold">连接与设置</h2>
      </header>

      <main className="safe-bottom min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
        <section className="rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">{conn.user.name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">已绑定到家里电脑</p>
            </div>
            <button
              type="button"
              disabled={diagRunning}
              onClick={() => void runDiagnostics()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium text-foreground active:opacity-70"
            >
              {diagRunning ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Activity className="size-3.5" />
              )}
              连接诊断
            </button>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <label htmlFor="conn-url" className="text-xs font-medium text-muted-foreground">
              电脑访问地址（局域网或组网 IP 变动时可在此修改）
            </label>
            <div className="flex gap-2">
              <input
                id="conn-url"
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setUrlSavedNotice(null);
                }}
                autoCapitalize="none"
                autoCorrect="off"
                className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={handleSaveUrl}
                className="h-10 shrink-0 rounded-xl bg-producer-ink px-4 text-xs font-medium text-on-producer-ink"
              >
                保存
              </button>
            </div>
            {urlSavedNotice && <p className="text-xs text-muted-foreground">{urlSavedNotice}</p>}
          </div>

          {diag && (
            <div className="mt-4 space-y-2 rounded-xl bg-muted/60 p-3 text-xs">
              {diag.ping ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-4" />
                      电脑后端连通正常
                    </span>
                    <span className="text-muted-foreground">{diag.latencyMs} ms</span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>消息朗读（TTS）</span>
                    <span>{diag.ping.read_aloud ? "可用" : "电脑未开启"}</span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>联网搜索</span>
                    <span>{diag.ping.web_search ? "可用" : "电脑未开启"}</span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>动态立绘单端口通道（/stand）</span>
                    <span>
                      {diag.standOk === true
                        ? "连通正常"
                        : diag.standOk === false
                          ? "不可达（请检查电脑 stand 服务）"
                          : diag.ping.stand_configured
                            ? "已配置"
                            : "未配置"}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2 text-destructive">
                  <XCircle className="size-4 shrink-0" />
                  <span>{diag.pingError}</span>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">外观主题</span>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted p-1">
              {themeOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, theme: opt.value })}
                  className={`h-9 rounded-lg text-xs font-medium transition-colors ${
                    prefs.theme === opt.value
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">偶像头像风格</span>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1">
              {avatarOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, avatarSet: opt.value })}
                  className={`h-9 rounded-lg text-xs font-medium transition-colors ${
                    prefs.avatarSet === opt.value
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            手机端专注随时随地的文字聊天与语音/视频连麦；送礼、抽卡、约会、日记、信箱与后台设置请回到电脑端使用。
          </p>
          <button
            type="button"
            disabled={unbinding}
            onClick={() => void handleUnbind()}
            className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 text-sm font-medium text-destructive disabled:opacity-50"
          >
            {unbinding ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            解绑并退出登录
          </button>
        </section>
      </main>
    </div>
  );
}
