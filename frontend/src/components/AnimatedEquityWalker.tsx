"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { formatDate, formatSignedINR } from "@/lib/format";
import type { PerformancePoint } from "@/lib/types";

interface AnimatedEquityWalkerProps {
  timeline: PerformancePoint[];
  className?: string;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

const SPEEDS = [1, 2, 4, 8, 10] as const;

const VB_W = 820;
const VB_H = 380;
const PAD_L = 68;
const PAD_R = 140;
const PAD_T = 44;
const PAD_B = 56;

/**
 * Clean hand-drawn stick-figure trader matching the classic minimalist cartoon style:
 * round head with spiky hair, expressive eyebrows/eyes/mouth, thin stick torso,
 * swinging arms with small oval hands, and articulated 2-joint stick legs with oval feet.
 */
function StickFigureTrader({
  x,
  y,
  phase,
  slopeDeg,
  isLossSlope,
  isPaused,
}: {
  x: number;
  y: number;
  phase: number;
  slopeDeg: number;
  isLossSlope: boolean;
  isPaused: boolean;
}) {
  // Smooth human gait kinematics
  const p = isPaused ? 0.35 : phase;
  const frontHip = Math.sin(p) * 26;
  const frontKnee = Math.max(0, -Math.cos(p)) * 34;
  const backHip = Math.sin(p + Math.PI) * 26;
  const backKnee = Math.max(0, -Math.cos(p + Math.PI)) * 34;

  const frontShoulder = Math.sin(p + Math.PI) * 20;
  const frontElbow = 12 + Math.max(0, Math.sin(p + Math.PI)) * 16;
  const backShoulder = Math.sin(p) * 20;
  const backElbow = 12 + Math.max(0, Math.sin(p)) * 16;

  // Gentle natural vertical gait rise (double frequency)
  const bob = isPaused ? 0 : (1 - Math.cos(p * 2)) * 1.4;
  const torsoLean = Math.max(-8, Math.min(10, slopeDeg * 0.18 + (isPaused ? 0 : 2.5)));

  const strokeColor = "var(--color-foreground)";
  const backStrokeColor = "var(--color-muted)";
  const surfaceFill = "var(--color-surface)";

  return (
    <g transform={`translate(${x}, ${y - bob})`}>
      {/* Subtle contact shadow on chart line */}
      <ellipse cx="0" cy="2" rx="13" ry="3.2" fill="rgba(15, 23, 42, 0.18)" />

      {/* ── Back Leg (Articulated Thigh + Shin + Oval Foot) ── */}
      <g transform={`translate(-1, -24) rotate(${backHip})`}>
        <line x1="0" y1="0" x2="0" y2="12" stroke={backStrokeColor} strokeWidth="2" strokeLinecap="round" />
        <g transform={`translate(0, 12) rotate(${backKnee})`}>
          <line x1="0" y1="0" x2="0" y2="12" stroke={backStrokeColor} strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="3" cy="12" rx="4.2" ry="1.8" fill={surfaceFill} stroke={backStrokeColor} strokeWidth="1.7" />
        </g>
      </g>

      {/* ── Back Arm (Shoulder + Forearm + Oval Hand) ── */}
      <g transform={`translate(0, -45) rotate(${backShoulder})`}>
        <line x1="0" y1="0" x2="0" y2="10.5" stroke={backStrokeColor} strokeWidth="1.9" strokeLinecap="round" />
        <g transform={`translate(0, 10.5) rotate(${-backElbow})`}>
          <line x1="0" y1="0" x2="0" y2="10" stroke={backStrokeColor} strokeWidth="1.9" strokeLinecap="round" />
          <ellipse cx="0" cy="11.5" rx="1.7" ry="2.6" fill={surfaceFill} stroke={backStrokeColor} strokeWidth="1.5" />
        </g>
      </g>

      {/* ── Stick Torso + Head Group ── */}
      <g transform={`translate(0, -24) rotate(${torsoLean})`}>
        {/* Spine */}
        <line x1="0" y1="0" x2="0" y2="-23" stroke={strokeColor} strokeWidth="2.3" strokeLinecap="round" />

        {/* Classic Cartoon Round Head */}
        <g transform="translate(1, -37)">
          {/* Spiky hairs */}
          <path
            d="M -2 -13.5 L -4 -18.5 M 1 -14 L 2 -19.5 M 4 -13.5 L 7.5 -17.5"
            stroke={strokeColor}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Head circle */}
          <circle cx="0" cy="0" r="14" fill={surfaceFill} stroke={strokeColor} strokeWidth="2.2" />

          {/* Eyes (looking slightly right in walking direction) */}
          <ellipse cx="2.5" cy="-2" rx="1.6" ry="2.2" fill={strokeColor} />
          <ellipse cx="7.8" cy="-2" rx="1.6" ry="2.2" fill={strokeColor} />

          {isLossSlope ? (
            <>
              {/* Worried eyebrows & flat/frown mouth (like the reference cartoon) */}
              <path d="M -0.5 -5.8 L 3.8 -7.2" stroke={strokeColor} strokeWidth="1.5" strokeLinecap="round" />
              <path d="M 6.5 -7.2 L 10.5 -5.5" stroke={strokeColor} strokeWidth="1.5" strokeLinecap="round" />
              <path d="M 1 5.5 Q 5.5 3.6 9.5 5.6" fill="none" stroke={strokeColor} strokeWidth="1.7" strokeLinecap="round" />
              {/* Subtle sweat drop */}
              <path
                d="M -6.5 -5 C -8 -2, -8 0, -6.5 0 C -5 0, -5 -2, -6.5 -5 Z"
                fill="#0EA5E9"
              />
            </>
          ) : (
            <>
              {/* Happy eyebrows & smile */}
              <path d="M 0 -6.5 Q 2.5 -8.2 4.8 -6.5" fill="none" stroke={strokeColor} strokeWidth="1.4" strokeLinecap="round" />
              <path d="M 6 -6.5 Q 8 -8 10 -6.5" fill="none" stroke={strokeColor} strokeWidth="1.4" strokeLinecap="round" />
              <path d="M 1.5 4.8 Q 5.5 8.5 9.5 4.6" fill="none" stroke="var(--color-profit)" strokeWidth="1.8" strokeLinecap="round" />
            </>
          )}
        </g>
      </g>

      {/* ── Front Leg (Articulated Thigh + Shin + Oval Foot) ── */}
      <g transform={`translate(0, -24) rotate(${frontHip})`}>
        <line x1="0" y1="0" x2="0" y2="12" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
        <g transform={`translate(0, 12) rotate(${frontKnee})`}>
          <line x1="0" y1="0" x2="0" y2="12" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="3.2" cy="12" rx="4.4" ry="1.9" fill={surfaceFill} stroke={strokeColor} strokeWidth="1.8" />
        </g>
      </g>

      {/* ── Front Arm (Shoulder + Forearm + Oval Hand) ── */}
      <g transform={`translate(0, -45) rotate(${frontShoulder})`}>
        <line x1="0" y1="0" x2="0" y2="10.5" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" />
        <g transform={`translate(0, 10.5) rotate(${-frontElbow})`}>
          <line x1="0" y1="0" x2="0" y2="10" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="0" cy="11.5" rx="1.8" ry="2.7" fill={surfaceFill} stroke={strokeColor} strokeWidth="1.6" />
        </g>
      </g>
    </g>
  );
}

export function AnimatedEquityWalker({
  timeline,
  className = "",
  isFullscreen = false,
  onToggleFullscreen,
}: AnimatedEquityWalkerProps) {
  const ordered = useMemo(
    () => [...timeline].sort((a, b) => a.date.localeCompare(b.date)),
    [timeline],
  );

  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(2);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0); // 0 .. ordered.length - 1
  const lastTsRef = useRef<number | null>(null);

  const maxIdx = Math.max(0, ordered.length - 1);

  useEffect(() => {
    setProgress(0);
    setPlaying(true);
    lastTsRef.current = null;
  }, [ordered.length]);

  useEffect(() => {
    if (!playing || maxIdx <= 0) {
      lastTsRef.current = null;
      return;
    }

    let rafId = 0;
    const stepPerSec = 1.6 * speed;

    const tick = (ts: number) => {
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const dt = Math.min(0.1, (ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;

      setProgress((prev) => {
        const next = prev + dt * stepPerSec;
        if (next >= maxIdx) {
          setPlaying(false);
          return maxIdx;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, speed, maxIdx]);

  const coords = useMemo(() => {
    if (ordered.length === 0) {
      return { points: [], cumDist: [0], minV: 0, maxV: 0, zeroY: VB_H / 2 };
    }

    const vals = ordered.map((p) => p.cumulative);
    const minV = Math.min(0, ...vals);
    const maxV = Math.max(0, ...vals);
    const span = Math.max(1000, maxV - minV);
    const plotW = VB_W - PAD_L - PAD_R;
    const plotH = VB_H - PAD_T - PAD_B;

    const toY = (v: number) => PAD_T + ((maxV - v) / span) * plotH;
    const toX = (i: number) =>
      ordered.length === 1 ? PAD_L + plotW / 2 : PAD_L + (i / (ordered.length - 1)) * plotW;

    const pts = ordered.map((p, i) => ({
      ...p,
      x: toX(i),
      y: toY(p.cumulative),
    }));

    // Compute cumulative pixel arc-length so walking gait matches exact distance traveled
    const cumDist = [0];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      cumDist.push(cumDist[i - 1] + Math.hypot(dx, dy));
    }

    return {
      minV,
      maxV,
      zeroY: toY(0),
      points: pts,
      cumDist,
    };
  }, [ordered]);

  if (ordered.length === 0) {
    return (
      <div className={`grid place-items-center text-xs text-muted ${className}`}>
        No equity timeline sessions available yet.
      </div>
    );
  }

  const idx0 = Math.min(maxIdx, Math.floor(progress));
  const idx1 = Math.min(maxIdx, idx0 + 1);
  const frac = progress - idx0;

  const p0 = coords.points[idx0];
  const p1 = coords.points[idx1];
  const curX = p0.x + (p1.x - p0.x) * frac;
  const curY = p0.y + (p1.y - p0.y) * frac;
  const curCumulative = p0.cumulative + (p1.cumulative - p0.cumulative) * frac;
  const isLossSlope = idx1 > idx0 ? p1.cumulative < p0.cumulative : p0.net_pnl < 0;
  const isOverallLoss = curCumulative < 0;

  // Arc-length locked gait phase (~1 full stride per ~28px)
  const d0 = coords.cumDist[idx0] ?? 0;
  const d1 = coords.cumDist[idx1] ?? d0;
  const curDist = d0 + (d1 - d0) * frac;
  const walkPhase = curDist / 5.5;
  const slopeDeg =
    idx1 > idx0
      ? (Math.atan2(p1.y - p0.y, Math.max(1, p1.x - p0.x)) * 180) / Math.PI
      : 0;

  const completedSegments = coords.points.slice(0, idx0 + 1);
  const badgeX = Math.min(VB_W - 148, curX + 26);
  const badgeY = Math.max(PAD_T + 14, Math.min(VB_H - PAD_B - 32, curY - 56));

  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden rounded-xl border border-line bg-surface ${className}`}
    >
      {onToggleFullscreen && (
        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? "Exit full screen view" : "Full screen view"}
          aria-label={isFullscreen ? "Exit full screen" : "Expand graph to full screen"}
          className="absolute right-3 top-3 z-10 flex h-[28px] items-center gap-1.5 rounded border border-line bg-surface/85 px-2.5 text-[11px] font-medium text-foreground shadow-xs backdrop-blur-md transition-colors hover:border-brand/40 hover:bg-surface active:scale-95 cursor-pointer"
        >
          {isFullscreen ? (
            <>
              <svg
                className="h-3.5 w-3.5 text-muted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
              </svg>
              <span className="hidden sm:inline">Exit</span>
            </>
          ) : (
            <>
              <svg
                className="h-3.5 w-3.5 text-muted"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
              <span className="hidden sm:inline">Full screen</span>
            </>
          )}
        </button>
      )}
      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        className="min-h-0 w-full flex-1 select-none"
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Subtle horizontal zero baseline & range labels */}
        <line
          x1={PAD_L}
          x2={VB_W - PAD_R + 20}
          y1={coords.zeroY}
          y2={coords.zeroY}
          stroke="rgba(148, 163, 184, 0.35)"
          strokeDasharray="5 5"
          strokeWidth="1.2"
        />
        <text x={PAD_L - 8} y={coords.zeroY + 4} textAnchor="end" fill="#64748B" fontSize="11" fontFamily="monospace">
          ₹0
        </text>
        <text x={PAD_L - 8} y={PAD_T + 4} textAnchor="end" fill="#10B981" fontSize="10.5" fontFamily="monospace">
          {formatSignedINR(coords.maxV)}
        </text>
        <text x={PAD_L - 8} y={VB_H - PAD_B + 4} textAnchor="end" fill="#EF4444" fontSize="10.5" fontFamily="monospace">
          {formatSignedINR(coords.minV)}
        </text>

        {/* Faint preview of full path */}
        {coords.points.length > 1 && (
          <polyline
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="2"
            points={coords.points.map((pt) => `${pt.x},${pt.y}`).join(" ")}
          />
        )}

        {/* Color-coded completed segments */}
        {completedSegments.map((pt, i) => {
          if (i === 0) return null;
          const prev = completedSegments[i - 1];
          const up = pt.cumulative >= prev.cumulative;
          return (
            <line
              key={`${pt.date}-${i}`}
              x1={prev.x}
              y1={prev.y}
              x2={pt.x}
              y2={pt.y}
              stroke={up ? "#10B981" : "#EF4444"}
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          );
        })}

        {/* Active partial segment */}
        {idx1 > idx0 && (
          <line
            x1={p0.x}
            y1={p0.y}
            x2={curX}
            y2={curY}
            stroke={isLossSlope ? "#EF4444" : "#10B981"}
            strokeWidth="3.8"
            strokeLinecap="round"
          />
        )}

        {/* Active point glow */}
        <circle
          cx={curX}
          cy={curY}
          r="4.5"
          fill={isLossSlope ? "#EF4444" : "#10B981"}
          stroke="var(--color-surface)"
          strokeWidth="2"
        />

        {/* Animated Stick-Figure Trader */}
        <StickFigureTrader
          x={curX}
          y={curY}
          phase={walkPhase}
          slopeDeg={slopeDeg}
          isLossSlope={isLossSlope}
          isPaused={!playing || progress >= maxIdx}
        />

        {/* Live P&L number moving beside him */}
        <g transform={`translate(${badgeX}, ${badgeY})`}>
          <rect
            x="0"
            y="-22"
            width="134"
            height="42"
            rx="10"
            fill="var(--color-surface)"
            stroke={isOverallLoss ? "var(--color-loss)" : "var(--color-profit)"}
            strokeOpacity="0.6"
            strokeWidth="1.4"
          />
          <text
            x="10"
            y="-5"
            fill={isOverallLoss ? "var(--color-loss)" : "var(--color-profit)"}
            fontSize="13.5"
            fontWeight="800"
            fontFamily="monospace"
          >
            {formatSignedINR(curCumulative)}
          </text>
          <text x="10" y="12" fill="var(--color-muted)" fontSize="10" fontFamily="sans-serif">
            {formatDate(p1.date)} · {p1.net_pnl >= 0 ? "▲" : "▼"} {formatSignedINR(p1.net_pnl)}
          </text>
        </g>
      </svg>

      {/* Bottom Scrubber + Play/Replay + 1x/2x/4x/8x/10x Speed Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface-alt/95 px-3 py-2">
        <div className="flex items-center gap-2 flex-1 min-w-[160px]">
          <button
            type="button"
            onClick={() => {
              if (progress >= maxIdx) {
                setProgress(0);
                setPlaying(true);
              } else {
                setPlaying((p) => !p);
              }
            }}
            className="rounded-lg bg-brand px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
          >
            {progress >= maxIdx ? "↻ Replay" : playing ? "⏸ Pause" : "▶ Play"}
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(1, maxIdx)}
            step={0.05}
            value={progress}
            onChange={(e) => {
              setPlaying(false);
              setProgress(Number(e.target.value));
            }}
            aria-label="Timeline scrubber"
            className="h-1.5 flex-1 accent-emerald-500 cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-line bg-surface-sunken p-0.5">
          <span className="px-1.5 text-[10px] font-semibold text-muted">Speed</span>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition cursor-pointer ${
                speed === s
                  ? "bg-emerald-500 text-slate-950"
                  : "text-foreground hover:bg-surface"
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
