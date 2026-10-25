"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { sayText } from "@/lib/outing";

/**
 * 她在约会和偶遇里的话，用她的声音一句一句自动播（GLOSSARY.md「约会」）。
 *
 * 浏览器默认会拦「没点过就自动出声」，所以这里走 WebAudio：页面上一有触摸或点击就把 AudioContext
 * 解锁，之后每段话取回音频、解码、排队按顺序播。这样手机上（Safari 尤其）也能出声。
 * 没配语音合成（409）、太频繁（429）、解码失败时安静跳过——约会照常，只是这段没声音。
 */


export function useHerVoice(characterId: string | null, enabled: boolean) {
  const context = useRef<AudioContext | null>(null);
  const gain = useRef<GainNode | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const queue = useRef<string[]>([]);
  const playing = useRef(false);
  const alive = useRef(true);

  // 第一次触摸/点击就把声音解锁：手机上不许「没交互就播」。
  useEffect(() => {
    if (!enabled) return;
    const unlock = () => {
      const ctx = context.current ?? new AudioContext();
      context.current = ctx;
      if (ctx.state === "suspended") void ctx.resume();
      gain.current ??= ctx.createGain();
      gain.current.connect(ctx.destination);
      // 放一段静音把通道真的打开：手机（iOS 尤其）只认这一下。
      try {
        const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
        const source = ctx.createBufferSource();
        source.buffer = silent;
        source.connect(ctx.destination);
        source.start(0);
      } catch {
        // 打不开就算了，后面真播的时候再试一次。
      }
    };
    const options = { passive: true } as AddEventListenerOptions;
    document.addEventListener("pointerdown", unlock, options);
    document.addEventListener("keydown", unlock, options);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [enabled]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      queue.current = [];
      const ctx = context.current;
      context.current = null;
      gain.current = null;
      void ctx?.close();
    };
  }, []);

  const playNext = useCallback(async () => {
    if (playing.current) return;
    playing.current = true;
    try {
      while (alive.current && queue.current.length > 0) {
        const base64 = queue.current.shift();
        if (!base64) continue;
        const ctx = context.current;
        if (!ctx || !gain.current) continue;
        try {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const buffer = await ctx.decodeAudioData(bytes.buffer);
          if (!alive.current) return;
          await new Promise<void>((resolve) => {
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(gain.current as GainNode);
            source.onended = () => {
              setSpeaking(false);
              resolve();
            };
            setSpeaking(true);
            source.start();
            // 万一 onended 没来（切后台等），按音频长度兜底。
            setTimeout(resolve, Math.max(1000, buffer.duration * 1000 + 500));
          });
        } catch (e) {
        }
      }
    } finally {
      playing.current = false;
    }
  }, []);

  const speak = useCallback(
    async (text: string) => {
      if (!enabled || !characterId || !text.trim()) return;
      try {
        const blob = await sayText(characterId, text.trim());
        if (!alive.current) return;
        if (!context.current) {
          // 还没解锁过（进来没点过任何东西）：先建好，用一次静音播放把它打开。
          const ctx = new AudioContext();
          context.current = ctx;
          gain.current ??= ctx.createGain();
          gain.current.connect(ctx.destination);
          void ctx.resume();
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        queue.current.push(btoa(binary));
        void playNext();
      } catch (e) {
      }
    },
    [characterId, enabled, playNext],
  );

  return { speak, speaking };
}
