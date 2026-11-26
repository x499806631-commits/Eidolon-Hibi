import jsQR from "jsqr";
import { Camera, ImageUp, Keyboard, Loader2, QrCode } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  defaultDeviceName,
  isValidServerUrl,
  normalizePairCode,
  normalizeServerUrl,
  parsePairPayload,
  type ConnectionConfig,
} from "@/lib/connectionStore";
import { ApiError, redeemPair } from "@/lib/mobileApi";
import { ensureCameraPermission } from "@/lib/nativeCallBridge";

type Props = {
  onPaired: (conn: ConnectionConfig) => void;
};

export function PairScreen({ onPaired }: Props) {
  const [mode, setMode] = useState<"scan" | "manual">("scan");
  const [serverUrl, setServerUrl] = useState("");
  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState(() => defaultDeviceName());
  const [scanning, setScanning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setScanning(false);
  }, []);

  const submitPair = useCallback(
    async (rawServer: string, rawCode: string) => {
      const cleanServer = normalizeServerUrl(rawServer);
      const cleanCode = normalizePairCode(rawCode);
      if (!isValidServerUrl(cleanServer)) {
        setError("请输入有效的电脑访问地址（例如 http://192.168.1.10:3000）");
        return;
      }
      if (cleanCode.length < 4) {
        setError("请输入电脑弹窗上显示的 6 位配对码");
        return;
      }

      setSubmitting(true);
      setError(null);
      try {
        const result = await redeemPair(cleanServer, cleanCode, deviceName.trim() || "Android 手机");
        stopCamera();
        onPaired({
          serverUrl: cleanServer,
          token: result.token,
          deviceId: result.device_id,
          user: result.user,
        });
      } catch (e) {
        if (e instanceof ApiError) {
          setError(e.message);
        } else {
          setError("连不上电脑上的程序，请确认电脑已启动、同一 Wi-Fi 或组网工具已开启。");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [deviceName, onPaired, stopCamera],
  );

  const handleQrText = useCallback(
    (raw: string) => {
      const parsed = parsePairPayload(raw);
      if (!parsed) {
        setError("这张二维码不是电脑端的配对码，请扫描电脑「手机伴侣」弹窗里的二维码。");
        return false;
      }
      setServerUrl(parsed.serverUrl);
      setCode(parsed.code);
      stopCamera();
      void submitPair(parsed.serverUrl, parsed.code);
      return true;
    },
    [stopCamera, submitPair],
  );

  const startCamera = useCallback(async () => {
    setError(null);
    setCameraNotice(null);
    const permitted = await ensureCameraPermission();
    if (!permitted) {
      setCameraNotice("没拿到相机权限，可以在系统设置开启相机权限，或用下方「相册选图 / 手动输入」。");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNotice("当前环境不支持直接调用相机，可以用下方「相册选图」或「手动输入」。");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => {});
      }
      let lastScanAt = 0;
      const tick = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (!v || !c || !streamRef.current) return;
        const now = performance.now();
        if (
          now - lastScanAt >= 120 &&
          v.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
          v.videoWidth > 0
        ) {
          lastScanAt = now;
          const scale = Math.min(1, 640 / v.videoWidth);
          c.width = Math.max(1, Math.round(v.videoWidth * scale));
          c.height = Math.max(1, Math.round(v.videoHeight * scale));
          const ctx = c.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const img = ctx.getImageData(0, 0, c.width, c.height);
            const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
            if (found?.data && handleQrText(found.data)) {
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stopCamera();
      setCameraNotice("没拿到相机权限，可以从相册选二维码截图，或切到「手动输入」。");
    }
  }, [handleQrText, stopCamera]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  async function handlePickImage(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(imageData.data, imageData.width, imageData.height);
      if (!found?.data) {
        setError("图片里没识别到二维码，请换一张清晰的截图，或直接手动输入 6 位码。");
        return;
      }
      handleQrText(found.data);
    } catch {
      setError("无法读取这张图片，请改用相机扫码或手动输入。");
    }
  }

  return (
    <div className="safe-top safe-bottom flex min-h-full flex-col bg-background px-5 py-6">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6">
        <header className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-16 items-center justify-center overflow-hidden rounded-2xl border border-border bg-white p-1 shadow-xs">
            <img src="/icon-512.png" alt="SC Line" className="size-full object-contain" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">SC Line</h1>
          <p className="text-sm text-muted-foreground">
            连接家里电脑上运行中的 Eidolon-SC，出门也能随时文字聊天和连麦，两边记录实时互通。
          </p>
        </header>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          <button
            type="button"
            onClick={() => {
              setMode("scan");
              setError(null);
            }}
            className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors ${
              mode === "scan"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground"
            }`}
          >
            <QrCode className="size-4" />
            扫码连接
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setMode("manual");
              setError(null);
            }}
            className={`flex h-10 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors ${
              mode === "manual"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground"
            }`}
          >
            <Keyboard className="size-4" />
            手动输入
          </button>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          {mode === "scan" ? (
            <div className="flex flex-col items-center gap-4">
              <div className="relative aspect-square w-full max-w-64 overflow-hidden rounded-2xl border border-border bg-muted">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`size-full object-cover transition-opacity ${
                    scanning ? "opacity-100" : "pointer-events-none absolute inset-0 opacity-0"
                  }`}
                />
                <canvas ref={canvasRef} className="hidden" />
                {!scanning && (
                  <div className="flex size-full flex-col items-center justify-center gap-3 p-4 text-center">
                    <Camera className="size-10 text-muted-foreground" />
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      打开电脑网页左下角「手机伴侣」，对准屏幕上的二维码即可自动连上。
                    </p>
                  </div>
                )}
                {scanning && (
                  <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-white/80 shadow-inner" />
                )}
              </div>

              {cameraNotice && (
                <p className="text-center text-xs text-muted-foreground">{cameraNotice}</p>
              )}

              <div className="flex w-full gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => (scanning ? stopCamera() : void startCamera())}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-producer-ink px-4 text-sm font-medium text-on-producer-ink disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Camera className="size-4" />
                  )}
                  {scanning ? "停止扫描" : "打开相机扫码"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-sm font-medium text-foreground disabled:opacity-50"
                >
                  <ImageUp className="size-4" />
                  相册
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handlePickImage(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
          ) : (
            <form
              className="flex flex-col gap-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                void submitPair(serverUrl, code);
              }}
            >
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">电脑地址</span>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="例如 http://192.168.1.10:3000"
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">6 位配对码</span>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(normalizePairCode(e.target.value))}
                  placeholder="电脑弹窗上显示的 6 位字母数字"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  className="h-11 rounded-xl border border-border bg-background px-3 font-mono text-base tracking-widest text-foreground outline-none focus:border-primary"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">这台手机的名称</span>
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  maxLength={60}
                  className="h-11 rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="mt-1 flex h-11 items-center justify-center gap-2 rounded-xl bg-producer-ink text-sm font-medium text-on-producer-ink disabled:opacity-50"
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                {submitting ? "正在配对…" : "连接电脑"}
              </button>
            </form>
          )}

          {error && (
            <p
              role="alert"
              className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive"
            >
              {error}
            </p>
          )}
        </div>

        <p className="text-center text-xs leading-relaxed text-muted-foreground">
          在家连同一 Wi-Fi 可直接扫码；出门用 4G/5G 时请先打开蒲公英、EasyTier 或 Tailscale。
        </p>
      </div>
    </div>
  );
}
