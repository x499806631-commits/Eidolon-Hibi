import { useEffect, useRef, useState } from "react";

import type { Outfit } from "@/lib/mobileApi";
import type { StandDirection } from "@/lib/standAnimations";
import { isPestering, type TouchPart } from "@/lib/standTouch";

import { loadSpineRuntime } from "./spineRuntime";
import { StandEngine, type Framing } from "./StandEngine";

type Props = {
  outfits: readonly Outfit[];
  framing: Framing;
  isPaused: boolean;
  direction: StandDirection;
  isReducedMotion: boolean;
  onPhaseChange?: (phase: "loading" | "shown" | "failed") => void;
  onTouch?: (part: TouchPart, pestered: boolean) => void;
};

export function Stand({
  outfits,
  framing,
  isPaused,
  direction,
  isReducedMotion,
  onPhaseChange,
  onTouch,
}: Props) {
  const taps = useRef<number[]>([]);
  const wanted = JSON.stringify(outfits.map(({ id, url }) => ({ id, url })));
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<StandEngine | null>(null);
  const [ready, setReady] = useState<StandEngine | null>(null);
  const [phase, setPhase] = useState<"loading" | "shown" | "failed">("loading");

  const current = useRef({ framing, isPaused, direction, isReducedMotion });
  const phaseCb = useRef(onPhaseChange);
  useEffect(() => {
    phaseCb.current = onPhaseChange;
  });

  useEffect(() => {
    phaseCb.current?.(phase);
  }, [phase]);

  useEffect(() => {
    current.current.framing = framing;
    if (engine.current) engine.current.framing = framing;
  }, [framing]);

  useEffect(() => {
    current.current.isPaused = isPaused;
    engine.current?.setPaused(isPaused);
  }, [isPaused]);

  useEffect(() => {
    current.current.direction = direction;
    current.current.isReducedMotion = isReducedMotion;
    engine.current?.direct(direction, isReducedMotion);
  }, [direction, isReducedMotion]);

  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let cancelled = false;
    let created: StandEngine | null = null;
    loadSpineRuntime()
      .then((spine) => {
        if (cancelled) return;
        created = new StandEngine(target, spine, current.current.framing);
        created.setPaused(current.current.isPaused);
        created.direct(current.current.direction, current.current.isReducedMotion);
        engine.current = created;
        setReady(created);
      })
      .catch(() => {
        if (!cancelled) setPhase("failed");
      });
    return () => {
      cancelled = true;
      created?.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setPhase("loading");
    const tryFrom = async (queue: Outfit[]): Promise<void> => {
      const [outfit, ...rest] = queue;
      if (!outfit) {
        if (!cancelled) setPhase("failed");
        return;
      }
      try {
        await ready.load(outfit);
        if (!cancelled) setPhase("shown");
      } catch {
        if (cancelled) return;
        return tryFrom(rest);
      }
    };
    void tryFrom(JSON.parse(wanted) as Outfit[]);
    return () => {
      cancelled = true;
    };
  }, [ready, wanted]);

  if (phase === "failed") return null;
  const shown = phase === "shown";

  return (
    <canvas
      ref={canvas}
      aria-hidden
      onPointerDown={(e) => {
        if (!shown) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const part = engine.current?.touchedAt(e.clientX - rect.left, e.clientY - rect.top) ?? null;
        if (!part) return;
        const now = Date.now();
        taps.current = [...taps.current.filter((t) => now - t < 10_000), now];
        const pestered = isPestering(taps.current, now);
        if (pestered) taps.current = [];
        engine.current?.react(part, pestered);
        onTouch?.(part, pestered);
      }}
      className={`block size-full touch-manipulation transition-all duration-300 ${
        shown ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
      }`}
    />
  );
}
