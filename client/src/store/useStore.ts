import { create } from 'zustand';
import { getUserId, uuid } from '@/lib/identity';
import { DrawingState, DrawingTool, Path, Point, SHAPE_TOOLS, ShapeStyle } from '../types';

interface DrawingStore extends DrawingState {
  currentPath: Path | null;
  /** Ids of paths I drew, oldest first; undo only ever removes my own strokes. */
  undoStack: string[];
  redoStack: Path[];
  shapeInProgress: boolean;
  setTool: (tool: DrawingTool) => void;
  setColor: (color: string) => void;
  setSize: (size: number) => void;
  setShapeStyle: (style: ShapeStyle) => void;
  addPoint: (point: Point) => void;
  startPath: (point?: Point) => void;
  updateShape: (endPoint: Point) => void;
  endPath: () => void;
  clearCanvas: () => void;
  /** Removes my latest stroke and returns it, so the caller can sync it. */
  undo: () => Path | null;
  /** Restores my last undone stroke and returns it. */
  redo: () => Path | null;
  removePath: (id: string) => void;
  setRemotePath: (path: Path) => void;
  appendRemotePoint: (id: string, point: Point) => void;
  setRemotePaths: (paths: Path[]) => void;
}

export const useStore = create<DrawingStore>((set, get) => ({
  tool: 'pen',
  color: '#000000',
  size: 4,
  paths: [],
  currentPath: null,
  undoStack: [],
  redoStack: [],
  shapeInProgress: false,
  shapeStyle: 'stroke',

  setTool: (tool) => set({ tool }),
  setColor: (color) => set({ color }),
  setSize: (size) => {
    const validSize = Math.max(1, Math.min(50, size));
    set({ size: validSize });
  },
  
  startPath: (point?: Point) => {
    const { tool, color, size, shapeStyle } = get();
    const id = uuid();
    // The server stamps the author too; stamping locally lets hover show "You" on my own strokes.
    const userId = getUserId();
    const startPoint = point || { x: 0, y: 0 };

    if (SHAPE_TOOLS.includes(tool)) {
      set({
        currentPath: {
          id,
          userId,
          tool,
          points: [],
          color,
          size,
          shapeData: {
            startPoint,
            endPoint: startPoint,
            style: shapeStyle
          }
        },
        shapeInProgress: true
      });
    } else {
      set({
        currentPath: {
          id,
          userId,
          tool,
          points: point ? [point] : [],
          color,
          size
        }
      });
    }
  },

  updateShape: (endPoint: Point) => {
    set((state) => {
      if (!state.currentPath?.shapeData) return state;

      return {
        currentPath: {
          ...state.currentPath,
          shapeData: {
            ...state.currentPath.shapeData,
            endPoint
          }
        }
      };
    });
  },

  setShapeStyle: (style: ShapeStyle) => set({ shapeStyle: style }),
  
  addPoint: (point) => 
    set((state) => ({
      currentPath: state.currentPath 
        ? {
            ...state.currentPath,
            points: [...state.currentPath.points, point]
          }
        : null
    })),
  
  endPath: () => 
    set((state) => {
      if (!state.currentPath) return state;
      
      return {
        paths: [...state.paths, state.currentPath],
        currentPath: null,
        undoStack: [...state.undoStack, state.currentPath.id],
        redoStack: []
      };
    }),

  setRemotePath: (path: Path) => 
    set((state) => {
      // Find if we already have this path (for shapes) and replace it
      const existingIdx = state.paths.findIndex(p => p.id === path.id);
      let newPaths;
      if (existingIdx >= 0) {
        newPaths = [...state.paths];
        newPaths[existingIdx] = path;
      } else {
        newPaths = [...state.paths, path];
      }
      return { paths: newPaths };
    }),

  appendRemotePoint: (id: string, point: Point) => 
    set((state) => {
      const existingIdx = state.paths.findIndex(p => p.id === id);
      if (existingIdx >= 0) {
        const newPaths = [...state.paths];
        const path = newPaths[existingIdx];
        newPaths[existingIdx] = {
          ...path,
          points: [...path.points, point]
        };
        return { paths: newPaths };
      }
      return state;
    }),
    
  setRemotePaths: (paths: Path[]) => 
    set(() => ({
      paths,
      undoStack: [],
      redoStack: []
    })),

  undo: () => {
    const { paths, undoStack, redoStack } = get();
    const stack = [...undoStack];
    // Skip ids whose path is already gone (e.g. the board was cleared).
    while (stack.length) {
      const id = stack.pop()!;
      const path = paths.find(p => p.id === id);
      if (path) {
        set({
          paths: paths.filter(p => p.id !== id),
          undoStack: stack,
          redoStack: [...redoStack, path],
          currentPath: null
        });
        return path;
      }
    }
    set({ undoStack: [] });
    return null;
  },

  redo: () => {
    const { paths, undoStack, redoStack } = get();
    const path = redoStack[redoStack.length - 1];
    if (!path) return null;
    set({
      paths: [...paths, path],
      undoStack: [...undoStack, path.id],
      redoStack: redoStack.slice(0, -1),
      currentPath: null
    });
    return path;
  },

  removePath: (id: string) =>
    set((state) => ({ paths: state.paths.filter(p => p.id !== id) })),

  clearCanvas: () => set({ 
    paths: [], 
    currentPath: null,
    undoStack: [],
    redoStack: []
  })
}));
