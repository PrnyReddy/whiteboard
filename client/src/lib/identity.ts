// Browser-local identity. Call only in effects or handlers: localStorage does not exist during SSR.
const USER_ID_KEY = 'wb:userId';
const NAME_KEY = 'wb:name';
const COLOR_KEY = 'wb:color';

/** crypto.randomUUID needs a secure context; plain-http LAN access (http://10.x.x.x) does not have one. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function getUserId(): string {
  let id = localStorage.getItem(USER_ID_KEY);
  if (!id) {
    id = uuid();
    localStorage.setItem(USER_ID_KEY, id);
  }
  return id;
}

export function getIdentity() {
  return {
    userId: getUserId(),
    name: localStorage.getItem(NAME_KEY) ?? undefined,
    color: localStorage.getItem(COLOR_KEY) ?? undefined,
  };
}

export function saveIdentity(user: { name?: string; color?: string }) {
  if (user.name) localStorage.setItem(NAME_KEY, user.name);
  if (user.color) localStorage.setItem(COLOR_KEY, user.color);
}
