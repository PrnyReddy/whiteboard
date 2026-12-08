export type Point = {
  x: number;
  y: number;
};

export type DrawingTool = 'pen' | 'eraser' | 'rectangle' | 'circle' | 'line' | 'arrow';
export type ShapeStyle = 'stroke' | 'fill';

export interface ShapeData {
  startPoint: Point;
  endPoint: Point;
  style: ShapeStyle;
}

export interface DrawingData {
  id: string;
  /** Author's userId; set by the server, never trusted from the client. */
  userId?: string;
  point?: Point;
  points: Point[];
  color: string;
  size: number;
  tool: DrawingTool;
  shapeData?: ShapeData;
}

/** id is the browser's persistent userId, not the socket id. */
export interface UserData {
  id: string;
  color: string;
  name: string;
  isDrawing?: boolean;
  lastActive?: number;
}

export interface JoinPayload {
  roomId: string;
  userId: string;
  name?: string;
  color?: string;
}

export interface ServerToClientEvents {
  'drawing': (data: DrawingData) => void;
  'room-state': (paths: DrawingData[]) => void;
  'client-ready': (data: UserData) => void;
  'users-updated': (users: UserData[]) => void;
  'cursor-updated': (data: { userId: string; position: Point }) => void;
  'path-removed': (pathId: string) => void;
  'board-cleared': () => void;
}

export interface ClientToServerEvents {
  'join-room': (payload: JoinPayload) => void;
  'draw': (data: DrawingData) => void;
  'save-path': (data: DrawingData) => void;
  'start-drawing': () => void;
  'stop-drawing': () => void;
  'set-name': (name: string) => void;
  'remove-path': (pathId: string) => void;
  'clear-board': () => void;
  'cursor-move': (position: Point) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  userId: string;
  roomId: string;
  lastSeen?: number;
  /** This socket's copy of its user profile; the people list falls back to it when Redis is down. */
  profile?: UserData;
}
