import { afterEach, describe, expect, it, vi } from "vitest";

import {
  consumeNativeLaunchCharacter,
  ensureAudioPermission,
  ensureCameraPermission,
  ensureNotificationPermission,
  isNativeCallBridgeAvailable,
  sendNativeTestNotification,
  setNativeSpeakerphone,
  startNativeCallService,
  stopNativeCallService,
  syncNativeReachOutConfig,
  triggerNativeReachOutCheck,
} from "@/lib/nativeCallBridge";

describe("nativeCallBridge", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
  });

  it("degrades safely to no-ops outside a native Android WebView", async () => {
    expect(isNativeCallBridgeAvailable()).toBe(false);
    expect(await ensureAudioPermission()).toBe(true);
    expect(await ensureCameraPermission()).toBe(true);
    expect(await ensureNotificationPermission()).toBe(true);
    await expect(startNativeCallService("真乃", "voice")).resolves.toBeUndefined();
    await expect(stopNativeCallService()).resolves.toBeUndefined();
    expect(await setNativeSpeakerphone(true)).toBe(true);
    expect(await setNativeSpeakerphone(false)).toBe(false);
    await expect(
      syncNativeReachOutConfig({ serverUrl: "http://192.168.0.106:3000", token: "t", enabled: true }),
    ).resolves.toBeUndefined();
    await expect(triggerNativeReachOutCheck()).resolves.toBeUndefined();
    expect(
      await sendNativeTestNotification({ characterName: "真乃", messageText: "hi" }),
    ).toBe(false);
    expect(await consumeNativeLaunchCharacter()).toBeNull();
  });

  it("ignores Capacitor unimplemented web proxy when isNativePlatform() is false", async () => {
    const unimplementedProxy = {
      ensureAudioPermission: vi.fn().mockRejectedValue(new Error("not implemented on web")),
    };
    (globalThis as Record<string, unknown>).window = {
      Capacitor: {
        isNativePlatform: () => false,
        Plugins: { CallBridge: unimplementedProxy },
      },
    };
    expect(isNativeCallBridgeAvailable()).toBe(false);
    expect(await ensureAudioPermission()).toBe(true);
    expect(unimplementedProxy.ensureAudioPermission).not.toHaveBeenCalled();
  });

  it("forwards call, notification, and reach-out sync methods to native CallBridge", async () => {
    const mockBridge = {
      ensureAudioPermission: vi.fn().mockResolvedValue({ granted: true }),
      ensureCameraPermission: vi.fn().mockResolvedValue({ granted: false }),
      ensureNotificationPermission: vi.fn().mockResolvedValue({ granted: true }),
      startCallService: vi.fn().mockResolvedValue(undefined),
      stopCallService: vi.fn().mockResolvedValue(undefined),
      setSpeakerphone: vi.fn().mockResolvedValue({ enabled: true, speakerOn: true }),
      syncReachOutConfig: vi.fn().mockResolvedValue(undefined),
      triggerReachOutCheck: vi.fn().mockResolvedValue(undefined),
      sendTestNotification: vi.fn().mockResolvedValue({ sent: true }),
      consumeLaunchCharacter: vi.fn().mockResolvedValue({ characterId: "mano" }),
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
    expect(await ensureNotificationPermission()).toBe(true);
    await startNativeCallService("灯织", "video");
    expect(mockBridge.startCallService).toHaveBeenCalledWith({
      characterName: "灯织",
      mode: "video",
    });
    expect(await setNativeSpeakerphone(true)).toBe(true);
    expect(mockBridge.setSpeakerphone).toHaveBeenCalledWith({ enabled: true });
    await stopNativeCallService();
    expect(mockBridge.stopCallService).toHaveBeenCalledTimes(1);

    await syncNativeReachOutConfig({
      serverUrl: "http://192.168.0.106:3000",
      token: "secret",
      enabled: true,
      characters: { mano: { name: "櫻木真乃", avatarUrl: "http://192.168.0.106:3000/a.png" } },
      seedNotified: { mano: "2026-11-27T05:00:00Z" },
    });
    expect(mockBridge.syncReachOutConfig).toHaveBeenCalledWith({
      serverUrl: "http://192.168.0.106:3000",
      token: "secret",
      enabled: true,
      charactersJson: JSON.stringify({
        mano: { name: "櫻木真乃", avatarUrl: "http://192.168.0.106:3000/a.png" },
      }),
      seedNotifiedJson: JSON.stringify({ mano: "2026-11-27T05:00:00Z" }),
    });

    await triggerNativeReachOutCheck();
    expect(mockBridge.triggerReachOutCheck).toHaveBeenCalledTimes(1);

    expect(
      await sendNativeTestNotification({
        characterId: "mano",
        characterName: "櫻木真乃",
        messageText: "测试消息",
      }),
    ).toBe(true);
    expect(await consumeNativeLaunchCharacter()).toBe("mano");
  });
});
