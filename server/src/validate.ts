import { JoinPayload } from './types/events';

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
