import { Path, Point } from '@/types';

/** Extra pixels around a stroke's own width that still count as "on" it. */
const SLOP = 6;

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Same geometry as Canvas.drawShape and the freehand renderer. */
export function hitPath(path: Path, p: Point): boolean {
  const tol = path.size / 2 + SLOP;
  const shape = path.shapeData;

  if (shape) {
    const { startPoint: s, endPoint: e, style } = shape;
    if (path.tool === 'rectangle') {
      const [x1, x2] = [Math.min(s.x, e.x), Math.max(s.x, e.x)];
      const [y1, y2] = [Math.min(s.y, e.y), Math.max(s.y, e.y)];
      if (style === 'fill' && p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2) return true;
      const corners = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
      return corners.some((c, i) => distToSegment(p, c, corners[(i + 1) % 4]) <= tol);
    }
    if (path.tool === 'circle') {
      const r = Math.hypot(e.x - s.x, e.y - s.y) / 2;
      const d = Math.hypot(p.x - (s.x + e.x) / 2, p.y - (s.y + e.y) / 2);
      return style === 'fill' ? d <= r + tol : Math.abs(d - r) <= tol;
    }
    return distToSegment(p, s, e) <= tol; // line, arrow
  }

  const pts = path.points;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
  }
  return false;
}

/** Topmost visible stroke under the point; eraser strokes are not "drawn by" anyone. */
export function findPathAt(paths: Path[], p: Point): Path | undefined {
  for (let i = paths.length - 1; i >= 0; i--) {
    if (paths[i].tool !== 'eraser' && hitPath(paths[i], p)) return paths[i];
  }
  return undefined;
}
