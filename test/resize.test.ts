import { describe, expect, it } from "vitest";
import {
  createMaosaicoState,
  resizeFrame,
  type Frame,
  type ResizeEdge,
} from "../src/layout.js";

const bounds = { width: 400, height: 300 };
const minima = { width: 100, height: 80 };
const start: Frame = { x: 100, y: 80, width: 200, height: 120 };

describe("resizeFrame", () => {
  it.each<[ResizeEdge, number, number, Frame]>([
    ["right", 30, 99, { x: 100, y: 80, width: 230, height: 120 }],
    ["bottom", 99, 30, { x: 100, y: 80, width: 200, height: 150 }],
    ["left", -30, 99, { x: 70, y: 80, width: 230, height: 120 }],
    ["top", 99, -30, { x: 100, y: 50, width: 200, height: 150 }],
    ["top-left", -20, -10, { x: 80, y: 70, width: 220, height: 130 }],
    ["top-right", 20, -10, { x: 100, y: 70, width: 220, height: 130 }],
    ["bottom-left", -20, 10, { x: 80, y: 80, width: 220, height: 130 }],
    ["bottom-right", 20, 10, { x: 100, y: 80, width: 220, height: 130 }],
  ])("drags %s and keeps the opposite edge fixed", (edge, dx, dy, frame) => {
    expect(resizeFrame(start, edge, dx, dy, bounds, minima)).toEqual(frame);
  });

  it.each<[ResizeEdge, Frame]>([
    ["left", { x: 200, y: 80, width: 100, height: 120 }],
    ["right", { x: 100, y: 80, width: 100, height: 120 }],
    ["top", { x: 100, y: 120, width: 200, height: 80 }],
    ["bottom", { x: 100, y: 80, width: 200, height: 80 }],
    ["top-left", { x: 200, y: 120, width: 100, height: 80 }],
    ["bottom-right", { x: 100, y: 80, width: 100, height: 80 }],
  ])("stops %s at the minima with the far edge still fixed", (edge, frame) => {
    const dx = edge.includes("left") ? 500 : -500;
    const dy = edge.includes("top") ? 500 : -500;
    expect(resizeFrame(start, edge, dx, dy, bounds, minima)).toEqual(frame);
  });

  it.each<[ResizeEdge, Frame]>([
    ["left", { x: 0, y: 80, width: 300, height: 120 }],
    ["right", { x: 100, y: 80, width: 300, height: 120 }],
    ["top", { x: 100, y: 0, width: 200, height: 200 }],
    ["bottom", { x: 100, y: 80, width: 200, height: 220 }],
    ["top-left", { x: 0, y: 0, width: 300, height: 200 }],
    ["bottom-right", { x: 100, y: 80, width: 300, height: 220 }],
  ])("stops %s at the workspace bounds", (edge, frame) => {
    const dx = edge.includes("left") ? -900 : 900;
    const dy = edge.includes("top") ? -900 : 900;
    expect(resizeFrame(start, edge, dx, dy, bounds, minima)).toEqual(frame);
  });

  it("places an edge from the start, so pushing past a limit never drifts", () => {
    const past = resizeFrame(start, "right", 900, 0, bounds, minima);
    const back = resizeFrame(start, "right", 40, 0, bounds, minima);
    expect(past.width).toBe(300);
    expect(back.width).toBe(240);
  });
});

describe("a resize gesture", () => {
  const setup = () => {
    const state = createMaosaicoState();
    state.register("a", start, minima);
    return state;
  };

  it("restores the starting frame when cancelled", () => {
    const state = setup();
    state.begin("a", 1, "resize");
    state.move(
      "a",
      1,
      resizeFrame(start, "top-left", -50, -40, bounds, minima),
      bounds,
      minima,
    );
    expect(state.frames.get("a")).toEqual({
      x: 50,
      y: 40,
      width: 250,
      height: 160,
    });
    state.cancel("a", 1);
    expect(state.frames.get("a")).toEqual(start);
    expect(state.gesture).toBeNull();
  });

  it("keeps the resized frame and ends a snap when finished", () => {
    const state = setup();
    state.snap("a", "left", bounds, minima);
    expect(state.restore.get("a")).toEqual(start);
    const snapped = state.frames.get("a");
    if (!snapped) throw new Error("snapped frame missing");
    state.begin("a", 1, "resize");
    state.move(
      "a",
      1,
      resizeFrame(snapped, "right", 40, 0, bounds, minima),
      bounds,
      minima,
    );
    state.end("a", 1);
    expect(state.frames.get("a")).toEqual({
      x: 0,
      y: 0,
      width: 240,
      height: 300,
    });
    expect(state.restore.has("a")).toBe(false);
  });

  it("resizes by keyboard distance and ends a snap", () => {
    const state = setup();
    state.snap("a", "right", bounds, minima);
    state.resizeBy("a", "left", -16, 0, bounds, minima);
    expect(state.frames.get("a")).toEqual({
      x: 184,
      y: 0,
      width: 216,
      height: 300,
    });
    expect(state.restore.has("a")).toBe(false);
  });

  it("keeps the snap when an edge is pressed and released without travel", () => {
    const state = setup();
    state.snap("a", "left", bounds, minima);
    state.begin("a", 1, "resize");
    state.end("a", 1);
    expect(state.restore.get("a")).toEqual(start);
  });
});
