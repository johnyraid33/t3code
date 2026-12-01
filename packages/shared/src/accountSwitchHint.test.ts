import { ProviderDriverKind, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { suggestAccountSwitch } from "./accountSwitchHint.ts";

function claude(
  id: string,
  usedPercent: number | null,
  overrides: Partial<ServerProvider> = {},
): ServerProvider {
  return {
    instanceId: ProviderInstanceId.make(id),
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    installed: true,
    version: null,
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-09-03T11:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...(usedPercent === null
      ? {}
      : {
          usageLimits: {
            checkedAt: "2026-09-03T11:00:00.000Z",
            windows: [
              {
                id: "five_hour",
                kind: "session" as const,
                label: "Session",
                usedPercent,
                resetsAt: "2026-09-03T14:00:00.000Z",
              },
            ],
          },
        }),
    ...overrides,
  };
}

const active = ProviderInstanceId.make("a");

describe("suggestAccountSwitch", () => {
  it("suggests the roomiest signed-in account when the active one is nearly out", () => {
    const hint = suggestAccountSwitch(active, [claude("a", 95), claude("b", 40), claude("c", 10)]);
    expect(hint?.to.instanceId).toBe("c");
    expect(hint).toMatchObject({
      fromUsedPercent: 95,
      toUsedPercent: 10,
      fromResetsAt: "2026-09-03T14:00:00.000Z",
    });
  });

  it("stays quiet while the active account has room", () => {
    expect(suggestAccountSwitch(active, [claude("a", 60), claude("b", 0)])).toBeNull();
  });

  it("stays quiet when the other accounts are no better", () => {
    expect(suggestAccountSwitch(active, [claude("a", 92), claude("b", 85)])).toBeNull();
    expect(suggestAccountSwitch(active, [claude("a", 92), claude("b", 75)])).toBeNull();
  });

  it("skips accounts that are unauthenticated, disabled, of another driver or unmeasured", () => {
    const other = claude("d", 0, { driver: ProviderDriverKind.make("codex") });
    const signedOut = claude("b", 0, { auth: { status: "unauthenticated" } });
    const disabled = claude("c", 0, { enabled: false, status: "disabled" });
    const unmeasured = claude("e", null);
    expect(
      suggestAccountSwitch(active, [claude("a", 99), other, signedOut, disabled, unmeasured]),
    ).toBeNull();
  });

  it("ignores model-scoped windows", () => {
    const scoped = claude("a", null, {
      usageLimits: {
        checkedAt: "2026-09-03T11:00:00.000Z",
        windows: [{ id: "m", kind: "weekly", label: "Fable", modelIds: ["x"], usedPercent: 100 }],
      },
    });
    expect(suggestAccountSwitch(active, [scoped, claude("b", 0)])).toBeNull();
  });

  it("returns null for an unknown active account", () => {
    expect(suggestAccountSwitch(ProviderInstanceId.make("zzz"), [claude("b", 0)])).toBeNull();
  });
});
