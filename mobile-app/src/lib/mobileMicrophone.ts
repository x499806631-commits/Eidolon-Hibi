// Lightweight getUserMedia microphone manager handed to Pipecat's SmallWebRTCTransport.
// Avoids Daily's CDN bundle and holds a cloned muted track briefly on hangup so mobile OS
// call-audio teardown does not cut off the hangup sound effect.

export class MicUnavailable extends Error {
  constructor(message = "无法打开麦克风，请检查麦克风权限") {
    super(message);
    this.name = "MicUnavailable";
  }
}

const PROCESSING: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const RELEASE_AFTER_MS = 1800;

export class MobileMicrophone {
  onLost: (() => void) | null = null;
  private disconnected = false;
  private hold: MediaStreamTrack | undefined;

  private constructor(private readonly stream: MediaStream) {
    const primary = stream.getAudioTracks()[0];
    this.hold = primary?.clone();
    if (this.hold) this.hold.enabled = false;
    primary?.addEventListener("ended", this.handleEnded);
  }

  static async open(): Promise<MobileMicrophone> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new MicUnavailable("当前环境不支持麦克风通话");
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: PROCESSING, video: false });
      return new MobileMicrophone(stream);
    } catch (e) {
      const name = (e as DOMException | undefined)?.name;
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        throw new MicUnavailable("麦克风权限未开启，请在系统设置里允许「SC Line」使用麦克风");
      }
      throw new MicUnavailable("无法打开麦克风，请确认没有被其他通话占用");
    }
  }

  private get track(): MediaStreamTrack | undefined {
    return this.stream.getAudioTracks()[0];
  }

  private readonly handleEnded = () => {
    if (!this.disconnected) this.onLost?.();
  };

  setClientOptions(): void {}
  get supportsScreenShare(): boolean {
    return false;
  }
  async initialize(): Promise<void> {}
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {
    this.disconnected = true;
    this.track?.removeEventListener("ended", this.handleEnded);
    this.stream.getTracks().forEach((t) => t.stop());
    const hold = this.hold;
    this.hold = undefined;
    setTimeout(() => hold?.stop(), RELEASE_AFTER_MS);
  }
  tracks() {
    return { local: { audio: this.track } };
  }
  get isMicEnabled(): boolean {
    return this.track?.enabled ?? false;
  }
  enableMic(enable: boolean): void {
    if (this.track) this.track.enabled = enable;
  }
  get isCamEnabled(): boolean {
    return false;
  }
  enableCam(): void {}
  get isSharingScreen(): boolean {
    return false;
  }
  enableScreenShare(): void {}
  async getAllMics(): Promise<MediaDeviceInfo[]> {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "audioinput");
  }
  async getAllCams(): Promise<MediaDeviceInfo[]> {
    return [];
  }
  async getAllSpeakers(): Promise<MediaDeviceInfo[]> {
    return [];
  }
  updateMic(): void {}
  updateCam(): void {}
  updateSpeaker(): void {}
  get selectedMic(): Record<string, never> {
    return {};
  }
  get selectedCam(): Record<string, never> {
    return {};
  }
  get selectedSpeaker(): Record<string, never> {
    return {};
  }
}
