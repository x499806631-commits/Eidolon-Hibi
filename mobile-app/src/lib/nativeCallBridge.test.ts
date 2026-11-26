import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ensureAudioPermission,
  ensureCameraPermission,
  isNativeCallBridgeAvailable,
  setNativeSpeakerphone,
  startNativeCallService,
  stopNativeCallService,
} from "@/lib/nativeCallBridge";

describe("nativeCallBridge", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
  });

  it("degrades safely to no-ops outside a native Android WebView", async () => {
    expect(isNativeCallBridgeAvailable()).toBe(false);
    expect(await ensureAudioPermission()).toBe(true);
    expect(await ensureCameraPermission()).toBe(true);
    await expect(startNativeCallService("真乃", "voice")).resolves.toBeUndefined();
    await expect(stopNativeCallService()).resolves.toBeUndefined();
    expect(await setNativeSpeakerphone(true)).toBe(true);
    expect(await setNativeSpeakerphone(false)).toBe(false);
  });

  it("forwards calls to window.Capacitor.Plugins.CallBridge when present", async () => {
    const mockBridge = {
      ensureAudioPermission: vi.fn().mockResolvedValue({ granted: true }),
      ensureCameraPermission: vi.fn().mockResolvedValue({ granted: false }),
      startCallService: vi.fn().mockResolvedValue(undefined),
      stopCallService: vi.fn().mockResolvedValue(undefined),
      setSpeakerphone: vi.fn().mockResolvedValue({ enabled: true, speakerOn: true }),
    };

    (globalThis as Record<string, unknown>).window = {
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: { CallBridge: mockBridge },
      },
    };

    expect(isNativeCallBridgeAvailable()).toBe(true);
    expect(await ensureAudioPermission()).toBe(true);
    expect(await ensureCameraPermission()).toBe(false);
    await startNativeCallService("灯织", "video");
    expect(mockBridge.startCallService).toHaveBeenCalledWith({
      characterName: "灯织",
      mode: "video",
    });
    expect(await setNativeSpeakerphone(true)).toBe(true);
    expect(mockBridge.setSpeakerphone).toHaveBeenCalledWith({ enabled: true });
    await stopNativeCallService();
    expect(mockBridge.stopCallService).toHaveBeenCalledTimes(1);
  });
});
