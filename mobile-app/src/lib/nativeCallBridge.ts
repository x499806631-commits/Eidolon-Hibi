// Abstraction over the Capacitor Android native CallBridge plugin.
// Uses @capacitor/core registerPlugin on native platforms and degrades safely to
// no-ops in plain browser / Vitest environments.

import { Capacitor, registerPlugin } from "@capacitor/core";

export type CallBridgeMode = "voice" | "video";

export type ReachOutCharacterMeta = {
  name: string;
  avatarUrl?: string | null;
};

export type ReachOutSyncOptions = {
  serverUrl: string;
  token: string;
  enabled: boolean;
  characters?: Record<string, ReachOutCharacterMeta>;
  seedNotified?: Record<string, string>;
};

export type TestNotificationOptions = {
  characterId?: string;
  characterName: string;
  messageText: string;
  avatarUrl?: string | null;
};

export type NativeCallBridgePlugin = {
  ensureAudioPermission?: () => Promise<{ granted: boolean }>;
  ensureCameraPermission?: () => Promise<{ granted: boolean }>;
  ensureNotificationPermission?: () => Promise<{ granted: boolean }>;
  startCallService?: (options: {
    characterName: string;
    mode: CallBridgeMode;
    speakerOn?: boolean;
  }) => Promise<void>;
  stopCallService?: () => Promise<void>;
  setSpeakerphone?: (options: { enabled: boolean }) => Promise<{ enabled?: boolean; speakerOn?: boolean }>;
  syncReachOutConfig?: (options: {
    serverUrl: string;
    token: string;
    enabled: boolean;
    charactersJson?: string;
    seedNotifiedJson?: string;
  }) => Promise<void>;
  triggerReachOutCheck?: () => Promise<void>;
  sendTestNotification?: (options: TestNotificationOptions) => Promise<{ sent: boolean }>;
  consumeLaunchCharacter?: () => Promise<{ characterId: string | null }>;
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
  const cap = (window as CapacitorWindow).Capacitor;
  let isNative = false;
  try {
    isNative = Boolean(cap?.isNativePlatform?.() || Capacitor.isNativePlatform());
  } catch {
    isNative = false;
  }
  if (!isNative) return null;
  if (cap?.Plugins?.CallBridge) return cap.Plugins.CallBridge;
  return registeredPlugin;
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

export async function ensureNotificationPermission(): Promise<boolean> {
  const native = plugin();
  if (!native?.ensureNotificationPermission) return true;
  try {
    const res = await native.ensureNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function startNativeCallService(
  characterName: string,
  mode: CallBridgeMode,
  speakerOn?: boolean,
): Promise<void> {
  const native = plugin();
  if (!native?.startCallService) return;
  try {
    await native.startCallService({
      characterName,
      mode,
      ...(typeof speakerOn === "boolean" ? { speakerOn } : {}),
    });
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

export async function syncNativeReachOutConfig(options: ReachOutSyncOptions): Promise<void> {
  const native = plugin();
  if (!native?.syncReachOutConfig) return;
  try {
    await native.syncReachOutConfig({
      serverUrl: options.serverUrl,
      token: options.token,
      enabled: options.enabled,
      charactersJson: options.characters ? JSON.stringify(options.characters) : undefined,
      seedNotifiedJson: options.seedNotified ? JSON.stringify(options.seedNotified) : undefined,
    });
  } catch {
    // Ignore native storage errors outside Android.
  }
}

export async function triggerNativeReachOutCheck(): Promise<void> {
  const native = plugin();
  if (!native?.triggerReachOutCheck) return;
  try {
    await native.triggerReachOutCheck();
  } catch {
    // Ignore trigger failures.
  }
}

export async function sendNativeTestNotification(
  options: TestNotificationOptions,
): Promise<boolean> {
  const native = plugin();
  if (!native?.sendTestNotification) return false;
  try {
    const res = await native.sendTestNotification(options);
    return Boolean(res?.sent);
  } catch {
    return false;
  }
}

export async function consumeNativeLaunchCharacter(): Promise<string | null> {
  const native = plugin();
  if (!native?.consumeLaunchCharacter) return null;
  try {
    const res = await native.consumeLaunchCharacter();
    return typeof res?.characterId === "string" && res.characterId.trim()
      ? res.characterId.trim()
      : null;
  } catch {
    return null;
  }
}
