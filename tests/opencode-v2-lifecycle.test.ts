import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CONFIG } from "../src/config.js";
import {
  getOpencodeHost,
  latestOpencodeSessionModel,
  setOpencodeHost,
} from "../src/adapters/opencode/opencode-host.js";
import { adaptOpencodeProfileModel } from "../src/adapters/opencode/profile-model.js";
import { startTuiRecall } from "../src/adapters/opencode/tui-recall.js";
import { createOpencodeSessionEvents } from "../src/v2/session-events.js";
import { webServerUrl } from "../src/services/web-api-auth.js";
import { z } from "zod";

describe("Task 4.2 OpenCode V2 multi-session timers, cleanup, and adapter boundaries", () => {
  afterEach(() => {
    setOpencodeHost(undefined);
  });

  it("tracks per-session idleTimeouts independently and clears all on dispose and session.deleted", async () => {
    const cleared: unknown[] = [];
    const scheduled = new Map<number, () => void>();
    let nextTimer = 1;
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    (globalThis as { setTimeout: typeof setTimeout }).setTimeout = ((fn: () => void) => {
      const id = nextTimer++;
      scheduled.set(id, fn);
      return id as unknown as ReturnType<typeof setTimeout>;
    }) as typeof setTimeout;
    (globalThis as { clearTimeout: typeof clearTimeout }).clearTimeout = ((id: unknown) => {
      cleared.push(id);
      scheduled.delete(Number(id));
    }) as typeof clearTimeout;

    try {
      const prevConfigured = CONFIG.storagePath;
      CONFIG.storagePath = "/tmp/omms-v2-events-test";
      const events = createOpencodeSessionEvents({
        session: {
          get: async () => ({ data: { title: "User chat" } }) as never,
        },
        directory: "/tmp/proj",
        autoCaptureHost: { host: "opencode" } as never,
        learnProfile: async () => {},
      });

      await events.handle({ type: "session.idle", properties: { sessionID: "sess-a" } });
      await events.handle({ type: "session.idle", properties: { sessionID: "sess-b" } });
      // sess-b going idle did NOT cancel sess-a's timer.
      expect(scheduled.size).toBe(2);

      // Re-idling sess-a cancels only sess-a's previous timer.
      await events.handle({ type: "session.idle", properties: { sessionID: "sess-a" } });
      expect(scheduled.size).toBe(2);
      expect(cleared).toHaveLength(1);

      // session.deleted clears that session's pending timer without touching the other.
      await events.handle({ type: "session.deleted", properties: { sessionID: "sess-a" } });
      expect(scheduled.size).toBe(1);

      // dispose() clears remaining timers.
      events.dispose();
      expect(scheduled.size).toBe(0);
      CONFIG.storagePath = prevConfigured;
    } finally {
      (globalThis as { setTimeout: typeof setTimeout }).setTimeout = origSetTimeout;
      (globalThis as { clearTimeout: typeof clearTimeout }).clearTimeout = origClearTimeout;
    }
  });

  it("releases tui-recall layers cleanly without creating duplicate keymap layers and stops pending timers", () => {
    let layerCreated = 0;
    let layerReleased = 0;
    let slotRemoved = 0;
    let commandSlotRemoved = 0;
    const renderCallbacks: Array<(input?: { sessionID?: string }) => unknown> = [];

    const stop = startTuiRecall({
      client: {
        rpc: () => ({
          list: async () => ({ enabled: true, items: [] }),
          events: { on: () => () => {} },
        }),
      },
      data: { listen: () => () => {} },
      ui: {
        slot: (spec) => {
          renderCallbacks.push(spec.render);
          return () => {
            if (spec.append === "app") commandSlotRemoved++;
            else slotRemoved++;
          };
        },
      },
      keymap: {
        layer: () => {
          layerCreated++;
          return () => {
            layerReleased++;
          };
        },
      },
      storage: { store: () => [{ open: {} }, () => {}] },
      createSignal: <T>(v: T) => [() => v, () => v],
      jsx: (tag, props) => ({ tag, props }),
      muted: () => "#999",
    });

    // Simulate multiple re-renders of the app slot owner: layer must only be created once.
    const commandOwnerRender = renderCallbacks[1]!;
    commandOwnerRender();
    commandOwnerRender();
    expect(layerCreated).toBe(1);

    stop();
    expect(layerReleased).toBe(1);
    expect(slotRemoved).toBe(1);
    expect(commandSlotRemoved).toBe(1);
  });

  it("avoids IPv6 double-bracketing, uses passed host in profile-model, and avoids static opencode-provider import", async () => {
    expect(webServerUrl("[::1]", 4747)).toBe("http://[::1]:4747");
    expect(webServerUrl("::1", 4747)).toBe("http://[::1]:4747");

    let generatedWithPassedHost = false;
    const passedHost = {
      generate: {
        text: async () => {
          generatedWithPassedHost = true;
          return { text: JSON.stringify({ duplicate: true }) } as never;
        },
      },
    };
    const port = adaptOpencodeProfileModel(passedHost, {
      providerID: "openai",
      modelID: "gpt-4o-mini",
    });
    // Ensure global host is NOT needed when passedHost is given directly.
    setOpencodeHost(undefined);
    const out = await port.completeStructured!("sys", "usr", z.object({ duplicate: z.boolean() }));
    expect(out).toEqual({ duplicate: true });
    expect(generatedWithPassedHost).toBe(true);
    expect(getOpencodeHost()).toBeUndefined();
    expect(latestOpencodeSessionModel()).toBeUndefined();

    const summarySrc = readFileSync(
      join(resolve(import.meta.dir, ".."), "src/adapters/opencode/auto-capture-summary.ts"),
      "utf-8"
    );
    expect(summarySrc).not.toMatch(/from\s+["']\.\/opencode-provider(?:\.js)?["']/);
  });
});
