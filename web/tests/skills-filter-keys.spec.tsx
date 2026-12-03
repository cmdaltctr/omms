import { beforeEach, expect, it } from "bun:test";
import { installReact, render, resetRender } from "./space-kit.tsx";

installReact();

const { ModifiedFilterControl } =
  await import("../src/lib/components/skills/ModifiedFilterControl.tsx");

const counts = {
  all: 4,
  "most-used": 2,
  "not-modified": 4,
  modified: 0,
  suggested: 0,
  unused: 1,
};
let direction = "ltr";
Object.assign(globalThis, { getComputedStyle: () => ({ direction }) });

beforeEach(() => {
  resetRender();
  direction = "ltr";
});

/** Press a key on the radio group and return the choice it made. */
function press(value: string, key: string): string | undefined {
  let chosen: string | undefined;
  const tree = render(
    <ModifiedFilterControl
      value={value as never}
      counts={counts}
      onChange={(next) => {
        chosen = next;
      }}
    />,
    [ModifiedFilterControl]
  );
  const group = tree.find((node) => node.props.role === "radiogroup")!;
  group.props.onKeyDown({ key, preventDefault: () => {}, currentTarget: {} });
  return chosen;
}

it("moves through All, Most used and Not modified with the arrow keys, and wraps", () => {
  expect(press("all", "ArrowRight")).toBe("most-used");
  expect(press("most-used", "ArrowDown")).toBe("not-modified");
  expect(press("most-used", "ArrowLeft")).toBe("all");
  expect(press("all", "ArrowUp")).toBe("unused");
  expect(press("unused", "ArrowRight")).toBe("all");
  expect(press("all", "Enter")).toBeUndefined();
});

it("runs right to left in Arabic", () => {
  direction = "rtl";
  expect(press("all", "ArrowLeft")).toBe("most-used");
  expect(press("most-used", "ArrowRight")).toBe("all");
});
