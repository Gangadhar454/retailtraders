"use client";

import { useEffect, useMemo, useRef, useState } from "react";

interface AvatarCropModalProps {
  file: File | null;
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => Promise<void> | void;
}

const VIEWPORT_SIZE = 260;
const OUTPUT_SIZE = 512;

export function AvatarCropModal({
  file,
  title = "Adjust Profile Photo",
  onCancel,
  onConfirm,
}: AvatarCropModalProps) {
  if (!file) return null;
  return (
    <AvatarCropModalInner
      key={`${file.name}-${file.size}-${file.lastModified}`}
      file={file}
      title={title}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

function AvatarCropModalInner({
  file,
  title,
  onCancel,
  onConfirm,
}: {
  file: File;
  title: string;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => Promise<void> | void;
}) {
  const imageUrl = useMemo(() => URL.createObjectURL(file), [file]);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);

  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null,
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const baseScale = naturalSize
    ? Math.max(VIEWPORT_SIZE / naturalSize.w, VIEWPORT_SIZE / naturalSize.h)
    : 1;
  const effectiveScale = baseScale * zoom;

  function clampOffset(nx: number, ny: number, nextZoom = zoom) {
    if (!naturalSize) return { x: nx, y: ny };
    const scale = Math.max(
      VIEWPORT_SIZE / naturalSize.w,
      VIEWPORT_SIZE / naturalSize.h,
    ) * nextZoom;
    const drawnW = naturalSize.w * scale;
    const drawnH = naturalSize.h * scale;
    const maxX = Math.max(0, (drawnW - VIEWPORT_SIZE) / 2);
    const maxY = Math.max(0, (drawnH - VIEWPORT_SIZE) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, nx)),
      y: Math.min(maxY, Math.max(-maxY, ny)),
    };
  }

  async function handleSave() {
    if (!imgRef.current || !naturalSize || saving) return;
    setSaving(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const ratio = OUTPUT_SIZE / VIEWPORT_SIZE;
      const drawnW = naturalSize.w * effectiveScale * ratio;
      const drawnH = naturalSize.h * effectiveScale * ratio;
      const dx = (OUTPUT_SIZE - drawnW) / 2 + offset.x * ratio;
      const dy = (OUTPUT_SIZE - drawnH) / 2 + offset.y * ratio;

      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
      ctx.drawImage(imgRef.current, dx, dy, drawnW, drawnH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9),
      );
      if (!blob) return;
      const baseName = file?.name.replace(/\.[^.]+$/, "") || "avatar";
      const croppedFile = new File([blob], `${baseName}.jpg`, {
        type: "image/jpeg",
      });
      await onConfirm(croppedFile);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3">
          <h3 className="text-[15px] font-bold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-surface-sunken hover:text-foreground cursor-pointer"
          >
            ✕
          </button>
        </div>

        <p className="mb-3 text-[12px] text-muted">
          Drag to reposition and use the slider to zoom.
        </p>

        {/* Circular Crop Viewport */}
        <div className="mx-auto flex justify-center">
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
              dragStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                ox: offset.x,
                oy: offset.y,
              };
            }}
            onPointerMove={(e) => {
              if (!dragging || !dragStartRef.current) return;
              const dx = e.clientX - dragStartRef.current.x;
              const dy = e.clientY - dragStartRef.current.y;
              setOffset(
                clampOffset(
                  dragStartRef.current.ox + dx,
                  dragStartRef.current.oy + dy,
                ),
              );
            }}
            onPointerUp={() => {
              setDragging(false);
              dragStartRef.current = null;
            }}
            style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
            className="relative select-none overflow-hidden rounded-2xl bg-black touch-none cursor-grab active:cursor-grabbing"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={imageUrl}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                setNaturalSize({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                });
              }}
              style={{
                width: naturalSize ? naturalSize.w * effectiveScale : "100%",
                height: naturalSize ? naturalSize.h * effectiveScale : "100%",
                left: "50%",
                top: "50%",
                transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
              }}
              className="pointer-events-none absolute max-w-none"
            />
            {/* Circular Darkened Mask Overlay */}
            <div
              className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/85"
              style={{
                boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
              }}
            />
          </div>
        </div>

        {/* Zoom Slider */}
        <div className="mt-4 flex items-center gap-3">
          <span className="text-[11px] font-semibold text-muted">Zoom</span>
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => {
              const nextZoom = Number(e.target.value);
              setZoom(nextZoom);
              setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
            }}
            className="flex-1 accent-brand cursor-pointer"
          />
          <span className="w-9 text-right font-mono text-[11px] text-muted">
            {zoom.toFixed(1)}x
          </span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-xl border border-line px-4 py-2 text-[12.5px] font-semibold text-ink-soft hover:bg-surface-alt cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || !naturalSize}
            className="rounded-xl bg-brand px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
          >
            {saving ? "Saving..." : "Save Photo"}
          </button>
        </div>
      </div>
    </div>
  );
}
