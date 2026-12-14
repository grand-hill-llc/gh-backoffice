// Small JPEG of a post's cover, made in the browser (an image, or a video's first frame).
// It stays in storage after the post is published and its media deleted (migration 0025).

export const THUMB_MAX = 480; // px on the long side
const THUMB_QUALITY = 0.8;

/** Size that fits `max` on the long side, never larger than the original. */
export function thumbSize(w: number, h: number, max = THUMB_MAX): { w: number; h: number } {
  if (!w || !h) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function thumbPathFor(postId: string): string {
  return `${postId}/thumb-${crypto.randomUUID()}.jpg`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image"));
    img.src = url;
  });
}

function loadVideoFrame(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const timer = window.setTimeout(() => reject(new Error("video_timeout")), 20000);
    v.onloadeddata = () => {
      v.currentTime = Math.min(0.1, (v.duration || 1) / 2);
    };
    v.onseeked = () => {
      window.clearTimeout(timer);
      resolve(v);
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("video"));
    };
    v.src = url;
  });
}

/** JPEG thumbnail of the file at `url` (object URL or signed URL), or null if the browser can't read it. */
export async function makeThumbnail(url: string, mime: string): Promise<Blob | null> {
  try {
    const source = mime.startsWith("video/") ? await loadVideoFrame(url) : await loadImage(url);
    const w0 = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const h0 = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    const { w, h } = thumbSize(w0, h0);
    if (!w) return null;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, w, h);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", THUMB_QUALITY));
  } catch {
    return null;
  }
}
