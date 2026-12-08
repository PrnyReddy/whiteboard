'use client';

import React from 'react';
import styles from './Toolbar.module.css';
import ColorWheel from './ColorWheel';
import { useStore } from '@/store/useStore';
import { boardActions } from '@/hooks/useSocket';
import { DrawingTool, FILLABLE_TOOLS, ShapeStyle } from '@/types';
import {
  ArrowIcon, CircleIcon, EraserIcon, LineIcon, PenIcon, PlusIcon, RectangleIcon, RedoIcon, TrashIcon, UndoIcon,
} from '@/components/UI/Icons';

const tools: { name: DrawingTool; label: string; Icon: typeof PenIcon }[] = [
  { name: 'pen', label: 'Pen', Icon: PenIcon },
  { name: 'eraser', label: 'Eraser', Icon: EraserIcon },
  { name: 'rectangle', label: 'Rectangle', Icon: RectangleIcon },
  { name: 'circle', label: 'Circle', Icon: CircleIcon },
  { name: 'line', label: 'Line', Icon: LineIcon },
  { name: 'arrow', label: 'Arrow', Icon: ArrowIcon },
];

const shapeStyles: { name: ShapeStyle; label: string }[] = [
  { name: 'stroke', label: 'Outline' },
  { name: 'fill', label: 'Fill' },
];

// Marker colors; the custom slot opens the wheel for everything else, including your user color.
const swatches = ['#171717', '#e03131', '#f08c00', '#2f9e44', '#1971c2', '#7048e8', '#c2255c'];

const sizes = [2, 4, 8, 16];

const Toolbar = () => {
  const {
    tool, setTool,
    color, setColor,
    size, setSize,
    paths, undoStack, redoStack,
    shapeStyle, setShapeStyle,
    undo, redo, clearCanvas,
  } = useStore();

  const handleUndo = React.useCallback(() => {
    const path = undo();
    if (path) boardActions.removePath(path.id);
  }, [undo]);

  const handleRedo = React.useCallback(() => {
    const path = redo();
    if (path) boardActions.savePath(path);
  }, [redo]);

  const handleClear = () => {
    if (!window.confirm('Clear the board for everyone in this room?')) return;
    clearCanvas();
    boardActions.clearBoard();
  };
  const [wheelOpen, setWheelOpen] = React.useState(false);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo]);

  const isEraser = tool === 'eraser';
  const isCustomColor = !swatches.includes(color.toLowerCase());

  return (
    <div className={styles.dock}>
      <div className={styles.column}>
        <nav className={`${styles.card} ${styles.rail}`} aria-label="Tools">
          {tools.map(({ name, label, Icon }) => (
            <button
              key={name}
              type="button"
              className={`${styles.button} ${tool === name ? styles.active : ''}`}
              onClick={() => setTool(name)}
              title={label}
              aria-label={label}
              aria-pressed={tool === name}
            >
              <Icon />
            </button>
          ))}
        </nav>

        <div className={`${styles.card} ${styles.rail}`} role="group" aria-label="History">
          <button
            type="button"
            className={styles.button}
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <RedoIcon />
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={handleClear}
            disabled={paths.length === 0}
            title="Clear board"
            aria-label="Clear board"
          >
            <TrashIcon />
          </button>
        </div>
      </div>

      <section className={`${styles.card} ${styles.properties}`} aria-label="Style">
        {!isEraser && (
          <div className={styles.group}>
            <h3 className={styles.label}>Color</h3>
            <div className={styles.swatches}>
              {swatches.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  className={`${styles.swatchButton} ${color.toLowerCase() === swatch ? styles.selected : ''}`}
                  onClick={() => {
                    setColor(swatch);
                    setWheelOpen(false);
                  }}
                  title={swatch}
                  aria-label={`Color ${swatch}`}
                  aria-pressed={color.toLowerCase() === swatch}
                >
                  <span className={styles.swatch} style={{ backgroundColor: swatch }} />
                </button>
              ))}
              <button
                type="button"
                className={`${styles.swatchButton} ${isCustomColor || wheelOpen ? styles.selected : ''}`}
                onClick={() => setWheelOpen(o => !o)}
                title="Custom color"
                aria-label="Custom color"
                aria-expanded={wheelOpen}
              >
                {isCustomColor ? (
                  <span className={styles.swatch} style={{ backgroundColor: color }} />
                ) : (
                  <span className={styles.wheelSwatch}>
                    <PlusIcon size={14} />
                  </span>
                )}
              </button>
            </div>
            {wheelOpen && <ColorWheel value={color} onChange={setColor} />}
          </div>
        )}

        <div className={styles.group}>
          <h3 className={styles.label}>{isEraser ? 'Eraser size' : 'Size'}</h3>
          <div className={styles.segmented} role="group" aria-label="Size">
            {sizes.map((s) => (
              <button
                key={s}
                type="button"
                className={`${styles.segment} ${size === s ? styles.segmentOn : ''}`}
                onClick={() => setSize(s)}
                title={`${s}px`}
                aria-label={`${s}px`}
                aria-pressed={size === s}
              >
                <span className={styles.sizeBar} style={{ height: Math.max(2, s / 2 + 1) }} />
              </button>
            ))}
          </div>
        </div>

        {FILLABLE_TOOLS.includes(tool) && (
          <div className={styles.group}>
            <h3 className={styles.label}>Fill</h3>
            <div className={styles.segmented} role="group" aria-label="Fill">
              {shapeStyles.map(({ name, label }) => (
                <button
                  key={name}
                  type="button"
                  className={`${styles.segment} ${shapeStyle === name ? styles.segmentOn : ''}`}
                  onClick={() => setShapeStyle(name)}
                  aria-pressed={shapeStyle === name}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};

export default Toolbar;
