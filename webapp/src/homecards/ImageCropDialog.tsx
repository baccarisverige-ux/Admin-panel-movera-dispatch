import { useEffect, useRef, useState, type PointerEvent } from "react";
import { checkUpload, cropRect, IMAGE_OUT, type Crop } from "./model.ts";
import type { Labels } from "./labels.ts";

/**
 * Fixed card-shape crop (contract.json#homeCards.image: 3:4, out 456x608 webp). Drag + zoom inside the frame; the
 * frame never changes shape. "Use it" returns the cropped picture (the server re-encodes it again). Owned by Home
 * cards; PROMOTIONS reuses it.
 */
export function ImageCropDialog({ file, t, onCancel, onUse, onPreview }: { file: File; t: Labels; onCancel: () => void; onUse: (picture: Blob) => void; onPreview?: (url: string) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, dx: 0, dy: 0 });
  const [error] = useState(() => checkUpload(file));
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const W = 180;
  const H = W / IMAGE_OUT.aspect;

  useEffect(() => {
    if (error) return;
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, error]);

  useEffect(() => {
    const c = canvas.current;
    if (!img || !c) return;
    const r = cropRect({ width: img.naturalWidth, height: img.naturalHeight }, crop);
    c.getContext("2d")?.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, c.width, c.height);
    onPreview?.(c.toDataURL("image/webp"));
  }, [img, crop, onPreview]);

  const down = (e: PointerEvent) => { drag.current = { x: e.clientX, y: e.clientY, dx: crop.dx, dy: crop.dy }; (e.target as Element).setPointerCapture?.(e.pointerId); };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setCrop((c) => ({ ...c, dx: Math.max(-1, Math.min(1, d.dx - (e.clientX - d.x) / W)), dy: Math.max(-1, Math.min(1, d.dy - (e.clientY - d.y) / H)) }));
  };
  const use = () => canvas.current?.toBlob((b) => b && onUse(b), "image/webp", 0.85);

  return (
    <div role="group" aria-label={t.picture} style={{ border: "1px solid #E3E6EB", borderRadius: 12, padding: 16, background: "#fff" }}>
      {error ? <p role="alert" style={{ color: "#B42318" }}>{t[error as "image_bad_type" | "image_too_big"]}</p> : (
        <>
          <canvas data-testid="crop-frame" ref={canvas} width={IMAGE_OUT.width} height={IMAGE_OUT.height} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }}
            style={{ width: W, height: H, borderRadius: 12, outline: "2px solid #2563EB", cursor: "grab", touchAction: "none", display: "block" }} />
          <p style={{ color: "#5B6470", fontSize: 13 }}>{t.dragHint}</p>
          <label>{t.zoom} <input type="range" min={1} max={4} step={0.05} value={crop.zoom} onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))} /></label>
        </>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button data-command="admin.confirm.cancel" type="button" onClick={onCancel}>{t.cancel}</button>
        <button data-command="admin.ui.configEdit" type="button" disabled={!!error || !img} onClick={use}>{t.useIt}</button>
      </div>
    </div>
  );
}
