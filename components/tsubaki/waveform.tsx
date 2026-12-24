// The agent's voice as a line, shown in the soundbars' slot while it speaks.
// Drawn straight to the SVG path each frame, so speech never re-renders React.

import { useEffect, useRef } from "react";
import type { ReadBands } from "@/lib/realtime/spectrum";
import { WAVE_BANDS, approximateBands, easeBands, wavePath } from "@/lib/realtime/waveform";
import { useMediaQuery } from "@/hooks/use-media-query";

const WIDTH = 212;
const HEIGHT = 28;

export function Waveform({
  readOutputBands,
  getOutputVolume,
}: {
  readOutputBands: ReadBands;
  /** Drives an approximate wave when the engine can't report bands. */
  getOutputVolume: () => number;
}) {
  const pathRef = useRef<SVGPathElement>(null);
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Read through a ref: engines hand out new getters mid-reply, and restarting
  // the loop for one would drop the wave to flat.
  const sourceRef = useRef({ readOutputBands, getOutputVolume });
  sourceRef.current = { readOutputBands, getOutputVolume };

  useEffect(() => {
    const target = new Float32Array(WAVE_BANDS);
    const shown = new Float32Array(WAVE_BANDS);
    let last = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      const dt = Math.max(0, now - last) / 1000;
      last = now;
      const time = now / 1000;
      const source = sourceRef.current;
      if (!source.readOutputBands(target)) {
        approximateBands(source.getOutputVolume(), time, target);
      }
      easeBands(shown, target, dt);
      // Reduced motion: the height still follows the voice, the wave doesn't travel.
      pathRef.current?.setAttribute("d", wavePath(shown, still ? 0 : time, WIDTH, HEIGHT));
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [still]);

  return (
    <svg className="tb-wave" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <path ref={pathRef} d={`M0 ${HEIGHT / 2}L${WIDTH} ${HEIGHT / 2}`} />
    </svg>
  );
}
