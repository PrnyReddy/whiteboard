'use client';

import React from 'react';
import styles from './ColorWheel.module.css';
import { hexToHsl, hslToHex, Hsl } from '@/lib/color';

const SIZE = 176;
const RADIUS = SIZE / 2;
const HEX_RE = /^#[0-9a-f]{6}$/i;

interface ColorWheelProps {
  value: string;
  onChange: (hex: string) => void;
}

/** Hue around the circle (red at the top, clockwise), saturation from center to edge, lightness on a slider. */
const ColorWheel: React.FC<ColorWheelProps> = ({ value, onChange }) => {
  const [hsl, setHsl] = React.useState<Hsl>(() => hexToHsl(value));
  const [hexDraft, setHexDraft] = React.useState(value);

  const apply = (next: Hsl) => {
    setHsl(next);
    const hex = hslToHex(next);
    setHexDraft(hex);
    onChange(hex);
  };

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - rect.left - RADIUS;
    const dy = e.clientY - rect.top - RADIUS;
    const h = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
    const s = Math.min(Math.hypot(dx, dy) / RADIUS, 1) * 100;
    // A fully dark or light pick would hide the hue; pull lightness back to the middle.
    apply({ h, s, l: hsl.l < 10 || hsl.l > 90 ? 50 : hsl.l });
  };

  const { h, s, l } = hsl;
  const hues = [0, 60, 120, 180, 240, 300, 360].map(deg => `hsl(${deg} 100% ${l}%)`).join(', ');
  const markerX = RADIUS + RADIUS * (s / 100) * Math.sin(h * Math.PI / 180);
  const markerY = RADIUS - RADIUS * (s / 100) * Math.cos(h * Math.PI / 180);

  return (
    <div className={styles.wheelPanel}>
      <div
        className={styles.wheel}
        style={{
          width: SIZE,
          height: SIZE,
          background: `radial-gradient(circle closest-side, hsl(0 0% ${l}%), transparent), conic-gradient(${hues})`,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
        }}
        role="slider"
        aria-label="Hue and saturation"
        aria-valuetext={hslToHex(hsl)}
        aria-valuenow={Math.round(h)}
      >
        <span
          className={styles.marker}
          style={{ left: markerX, top: markerY, backgroundColor: hslToHex(hsl) }}
        />
      </div>

      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(l)}
        onChange={(e) => apply({ h, s, l: Number(e.target.value) })}
        className={styles.lightness}
        style={{ background: `linear-gradient(to right, #000, hsl(${h} ${s}% 50%), #fff)` }}
        aria-label="Lightness"
      />

      <div className={styles.hexRow}>
        <span className={styles.preview} style={{ backgroundColor: hslToHex(hsl) }} />
        <input
          className={styles.hexInput}
          value={hexDraft}
          maxLength={7}
          spellCheck={false}
          aria-label="Hex color"
          onChange={(e) => {
            const v = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
            setHexDraft(v);
            if (HEX_RE.test(v)) {
              setHsl(hexToHsl(v));
              onChange(v.toLowerCase());
            }
          }}
        />
      </div>
    </div>
  );
};

export default ColorWheel;
