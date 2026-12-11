import { useEffect, useRef } from "react";
import { isVideo } from "../../lib/social";
import { useT } from "../../i18n";

export type ViewerItem = { key: string; url: string | null; mime: string };

/** Full-size viewer for a post's images and videos: a modal dialog with the file at its real
 *  proportions, previous / next, and Escape or the close button to leave. Videos play with sound. */
export default function MediaViewer({
  items,
  index,
  onIndex,
  onClose,
}: {
  items: ViewerItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const c = useT().content;
  const ref = useRef<HTMLDialogElement>(null);
  const item = items[index];
  const last = items.length - 1;

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const go = (step: number) => {
    const next = index + step;
    if (next >= 0 && next <= last) onIndex(next);
  };

  if (!item) return null;
  return (
    <dialog
      ref={ref}
      className="media-viewer"
      aria-label={c.viewerTitle(index + 1, items.length)}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLVideoElement) return; // arrows seek inside the video
        if (e.key === "ArrowLeft") go(-1);
        if (e.key === "ArrowRight") go(1);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="media-viewer-bar">
        <span className="media-viewer-count">{c.counter(index + 1, items.length)}</span>
        <button type="button" className="media-viewer-close" onClick={() => ref.current?.close()} aria-label={c.closeViewer}>
          ✕
        </button>
      </div>
      <div className="media-viewer-stage">
        {item.url ? (
          isVideo(item.mime) ? (
            <video key={item.key} src={item.url} controls autoPlay playsInline />
          ) : (
            <img key={item.key} src={item.url} alt="" />
          )
        ) : null}
      </div>
      {items.length > 1 && (
        <div className="media-viewer-nav">
          <button type="button" className="media-move" onClick={() => go(-1)} disabled={index === 0} aria-label={c.previousMedia}>
            ←
          </button>
          <button type="button" className="media-move" onClick={() => go(1)} disabled={index === last} aria-label={c.nextMedia}>
            →
          </button>
        </div>
      )}
    </dialog>
  );
}
