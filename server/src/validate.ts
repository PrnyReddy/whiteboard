import { DrawingData, DrawingTool, JoinPayload } from './types/events';

export const COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
  '#FFEEAD', '#D4A5A5', '#9B59B6', '#3498DB',
  '#E74C3C', '#2ECC71', '#F1C40F', '#1ABC9C'
];

export const MAX_NAME_LENGTH = 32;

const USER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROOM_ID_RE = /^[a-z0-9-]{1,32}$/;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export const isUserId = (v: unknown): v is string => typeof v === 'string' && USER_ID_RE.test(v);
export const isRoomId = (v: unknown): v is string => typeof v === 'string' && ROOM_ID_RE.test(v);
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX_COLOR_RE.test(v);

export const isPoint = (v: unknown): v is { x: number; y: number } =>
  typeof v === 'object' && v !== null &&
  Number.isFinite((v as { x: unknown }).x) && Number.isFinite((v as { y: unknown }).y);

/** Collapse whitespace, trim, cap length. Returns null when nothing usable is left. */
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  return name || null;
}

export function parseJoin(v: unknown): JoinPayload | null {
  if (typeof v !== 'object' || v === null) return null;
  const { roomId, userId, name, color } = v as Record<string, unknown>;
  if (!isRoomId(roomId) || !isUserId(userId)) return null;
  return {
    roomId,
    userId: userId.toLowerCase(),
    name: cleanName(name) ?? undefined,
    color: isHexColor(color) ? color : undefined,
  };
}

/** First preferred color nobody else in the room holds, else the first free palette color. */
export function pickColor(taken: Set<string>, ...preferred: (string | undefined)[]): string {
  const free = (c: string) => !taken.has(c.toLowerCase());
  const choice = preferred.find((c): c is string => !!c && free(c)) ?? COLORS.find(free);
  return choice ?? '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
}

export const TOOLS: DrawingTool[] = ['pen', 'eraser', 'rectangle', 'circle', 'line', 'arrow'];
export const MAX_POINTS = 10000;
const PATH_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Validate a stroke from a client and rebuild it from known fields only, stamped with the
 * sender as author. Returns null for anything malformed or oversized.
 */
export function parseDrawing(v: unknown, userId: string): DrawingData | null {
  if (typeof v !== 'object' || v === null) return null;
  const { id, tool, color, size, points, point, shapeData } = v as Record<string, unknown>;
  if (typeof id !== 'string' || !PATH_ID_RE.test(id)) return null;
  if (!TOOLS.includes(tool as DrawingTool)) return null;
  if (!isHexColor(color)) return null;
  if (typeof size !== 'number' || !Number.isFinite(size) || size < 1 || size > 50) return null;
  if (!Array.isArray(points) || points.length > MAX_POINTS || !points.every(isPoint)) return null;
  if (point !== undefined && !isPoint(point)) return null;

  const data: DrawingData = {
    id,
    userId,
    tool: tool as DrawingTool,
    color,
    size,
    points: points.map(({ x, y }) => ({ x, y })),
  };
  if (point !== undefined) data.point = { x: point.x, y: point.y };
  if (shapeData !== undefined) {
    const { startPoint, endPoint, style } = (shapeData ?? {}) as Record<string, unknown>;
    if (!isPoint(startPoint) || !isPoint(endPoint) || (style !== 'stroke' && style !== 'fill')) return null;
    data.shapeData = {
      startPoint: { x: startPoint.x, y: startPoint.y },
      endPoint: { x: endPoint.x, y: endPoint.y },
      style,
    };
  }
  return data;
}
