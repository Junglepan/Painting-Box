import { useCallback, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { makeSvgResponsive } from "@/lib/watermark/svg/shared";
import { scopeSvgIds, waitForSvgResources } from "./inline-svg-resources";

type SvgFrame = { id: string; markup: string };
type Frames = { shown: SvgFrame | null; pending: SvgFrame | null; error: string | null };

export function InlineSvgPreview({ svg, className }: { svg: string | null; className?: string }) {
  const instance = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const revision = useRef(0);
  const [frames, setFrames] = useState<Frames>({ shown: null, pending: null, error: null });

  useEffect(() => {
    if (!svg) {
      setFrames({ shown: null, pending: null, error: null });
      return;
    }
    const id = `preview-${instance}-${++revision.current}`;
    const pending = { id, markup: makeSvgResponsive(scopeSvgIds(svg, id)) };
    setFrames((current) => ({ ...current, pending, error: null }));
  }, [svg, instance]);

  const ready = useCallback((frame: SvgFrame) => {
    setFrames((current) => current.pending?.id === frame.id
      ? { shown: frame, pending: null, error: null }
      : current);
  }, []);
  const failed = useCallback((frame: SvgFrame) => {
    setFrames((current) => current.pending?.id === frame.id
      ? { ...current, pending: null, error: "预览加载失败" }
      : current);
  }, []);

  return (
    <div className={cn("relative [font-synthesis:none]", className)} aria-busy={Boolean(frames.pending)}>
      {[frames.shown, frames.pending].filter((frame): frame is SvgFrame => frame !== null).map((frame) => (
        <SvgLayer key={frame.id} frame={frame} pending={frame === frames.pending} onReady={ready} onError={failed} />
      ))}
      {frames.error ? <span role="alert" className="absolute inset-x-0 bottom-0 text-center text-[11px] text-destructive/80">{frames.error}</span> : null}
    </div>
  );
}

function SvgLayer({ frame, pending, onReady, onError }: {
  frame: SvgFrame;
  pending: boolean;
  onReady: (frame: SvgFrame) => void;
  onError: (frame: SvgFrame) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pending || !ref.current) return;
    const controller = new AbortController();
    let animationFrame = 0;
    void waitForSvgResources(ref.current, controller.signal).then(() => {
      if (controller.signal.aborted) return;
      animationFrame = requestAnimationFrame(() => {
        if (!controller.signal.aborted) onReady(frame);
      });
    }).catch(() => {
      if (!controller.signal.aborted) onError(frame);
    });
    return () => {
      controller.abort();
      cancelAnimationFrame(animationFrame);
    };
  }, [frame, pending, onReady, onError]);

  return <div ref={ref} aria-hidden="true" className={cn("absolute inset-0", pending && "invisible")} dangerouslySetInnerHTML={{ __html: frame.markup }} />;
}
