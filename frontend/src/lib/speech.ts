import { api, json } from "@/lib/api";

/** 这个部署能不能听、能不能说（GLOSSARY.md「约会」）：约会和偶遇据此决定用哪一套界面。 */
export type SpeechCapabilities = { tts: boolean; stt: boolean };

export async function getSpeech(): Promise<SpeechCapabilities> {
  return json(await api("/api/speech"));
}

/** 把一段麦克风录音（16 kHz、单声道、16 位 PCM）交给后端的识别：识别成的那句话。 */
export async function listenAudio(pcm: Blob, rate: number): Promise<string> {
  const response = await api(`/api/voice/listen?rate=${Math.round(rate)}`, {
    method: "POST",
    headers: { "content-type": "audio/pcm" },
    body: pcm,
  });
  if (!response.ok) throw new Error(`listen ${response.status}`);
  return ((await response.json()) as { text: string }).text;
}
