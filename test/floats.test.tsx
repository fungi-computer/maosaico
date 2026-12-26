import { act, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  type Frame,
  MaosaicoRoot,
  useMaosaicoItem,
  useMaosaicoLayout,
} from "../src/index.js";

const bounds = { width: 1000, height: 600 };
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function Pane({
  id,
  floats = false,
  frame = { x: 600, y: 300, width: 300, height: 200 },
}: {
  id: string;
  floats?: boolean;
  frame?: { x: number; y: number; width: number; height: number };
}) {
  const binding = useMaosaicoItem(
    { id, frame, minima: { width: 180, height: 120 } },
    { floats },
  );
  return (
    <section
      data-pane={id}
      data-x={binding.frame.x}
      data-y={binding.frame.y}
      data-width={binding.frame.width}
      data-height={binding.frame.height}
      data-z={binding.stackingStyle.zIndex}
      data-shown={binding.visible}
      data-active={binding.active}
      onFocus={binding.focus}
      {...binding.props}
    >
      <ZoomButton id={id} />
    </section>
  );
}
function ZoomButton({ id }: { id: string }) {
  const layout = useMaosaicoLayout();
  return (
    <button
      onClick={() => {
        layout.zoom(id);
      }}
    />
  );
}
let commands: ReturnType<typeof useMaosaicoLayout> | undefined;
function Layout() {
  const layout = useMaosaicoLayout();
  commands = layout;
  return (
    <output
      data-zoomed={layout.zoomedId ?? ""}
      data-order={layout.order.join(",")}
      data-decoration-z={layout.stackingStyle.zIndex}
      data-divider-z={layout.divider?.stackingStyle.zIndex}
      data-preview={layout.snapPreview ? "yes" : "no"}
    />
  );
}

function mount(tiled: boolean, panes: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <MaosaicoRoot bounds={bounds} tiling={tiled ? {} : undefined}>
        {panes}
        <Layout />
      </MaosaicoRoot>,
    );
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });
  const pane = (id: string) => {
    const node = host.querySelector(`[data-pane="${id}"]`);
    if (!(node instanceof HTMLElement)) throw new Error(`missing ${id}`);
    if (!("setPointerCapture" in node)) {
      Object.defineProperty(node, "setPointerCapture", {
        value: () => undefined,
        configurable: true,
      });
      Object.defineProperty(node, "hasPointerCapture", {
        value: () => false,
        configurable: true,
      });
    }
    return node;
  };
  const frame = (id: string): Frame => {
    const { x, y, width, height } = pane(id).dataset;
    return {
      x: Number(x),
      y: Number(y),
      width: Number(width),
      height: Number(height),
    };
  };
  const output = () => {
    const node = host.querySelector("output");
    if (!node) throw new Error("missing layout");
    return node;
  };
  const drag = (id: string, dx: number, dy: number) => {
    const node = pane(id);
    const event = (type: string, x: number, y: number) =>
      Object.assign(new Event(type, { bubbles: true }), {
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        clientX: x,
        clientY: y,
      });
    act(() => {
      node.dispatchEvent(event("pointerdown", 100, 100));
      node.dispatchEvent(event("pointermove", 100 + dx, 100 + dy));
      node.dispatchEvent(event("pointerup", 100 + dx, 100 + dy));
    });
  };
  return { pane, frame, output, drag };
}

describe("a pane that floats while the root is tiled", () => {
  it("is left out of the tiles, which fill the root without it", () => {
    const { frame, output } = mount(
      true,
      <>
        <Pane id="a" />
        <Pane id="b" />
        <Pane id="chat" floats />
      </>,
    );
    expect(output().dataset.order).toBe("a,b");
    // The two tiles split the width; the floating pane keeps its own frame.
    expect(frame("a")).toMatchObject({ x: 0, y: 0 });
    expect(frame("b").x).toBeGreaterThan(0);
    expect(frame("chat")).toEqual({
      x: 600,
      y: 300,
      width: 300,
      height: 200,
    });
  });

  it("ranks above every tile, and the decorations above it", () => {
    const { pane, output } = mount(
      true,
      <>
        <Pane id="chat" floats />
        <Pane id="a" />
        <Pane id="b" />
      </>,
    );
    const rank = (id: string) => Number(pane(id).dataset.z);
    expect(rank("chat")).toBeGreaterThan(rank("a"));
    expect(rank("chat")).toBeGreaterThan(rank("b"));
    expect(Number(output().dataset.decorationZ)).toBeGreaterThan(rank("chat"));
    // The divider must not draw its grip across a window floating over it.
    const divider = Number(output().dataset.dividerZ);
    expect(divider).toBeGreaterThan(Math.max(rank("a"), rank("b")));
    expect(divider).toBeLessThan(rank("chat"));
  });

  const press = (pane: HTMLElement) => {
    act(() => {
      pane.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
  };
  const layout = () => {
    if (!commands) throw new Error("missing layout");
    return commands;
  };
  /** Pane ids from back to front. */
  const stacked = (pane: (id: string) => HTMLElement, ids: string[]) =>
    ids.toSorted(
      (one, other) =>
        Number(pane(one).dataset.z) - Number(pane(other).dataset.z),
    );
  const threeWindows = () =>
    mount(
      true,
      <>
        <Pane id="a" />
        <Pane id="b" />
        <Pane id="grove" floats />
        <Pane id="settings" floats />
      </>,
    );
  const all = ["a", "b", "grove", "settings"];

  it("brings only the picked window forward and keeps the others in order", () => {
    const { pane, output } = threeWindows();
    act(() => {
      layout().raise("a");
    });
    expect(stacked(pane, all)).toEqual(["b", "grove", "settings", "a"]);
    press(pane("grove"));
    expect(stacked(pane, all)).toEqual(["b", "settings", "a", "grove"]);
    expect(layout().stacking).toEqual(["settings", "a", "grove"]);
    // The divider stays over every tile behind the windows, under each window.
    const divider = Number(output().dataset.dividerZ);
    expect(divider).toBeGreaterThan(Number(pane("b").dataset.z));
    expect(divider).toBeLessThan(Number(pane("settings").dataset.z));
  });

  it("does not move a tile that is only focused", () => {
    const { pane } = threeWindows();
    press(pane("a"));
    expect(stacked(pane, all).slice(2)).toEqual(["grove", "settings"]);
    act(() => {
      layout().raise("a");
    });
    press(pane("settings"));
    press(pane("a"));
    expect(stacked(pane, all)).toEqual(["b", "grove", "a", "settings"]);
  });

  it("puts a released tile back, unless it was raised again", () => {
    const { pane } = threeWindows();
    let release: () => void = () => undefined;
    act(() => {
      release = layout().raise("a");
    });
    act(() => {
      release();
    });
    expect(stacked(pane, all).slice(2)).toEqual(["grove", "settings"]);
    act(() => {
      release = layout().raise("a");
    });
    press(pane("grove"));
    act(() => {
      layout().raise("a");
      release();
    });
    expect(stacked(pane, all).at(-1)).toBe("a");
  });

  it("releases a tile to its earlier place among the windows", () => {
    const { pane } = threeWindows();
    act(() => {
      layout().raise("a");
    });
    press(pane("grove"));
    let release: () => void = () => undefined;
    act(() => {
      release = layout().raise("a");
    });
    act(() => {
      release();
    });
    expect(stacked(pane, all)).toEqual(["b", "settings", "a", "grove"]);
  });

  it("restores a kept order for panes that register afterwards", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const render = (panes: React.ReactNode) => {
      act(() => {
        root.render(
          <MaosaicoRoot bounds={bounds} tiling={{}}>
            {panes}
            <Layout />
          </MaosaicoRoot>,
        );
      });
    };
    render(null);
    act(() => {
      layout().restoreStacking(["settings", "a", "grove"]);
    });
    render(
      <>
        <Pane id="a" />
        <Pane id="b" />
        <Pane id="grove" floats />
        <Pane id="settings" floats />
      </>,
    );
    expect(layout().stacking).toEqual(["settings", "a", "grove"]);
  });

  it("stacks a pane kept twice only once", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const render = (panes: React.ReactNode) => {
      act(() => {
        root.render(
          <MaosaicoRoot bounds={bounds} tiling={{}}>
            {panes}
            <Layout />
          </MaosaicoRoot>,
        );
      });
    };
    render(null);
    act(() => {
      layout().restoreStacking(["a", "grove", "a"]);
    });
    render(
      <>
        <Pane id="a" />
        <Pane id="grove" floats />
      </>,
    );
    expect(layout().stacking).toEqual(["a", "grove"]);
  });

  it("keeps the order in Strict Mode, and forgets a closed pane", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const render = async (panes: React.ReactNode) => {
      await act(async () => {
        root.render(
          <StrictMode>
            <MaosaicoRoot bounds={bounds} tiling={{}}>
              {panes}
              <Layout />
            </MaosaicoRoot>
          </StrictMode>,
        );
        await Promise.resolve();
      });
    };
    await render(null);
    act(() => {
      layout().restoreStacking(["settings", "a", "grove"]);
    });
    const grove = <Pane key="grove" id="grove" floats />;
    const settings = <Pane key="settings" id="settings" floats />;
    await render([<Pane key="a" id="a" />, grove, settings]);
    expect(layout().stacking).toEqual(["settings", "a", "grove"]);
    // Closed, then opened again by something other than the person.
    await render([grove, settings]);
    await render([<Pane key="a" id="a" />, grove, settings]);
    expect(layout().stacking).toEqual(["settings", "grove"]);
  });

  it("puts a tiled window back under the windows, and a floated one in front", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const render = (floats: boolean) => {
      act(() => {
        root.render(
          <MaosaicoRoot bounds={bounds} tiling={{}}>
            <Pane id="a" floats={floats} />
            <Pane id="grove" floats />
            <Layout />
          </MaosaicoRoot>,
        );
      });
    };
    render(false);
    act(() => {
      layout().focus("a");
    });
    render(true);
    expect(layout().stacking).toEqual(["grove", "a"]);
    render(false);
    expect(layout().stacking).toEqual(["grove"]);
  });

  it("drags by hand in tiled mode, clamped to the root, while a tile does not move", () => {
    const { frame, drag } = mount(
      true,
      <>
        <Pane id="a" />
        <Pane id="chat" floats />
      </>,
    );
    drag("chat", -150, -50);
    expect(frame("chat")).toMatchObject({ x: 450, y: 250 });
    drag("chat", 5000, 5000);
    expect(frame("chat")).toMatchObject({ x: 700, y: 400 });
    const before = frame("a");
    drag("a", 40, 40);
    expect(frame("a")).toEqual(before);
  });

  it("returns to the tiles when it stops floating, and to its kept frame when it floats again", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const render = (floats: boolean) => {
      act(() => {
        root.render(
          <MaosaicoRoot bounds={bounds} tiling={{}}>
            <Pane id="a" />
            <Pane id="chat" floats={floats} />
            <Layout />
          </MaosaicoRoot>,
        );
      });
    };
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const chat = (): Frame => {
      const node = host.querySelector<HTMLElement>('[data-pane="chat"]');
      const { x, y, width, height } = node?.dataset ?? {};
      return {
        x: Number(x),
        y: Number(y),
        width: Number(width),
        height: Number(height),
      };
    };
    render(true);
    expect(chat()).toMatchObject({ x: 600, y: 300 });
    render(false);
    expect(host.querySelector("output")?.getAttribute("data-order")).toBe(
      "a,chat",
    );
    expect(chat().x).toBeGreaterThan(0);
    expect(chat().x).not.toBe(600);
    render(true);
    expect(chat()).toMatchObject({ x: 600, y: 300 });
  });

  it("comes to the front over a zoomed tile without taking its zoom", () => {
    const { pane, frame, output, drag } = mount(
      true,
      <>
        <Pane id="a" />
        <Pane id="b" />
        <Pane id="chat" floats />
        <Pane
          id="notes"
          floats
          frame={{ x: 0, y: 0, width: 200, height: 150 }}
        />
      </>,
    );
    const press = (id: string) => {
      act(() => {
        pane(id).dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      });
    };
    act(() => {
      pane("a").querySelector("button")?.click();
    });
    expect(output().dataset.zoomed).toBe("a");
    const kept = frame("chat");
    press("chat");
    expect(output().dataset.zoomed).toBe("a");
    expect(pane("chat").dataset.active).toBe("true");
    expect(frame("chat")).toEqual(kept);
    expect(frame("a")).toEqual({ x: 0, y: 0, ...bounds });
    const rank = (id: string) => Number(pane(id).dataset.z);
    expect(rank("chat")).toBeGreaterThan(rank("a"));
    expect(rank("chat")).toBeGreaterThan(rank("notes"));
    // A drag also starts with a press.
    drag("notes", 50, 40);
    expect(output().dataset.zoomed).toBe("a");
    expect(frame("notes")).toMatchObject({ x: 50, y: 40, width: 200 });
    // The zoomed tile is already on screen: pressing it changes no size.
    press("a");
    expect(output().dataset.zoomed).toBe("a");
    expect(pane("chat").dataset.shown).toBe("true");
    // A tile hidden behind the zoomed one still has to show itself.
    expect(pane("b").dataset.shown).toBe("false");
    press("b");
    expect(output().dataset.zoomed).toBe("b");
    expect(pane("b").dataset.shown).toBe("true");
  });

  it("stays in view when it stops floating in front of a zoomed tile", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    cleanups.push(() => {
      act(() => {
        root.unmount();
      });
      host.remove();
    });
    const render = (tiled: boolean, chat: boolean, notes: boolean) => {
      act(() => {
        root.render(
          <MaosaicoRoot bounds={bounds} tiling={tiled ? {} : undefined}>
            <Pane id="a" />
            <Pane id="chat" floats={chat} />
            <Pane id="notes" floats={notes} />
            <Layout />
          </MaosaicoRoot>,
        );
      });
    };
    const pane = (id: string) => {
      const node = host.querySelector<HTMLElement>(`[data-pane="${id}"]`);
      if (!node) throw new Error(`missing ${id}`);
      return node;
    };
    const zoomed = () =>
      host.querySelector("output")?.getAttribute("data-zoomed");
    const zoomTile = () => {
      act(() => {
        pane("a").querySelector("button")?.click();
      });
      act(() => {
        pane("chat").dispatchEvent(
          new FocusEvent("focusin", { bubbles: true }),
        );
      });
      expect(zoomed()).toBe("a");
    };
    render(true, true, true);
    zoomTile();
    // Only the pane in front has to stay in view.
    render(true, true, false);
    expect(zoomed()).toBe("a");
    render(true, false, false);
    expect(zoomed()).toBe("chat");
    expect(pane("chat").dataset.shown).toBe("true");

    render(true, true, false);
    zoomTile();
    // A root without tiles draws nothing over its zoomed pane.
    render(false, true, false);
    expect(zoomed()).toBe("chat");
    expect(pane("chat").dataset.shown).toBe("true");
    act(() => {
      pane("a").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(zoomed()).toBe("a");
    act(() => {
      pane("chat").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(zoomed()).toBe("chat");
  });

  it("changes nothing for a pane that does not ask to float", () => {
    const { output, pane } = mount(
      true,
      <>
        <Pane id="a" />
        <Pane id="b" />
      </>,
    );
    expect(output().dataset.order).toBe("a,b");
    expect(Number(output().dataset.decorationZ)).toBe(2);
    expect(Number(pane("b").dataset.z)).toBeLessThan(2);
  });
});

it("retains the preferred frame through passive fitting and zoom, but updates it for a resize", () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const preferred = { x: 600, y: 200, width: 300, height: 200 };
  let current: ReturnType<typeof useMaosaicoItem> | undefined;
  function Preference() {
    const binding = useMaosaicoItem({
      id: "preferred",
      frame: preferred,
      minima: { width: 100, height: 80 },
    });
    const layout = useMaosaicoLayout();
    current = binding;
    return (
      <div>
        <button
          onClick={() => {
            layout.zoom(layout.zoomedId ? null : "preferred");
          }}
        >
          Zoom
        </button>
        <button
          onClick={() => {
            binding.resizeBy("right", 16, 0);
          }}
        >
          Grow
        </button>
      </div>
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (width: number, height: number) => {
    act(() => {
      root.render(
        <MaosaicoRoot bounds={{ width, height }}>
          <Preference />
        </MaosaicoRoot>,
      );
    });
  };
  const value = () => {
    if (current === undefined)
      throw new Error("Missing preferred frame binding");
    return current;
  };
  const click = (name: string) => {
    act(() => {
      const button = [...host.querySelectorAll("button")].find(
        (item) => item.textContent === name,
      );
      if (!button) throw new Error("Missing preference control");
      button.click();
    });
  };
  try {
    render(1000, 800);
    expect(value().preferredFrame).toEqual(preferred);
    render(400, 300);
    expect(value().frame).not.toEqual(preferred);
    expect(value().preferredFrame).toEqual(preferred);
    click("Zoom");
    expect(value().frame).toEqual({
      x: 0,
      y: 0,
      width: 400,
      height: 300,
    });
    expect(value().preferredFrame).toEqual(preferred);
    render(1000, 800);
    click("Zoom");
    click("Grow");
    expect(value().preferredFrame).toEqual({ ...preferred, width: 316 });
  } finally {
    act(() => {
      root.unmount();
    });
    host.remove();
  }
});
