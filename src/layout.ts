import { atom, createStore } from "jotai/vanilla";

/** Coordinates relative to the host's container. */
export type Point = {
  /** Horizontal coordinate. */
  x: number;
  /** Vertical coordinate. */
  y: number;
};
/** Dimensions in the host's coordinate units. */
export type Size = {
  /** Horizontal extent. */
  width: number;
  /** Vertical extent. */
  height: number;
};
/** A container-relative origin and dimensions. */
export type Frame = Point & Size;
/** Available container dimensions. */
export type Bounds = Size;
/** Smallest dimensions the host permits for a pane. */
export type Minima = Size;
/** Edge or corner used to derive a snapped frame. */
export type SnapSide =
  "left" | "right" | "top-left" | "top-right" | "bottom-left" | "bottom-right";
/** Edge or corner of a floating frame that a resize drags. */
export type ResizeEdge =
  | "top"
  | "right"
  | "bottom"
  | "left"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";
/** The pointer-owned frame or divider operation currently in progress. */
export type Gesture =
  | {
      /** Identifies a frame gesture. */
      kind: "frame";
      /** Registered pane being moved or resized. */
      id: string;
      /** Pointer that owns the gesture. */
      pointerId: number;
      /** Whether the pointer moves the frame or drags one of its edges. */
      mode: "move" | "resize";
      /** Frame restored when the gesture is cancelled. */
      start: Frame;
      /** Candidate snap applied only when the gesture completes. */
      snap?: {
        /** Target edge or corner. */
        side: SnapSide;
        /** Frame computed for the target. */
        frame: Frame;
      } | null;
    }
  | {
      /** Identifies a divider gesture. */
      kind: "divider";
      /** Pointer that owns the divider. */
      pointerId: number;
      /** Main-size preference restored on cancellation. */
      start: number | undefined;
    };
/** Pane geometry, ordering and the active gesture held by the layout store. */
export type State = {
  /** Registered floating frames, keyed by pane identity. */
  frames: Map<string, Frame>;
  /** Focus order, with the most recently focused pane last. */
  order: string[];
  /**
   * Panes that stack over the rest, front last: every window, and the tiles
   * that were raised. An id may wait here for its pane to register.
   */
  stack: string[];
  /**
   * Whether each pane is a window, which comes to the front when focused, or a
   * tile, which only a raise moves.
   */
  windows: Map<string, boolean>;
  /** Stable tiling order of participating panes. */
  tiles: string[];
  /** Host-supplied minimum dimensions per pane. */
  minima: Map<string, Minima>;
  /** Panes currently included in layout. */
  participating: Set<string>;
  /** Panes that keep their own frame and rank above the tiles while tiled. */
  floating: Set<string>;
  /** Preferred main-pane extent, or undefined for the default half. */
  mainSize: number | undefined;
  /** Pane expanded to the container, or null. */
  zoomed: string | null;
  /** Current pointer operation, or null. */
  gesture: Gesture | null;
  /** Floating frames retained for restoration after snapping. */
  restore: Map<string, Frame>;
};
const stateAtom = atom<State>({
  frames: new Map(),
  order: [],
  stack: [],
  windows: new Map(),
  tiles: [],
  minima: new Map(),
  participating: new Set<string>(),
  floating: new Set<string>(),
  mainSize: undefined,
  zoomed: null,
  gesture: null,
  restore: new Map(),
});
const onTop = (stack: readonly string[], id: string) => [
  ...stack.filter((value) => value !== id),
  id,
];
/** Focus a pane: a window comes to the front, a tile keeps its place. */
const focused = (state: State, id: string) => ({
  order: onTop(state.order, id),
  stack: state.windows.get(id) ? onTop(state.stack, id) : state.stack,
});
const insert = (stack: readonly string[], at: number, id: string) => [
  ...stack.slice(0, at),
  id,
  ...stack.slice(at),
];
/** Put a new window over the stacked panes that were focused before it. */
const enterStack = (state: State, id: string): string[] => {
  // A pane registered hidden has no place in focus order: it enters on top.
  const focusedAt = state.order.indexOf(id);
  const earlier = new Set(
    focusedAt === -1 ? state.order : state.order.slice(0, focusedAt),
  );
  const under = state.stack
    .map((value) => earlier.has(value))
    .lastIndexOf(true);
  return insert(state.stack, under + 1, id);
};
const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);
export const clampFrame = (
  frame: Frame,
  bounds: Bounds,
  minima: Minima,
): Frame => {
  const width = clamp(
    frame.width,
    minima.width,
    Math.max(minima.width, bounds.width),
  );
  const height = clamp(
    frame.height,
    minima.height,
    Math.max(minima.height, bounds.height),
  );
  return {
    width,
    height,
    x: clamp(frame.x, 0, Math.max(0, bounds.width - width)),
    y: clamp(frame.y, 0, Math.max(0, bounds.height - height)),
  };
};
/**
 * The frame after dragging `edge` by the total pointer travel since `start`.
 * The opposite edge stays fixed; the moving edge stops at the minima and at the
 * workspace bounds.
 */
export const resizeFrame = (
  start: Frame,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  bounds: Bounds,
  minima: Minima,
): Frame => {
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  let { x, y, width, height } = start;
  if (edge.includes("right")) {
    width = clamp(
      start.width + dx,
      minima.width,
      Math.max(minima.width, bounds.width - start.x),
    );
  } else if (edge.includes("left")) {
    width = clamp(
      start.width - dx,
      minima.width,
      Math.max(minima.width, right),
    );
    x = right - width;
  }
  if (edge.includes("bottom")) {
    height = clamp(
      start.height + dy,
      minima.height,
      Math.max(minima.height, bounds.height - start.y),
    );
  } else if (edge.includes("top")) {
    height = clamp(
      start.height - dy,
      minima.height,
      Math.max(minima.height, bottom),
    );
    y = bottom - height;
  }
  return { x, y, width, height };
};
const snapFrame = (side: SnapSide, bounds: Bounds, minima: Minima): Frame => {
  const halfWidth = bounds.width / 2;
  const halfHeight = bounds.height / 2;
  const frame =
    side === "left"
      ? { x: 0, y: 0, width: halfWidth, height: bounds.height }
      : side === "right"
        ? { x: halfWidth, y: 0, width: halfWidth, height: bounds.height }
        : side === "top-left"
          ? { x: 0, y: 0, width: halfWidth, height: halfHeight }
          : side === "top-right"
            ? { x: halfWidth, y: 0, width: halfWidth, height: halfHeight }
            : side === "bottom-left"
              ? { x: 0, y: halfHeight, width: halfWidth, height: halfHeight }
              : {
                  x: halfWidth,
                  y: halfHeight,
                  width: halfWidth,
                  height: halfHeight,
                };
  return clampFrame(frame, bounds, minima);
};
/** Live layout projection and commands; each state instance owns its store. */
export type MaosaicoState = Readonly<State> & {
  /** Revision incremented by store updates. */
  readonly version: number;
  /** Observe store changes; returns an unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Register or replace a pane's frame and minima, including it in layout. */
  register: (id: string, frame: Frame, minima: Minima) => void;
  /** Include or exclude a registered pane without discarding its frame. */
  setParticipation: (id: string, participating: boolean) => void;
  /** Let a registered pane keep its own frame, above the tiles, while tiled. */
  setFloating: (id: string, floating: boolean) => void;
  /** Say whether a registered pane is a window or a tile. */
  setWindow: (id: string, isWindow: boolean) => void;
  /**
   * Bring a pane to the front of the stack, registered yet or not. The returned
   * release puts it back where it was, unless the pane was raised again.
   */
  raise: (id: string) => () => void;
  /** Stack these panes, front last, beneath any already stacked. */
  restoreStacking: (ids: readonly string[]) => void;
  /** Update minimum dimensions for an existing pane. */
  setMinima: (id: string, minima: Minima) => void;
  /** Remove a pane, its ordering, restoration frame and active gesture. */
  unregister: (id: string) => void;
  /** Capture a participating pane's starting frame for a pointer gesture. */
  begin: (id: string, pointerId: number, mode?: "move" | "resize") => void;
  /** Update the owning pointer's clamped frame and optional snap preview. */
  move: (
    id: string,
    pointerId: number,
    frame: Frame,
    bounds: Bounds,
    minima: Minima,
    snapSide?: SnapSide | null,
  ) => void;
  /** Finish the owning pointer's gesture, applying its snap if present. */
  end: (id: string, pointerId: number) => void;
  /** Restore the owning pointer's starting frame and clear its gesture. */
  cancel: (id: string, pointerId: number) => void;
  /** Resize a participating pane by an edge, ending any snap it was in. */
  resizeBy: (
    id: string,
    edge: ResizeEdge,
    dx: number,
    dy: number,
    bounds: Bounds,
    minima: Minima,
  ) => void;
  /** Snap a participating pane and retain its previous frame. */
  snap: (id: string, side: SnapSide, bounds: Bounds, minima: Minima) => void;
  /** Restore a retained floating frame, clamped to current bounds and minima. */
  restoreFrame: (id: string, bounds: Bounds, minima: Minima) => void;
  /** Move a registered pane to the top of focus order; a window to the front. */
  focus: (id: string) => void;
  /** Exchange two participating panes' positions in tiling order. */
  swap: (first: string, second: string) => void;
  /** Expand a participating pane, or clear expansion with null. */
  zoom: (id: string | null) => void;
  /** Clear the preference with undefined to restore the default half. */
  resizeMain: (size: number | undefined) => void;
  /** Start a divider gesture only when no other gesture is active. */
  beginDivider: (pointerId: number) => boolean;
  /** Finish the owning divider gesture, restoring its preference on cancel. */
  finishDivider: (pointerId: number, cancel: boolean) => void;
  /** Clear the current gesture and retained restoration frames. */
  destroy: () => void;
};
/** Create an independent layout store with no registered panes. */
export const createMaosaicoState = (): MaosaicoState => {
  const store = createStore();
  const read = () => store.get(stateAtom);
  let version = 0;
  const update = (change: (state: State) => State) => {
    version += 1;
    store.set(stateAtom, change(read()));
  };
  const touch = (id: string, frame: Frame, minima: Minima) => {
    update((state) => {
      const frames = new Map(state.frames);
      frames.set(id, frame);
      return {
        ...state,
        frames,
        participating: new Set(state.participating).add(id),
        tiles: state.tiles.includes(id) ? state.tiles : [...state.tiles, id],
        minima: new Map(state.minima).set(id, minima),
        order: state.order.includes(id)
          ? state.order
          : [
              ...state.order.filter((value) => value !== state.zoomed),
              id,
              ...(state.zoomed ? [state.zoomed] : []),
            ],
      };
    });
  };
  const registered = (id: string) => read().frames.has(id);
  // A pane that registers again in the same commit (React replays effects in
  // Strict Mode) keeps its place; one that stays gone leaves the stack.
  const unstack = (id: string) => {
    queueMicrotask(() => {
      if (registered(id) || !read().stack.includes(id)) return;
      update((state) => ({
        ...state,
        stack: state.stack.filter((value) => value !== id),
      }));
    });
  };
  // The latest raise of each pane, so an earlier release leaves it alone.
  const raises = new Map<string, symbol>();
  const ownsFrame = (id: string, pointerId: number) => {
    const gesture = read().gesture;
    return (
      gesture?.kind === "frame" &&
      gesture.id === id &&
      gesture.pointerId === pointerId
    );
  };
  return {
    get version() {
      return version;
    },
    get frames() {
      return read().frames;
    },
    get order() {
      return read().order;
    },
    get stack() {
      return read().stack;
    },
    get windows() {
      return read().windows;
    },
    get tiles() {
      return read().tiles;
    },
    get minima() {
      return read().minima;
    },
    get participating() {
      return read().participating;
    },
    get floating() {
      return read().floating;
    },
    get mainSize() {
      return read().mainSize;
    },
    get zoomed() {
      return read().zoomed;
    },
    get gesture() {
      return read().gesture;
    },
    get restore() {
      return read().restore;
    },
    subscribe: (listener) => store.sub(stateAtom, listener),
    register: touch,
    setParticipation: (id, participating) => {
      if (!read().frames.has(id)) return;
      update((state) => {
        const current = state.participating.has(id);
        if (current === participating) return state;
        const participants = new Set(state.participating);
        if (participating) participants.add(id);
        else participants.delete(id);
        const tiles = participating
          ? state.tiles.includes(id)
            ? state.tiles
            : [...state.tiles, id]
          : state.tiles.filter((value) => value !== id);
        const order = participating
          ? state.order.includes(id)
            ? state.order
            : [...state.order, id]
          : state.order.filter((value) => value !== id);
        return {
          ...state,
          participating: participants,
          tiles,
          order,
          zoomed: participating || state.zoomed !== id ? state.zoomed : null,
          gesture:
            !participating &&
            state.gesture?.kind === "frame" &&
            state.gesture.id === id
              ? null
              : state.gesture,
        };
      });
    },
    setFloating: (id, floating) => {
      if (!read().frames.has(id)) return;
      update((state) => {
        if (state.floating.has(id) === floating) return state;
        const next = new Set(state.floating);
        if (floating) next.add(id);
        else next.delete(id);
        // The front pane now ranks with the tiles, which the zoomed one hides.
        const hidden =
          !floating && state.zoomed !== null && state.order.at(-1) === id;
        return {
          ...state,
          floating: next,
          zoomed: hidden ? id : state.zoomed,
        };
      });
    },
    setWindow: (id, isWindow) => {
      if (!registered(id)) return;
      update((state) => {
        const was = state.windows.get(id);
        if (was === isWindow) return state;
        const windows = new Map(state.windows).set(id, isWindow);
        const stacked = state.stack.includes(id);
        if (!isWindow)
          return {
            ...state,
            windows,
            // Tiling a window puts it among the tiles. A pane first seen as
            // a tile keeps a raise that came before it registered.
            stack: was
              ? state.stack.filter((value) => value !== id)
              : state.stack,
          };
        // Floating the tile in use brings it to the front.
        if (was === false && state.order.at(-1) === id)
          return { ...state, windows, stack: onTop(state.stack, id) };
        return {
          ...state,
          windows,
          stack: stacked ? state.stack : enterStack(state, id),
        };
      });
    },
    raise: (id) => {
      const { stack } = read();
      const at = stack.indexOf(id);
      const above = at === -1 ? null : stack.slice(at + 1);
      const raised = Symbol(id);
      raises.set(id, raised);
      update((state) => ({ ...state, stack: onTop(state.stack, id) }));
      return () => {
        if (raises.get(id) !== raised) return;
        update((state) => {
          const others = state.stack.filter((value) => value !== id);
          // A tile that was not stacked leaves; a window always is.
          if (above === null && !state.windows.get(id))
            return { ...state, stack: others };
          const under = others.findIndex((value) => above?.includes(value));
          return under === -1
            ? state
            : { ...state, stack: insert(others, under, id) };
        });
      };
    },
    restoreStacking: (ids) => {
      update((state) => ({
        ...state,
        stack: [
          ...[...new Set(ids)].filter((id) => !state.stack.includes(id)),
          ...state.stack,
        ],
      }));
    },
    setMinima: (id, minima) => {
      const previous = read().minima.get(id);
      if (
        !previous ||
        (previous.width === minima.width && previous.height === minima.height)
      )
        return;
      update((state) => ({
        ...state,
        minima: new Map(state.minima).set(id, minima),
      }));
    },
    unregister: (id) => {
      update((state) => {
        if (!state.frames.has(id)) return state;
        const frames = new Map(state.frames);
        frames.delete(id);
        const restore = new Map(state.restore);
        restore.delete(id);
        const order = state.order.filter((value) => value !== id);
        const tiles = state.tiles.filter((value) => value !== id);
        const minima = new Map(state.minima);
        minima.delete(id);
        const participating = new Set(state.participating);
        participating.delete(id);
        const windows = new Map(state.windows);
        windows.delete(id);
        const floating = new Set(state.floating);
        floating.delete(id);
        const gesture =
          state.gesture?.kind === "frame" && state.gesture.id === id
            ? null
            : state.gesture;
        return {
          ...state,
          frames,
          restore,
          order,
          windows,
          tiles,
          minima,
          participating,
          floating,
          gesture,
          zoomed: state.zoomed === id ? null : state.zoomed,
        };
      });
      unstack(id);
    },
    begin: (id, pointerId, mode = "move") => {
      if (!registered(id) || !read().participating.has(id)) return;
      update((state) => ({
        ...state,
        gesture: {
          kind: "frame",
          id,
          pointerId,
          mode,
          start: state.frames.get(id) ?? { x: 0, y: 0, width: 0, height: 0 },
        },
        ...focused(state, id),
      }));
    },
    move: (id, pointerId, frame, bounds, minima, snapSide = null) => {
      if (
        registered(id) &&
        read().participating.has(id) &&
        ownsFrame(id, pointerId)
      ) {
        update((state) => ({
          ...state,
          frames: new Map(state.frames).set(
            id,
            clampFrame(frame, bounds, minima),
          ),
          gesture:
            state.gesture?.kind === "frame"
              ? {
                  ...state.gesture,
                  snap: snapSide
                    ? {
                        side: snapSide,
                        frame: snapFrame(snapSide, bounds, minima),
                      }
                    : null,
                }
              : state.gesture,
        }));
      }
    },
    end: (id, pointerId) => {
      if (ownsFrame(id, pointerId))
        update((state) => {
          const gesture = state.gesture;
          // Dragging an edge ends a snap: the pane is a plain floating frame again.
          if (gesture?.kind === "frame" && gesture.mode === "resize") {
            // A press without travel changes nothing, so the snap stays.
            const now = state.frames.get(id);
            const moved =
              now !== undefined &&
              (now.x !== gesture.start.x ||
                now.y !== gesture.start.y ||
                now.width !== gesture.start.width ||
                now.height !== gesture.start.height);
            const restore = new Map(state.restore);
            if (moved) restore.delete(id);
            return { ...state, restore, gesture: null };
          }
          if (gesture?.kind !== "frame" || !gesture.snap)
            return { ...state, gesture: null };
          return {
            ...state,
            frames: new Map(state.frames).set(id, gesture.snap.frame),
            restore: new Map(state.restore).set(
              id,
              state.restore.get(id) ?? gesture.start,
            ),
            gesture: null,
          };
        });
    },
    cancel: (id, pointerId) => {
      const gesture = read().gesture;
      if (
        gesture?.kind === "frame" &&
        gesture.id === id &&
        gesture.pointerId === pointerId
      )
        update((state) => {
          const frames = new Map(state.frames);
          frames.set(id, gesture.start);
          return { ...state, frames, gesture: null };
        });
    },
    resizeBy: (id, edge, dx, dy, bounds, minima) => {
      if (!registered(id) || !read().participating.has(id)) return;
      update((state) => {
        const current = clampFrame(
          state.frames.get(id) ?? { x: 0, y: 0, width: 0, height: 0 },
          bounds,
          minima,
        );
        const restore = new Map(state.restore);
        restore.delete(id);
        return {
          ...state,
          frames: new Map(state.frames).set(
            id,
            clampFrame(
              resizeFrame(current, edge, dx, dy, bounds, minima),
              bounds,
              minima,
            ),
          ),
          restore,
          ...focused(state, id),
        };
      });
    },
    snap: (id, side, bounds, minima) => {
      if (!registered(id) || !read().participating.has(id)) return;
      update((state) => {
        const restore = new Map(state.restore);
        restore.set(
          id,
          state.frames.get(id) ?? snapFrame(side, bounds, minima),
        );
        const frames = new Map(state.frames);
        frames.set(id, snapFrame(side, bounds, minima));
        return {
          ...state,
          frames,
          restore,
          ...focused(state, id),
        };
      });
    },
    restoreFrame: (id, bounds, minima) => {
      if (!registered(id) || !read().participating.has(id)) return;
      update((state) => {
        const frame = state.restore.get(id);
        if (!frame) return state;
        const frames = new Map(state.frames);
        frames.set(id, clampFrame(frame, bounds, minima));
        const restore = new Map(state.restore);
        restore.delete(id);
        return { ...state, frames, restore };
      });
    },
    focus: (id) => {
      if (!registered(id)) return;
      update((state) => ({
        ...state,
        ...focused(state, id),
        // A tile behind the zoomed one shows itself by taking the zoom. A pane
        // that floats is already drawn over it, and keeps its own size.
        zoomed:
          state.zoomed === null || state.floating.has(id) ? state.zoomed : id,
      }));
    },
    swap: (first, second) => {
      if (
        !registered(first) ||
        !registered(second) ||
        !read().participating.has(first) ||
        !read().participating.has(second)
      )
        return;
      update((state) => ({
        ...state,
        tiles: state.tiles.map((id) =>
          id === first ? second : id === second ? first : id,
        ),
      }));
    },
    zoom: (id) => {
      if (id !== null && (!registered(id) || !read().participating.has(id)))
        return;
      update((state) => ({
        ...state,
        zoomed: id,
        ...(id === null ? null : focused(state, id)),
      }));
    },
    resizeMain: (size) => {
      update((state) => ({ ...state, mainSize: size }));
    },
    beginDivider: (pointerId) => {
      if (read().gesture) return false;
      update((state) => ({
        ...state,
        gesture: { kind: "divider", pointerId, start: state.mainSize },
      }));
      return true;
    },
    finishDivider: (pointerId, cancel) => {
      const gesture = read().gesture;
      if (gesture?.kind !== "divider" || gesture.pointerId !== pointerId)
        return;
      update((state) => ({
        ...state,
        gesture: null,
        mainSize: cancel ? gesture.start : state.mainSize,
      }));
    },
    destroy: () => {
      update((state) => ({ ...state, gesture: null, restore: new Map() }));
    },
  };
};
