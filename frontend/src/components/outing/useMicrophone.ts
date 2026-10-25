"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { listenAudio } from "@/lib/speech";

/** 一段声音够大就算「在说话」，安静这么久就算「这句说完了」。 */
const START_LEVEL = 0.02;
const END_SILENCE_MS = 700;
const MIN_UTTERANCE_MS = 400;
const MAX_UTTERANCE_MS = 20000;
const STEP_MS = 100;

/**
 * 约会和偶遇里的麦克风，全程听着（GLOSSARY.md「约会」）：不给按钮，开了就一直录，
 * 你自己停顿一下它就当这一句说完了，自动把这一句交给后端识别、当回合发出去。
 *
 * 录成 16 kHz、单声道、16 位小端 PCM，和后端识别服务要的格式一致；每句话一次 `listenAudio`。
 * 没麦克风权限、后端没配识别，都只让这块安静下来，约会照常。
 */
export function useMicrophone({
  enabled,
  onHeard,
  paused = false,
}: {
  enabled: boolean;
  onHeard: (text: string) => void;
  /** 她正在出声：麦克风收到的东西直接丢掉，不等于你说的。 */
  paused?: boolean;
}) {
  const [isListening, setListening] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const context = useRef<AudioContext | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const processor = useRef<ScriptProcessorNode | null>(null);
  const source = useRef<MediaStreamAudioSourceNode | null>(null);
  const chunks = useRef<Uint8Array[]>([]);
  const rate = useRef(16000);
  const voiced = useRef(0);
  const quiet = useRef(0);
  const speaking = useRef(false);
  const sending = useRef(false);
  const alive = useRef(true);
  const muted = useRef(false);
  muted.current = paused;

  const flush = useCallback(async () => {
    if (sending.current || chunks.current.length === 0) return;
    const blob = new Blob(chunks.current as BlobPart[], { type: "audio/pcm" });
    const lasted = chunks.current.length * STEP_MS;
    chunks.current = [];
    voiced.current = 0;
    quiet.current = 0;
    speaking.current = false;
    if (lasted < MIN_UTTERANCE_MS) return;
    sending.current = true;
    try {
      const text = await listenAudio(blob, rate.current);
      if (!alive.current) return;
      if (text.trim()) {
        setFailure(null);
        onHeard(text.trim());
      }
    } catch {
      if (alive.current) setFailure("没听清，再说一次");
    } finally {
      sending.current = false;
    }
  }, [onHeard]);

  const stop = useCallback(() => {
    processor.current?.disconnect();
    source.current?.disconnect();
    stream.current?.getTracks().forEach((track) => track.stop());
    void context.current?.close();
    processor.current = null;
    source.current = null;
    stream.current = null;
    context.current = null;
    chunks.current = [];
    setListening(false);
  }, []);

  const start = useCallback(async () => {
    if (!enabled || context.current) return;
    setFailure(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext({ sampleRate: 16000 });
      rate.current = ctx.sampleRate;
      const mic = ctx.createMediaStreamSource(media);
      const node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (event) => {
        if (muted.current) {
          chunks.current = [];
          speaking.current = false;
          voiced.current = 0;
          quiet.current = 0;
          return;
        }
        const input = event.inputBuffer.getChannelData(0);
        let loudest = 0;
        const pcm = new Int16Array(input.length);
        for (let i = 0; i < input.length; i += 1) {
          const value = Math.max(-1, Math.min(1, input[i]));
          loudest = Math.max(loudest, Math.abs(value));
          pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
        }
        const heard = loudest > START_LEVEL;
        if (heard) {
          speaking.current = true;
          quiet.current = 0;
          chunks.current.push(new Uint8Array(pcm.buffer));
          voiced.current += STEP_MS;
          if (voiced.current >= MAX_UTTERANCE_MS) void flush();
          return;
        }
        if (!speaking.current) return;
        // 安静下来：这一句还没说完就把它留着，够久就把这句交出去。
        chunks.current.push(new Uint8Array(pcm.buffer));
        quiet.current += STEP_MS;
        if (quiet.current >= END_SILENCE_MS) void flush();
      };
      mic.connect(node);
      node.connect(ctx.destination);
      context.current = ctx;
      stream.current = media;
      source.current = mic;
      processor.current = node;
      setListening(true);
    } catch {
      setFailure("拿不到麦克风");
    }
  }, [enabled, flush]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop();
    };
  }, [stop]);

  return { isListening, failure, start, stop };
}
