// Abstraction over the Capacitor Android native CallBridge plugin.
// Uses @capacitor/core registerPlugin on native platforms and degrades safely to
// no-ops in plain browser / Vitest environments.

import { Capacitor, registerPlugin } from "@capacitor/core";

export type CallBridgeMode = "voice" | "video";

export type NativeCallBridgePlugin = {
  ensureAudioPermission?: () => Promise<{ granted: boolean }>;
  ensureCameraPermission?: () => Promise<{ granted: boolean }>;
  startCallService?: (options: { characterName: string; mode: CallBridgeMode }) => Promise<void>;
  stopCallService?: () => Promise<void>;
  setSpeakerphone?: (options: { enabled: boolean }) => Promise<{ enabled?: boolean; speakerOn?: boolean }>;
};

type CapacitorWindow = Window & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      CallBridge?: NativeCallBridgePlugin;
    };
  };
};

const registeredPlugin = registerPlugin<NativeCallBridgePlugin>("CallBridge");

function plugin(): NativeCallBridgePlugin | null {
  if (typeof window === "undefined") return null;
  const legacy = (window as CapacitorWindow).Capacitor?.Plugins?.CallBridge;
  if (legacy) return legacy;
  try {
    if (Capacitor.isNativePlatform()) {
      return registeredPlugin;
    }
  } catch {
    // Ignore outside browser/native environments
  }
  return null;
}

export function isNativeCallBridgeAvailable(): boolean {
  return plugin() !== null;
}

export async function ensureAudioPermission(): Promise<boolean> {
  const native = plugin();
  if (!native?.ensureAudioPermission) return true;
  try {
    const res = await native.ensureAudioPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function ensureCameraPermission(): Promise<boolean> {
  const native = plugin();
  if (!native?.ensureCameraPermission) return true;
  try {
    const res = await native.ensureCameraPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function startNativeCallService(
  characterName: string,
  mode: CallBridgeMode,
): Promise<void> {
  const native = plugin();
  if (!native?.startCallService) return;
  try {
    await native.startCallService({ characterName, mode });
  } catch {
    // Do not block the call if notification channel is muted by user.
  }
}

export async function stopNativeCallService(): Promise<void> {
  const native = plugin();
  if (!native?.stopCallService) return;
  try {
    await native.stopCallService();
  } catch {
    // Ignore teardown failures.
  }
}

export async function setNativeSpeakerphone(enabled: boolean): Promise<boolean> {
  const native = plugin();
  if (!native?.setSpeakerphone) return enabled;
  try {
    const res = await native.setSpeakerphone({ enabled });
    if (typeof res?.enabled === "boolean") return res.enabled;
    if (typeof res?.speakerOn === "boolean") return res.speakerOn;
    return enabled;
  } catch {
    return enabled;
  }
}
