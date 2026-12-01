import { describe, expect, it } from "vite-plus/test";

import {
  claudeAccountHomePath,
  claudeAccountSlug,
  claudeLoginCommand,
} from "./AddClaudeAccountDialog";

describe("Claude account wizard helpers", () => {
  it("slugs names into a safe directory suffix", () => {
    expect(claudeAccountSlug("Work Account")).toBe("work_account");
    expect(claudeAccountSlug("  ../Ünï/x  ")).toBe("n_x");
    expect(claudeAccountSlug("???")).toBe("account");
  });

  it("picks a config directory no other instance uses", () => {
    expect(claudeAccountHomePath("Work", new Set())).toBe("~/.claude_work");
    expect(claudeAccountHomePath("Work", new Set(["~/.claude_work"]))).toBe("~/.claude_work_2");
    expect(claudeAccountHomePath("Work", new Set(["~/.claude_work", "~/.claude_work_2"]))).toBe(
      "~/.claude_work_3",
    );
  });

  it("builds the sign-in command for that directory", () => {
    expect(claudeLoginCommand("~/.claude_work")).toBe(
      "CLAUDE_CONFIG_DIR=~/.claude_work claude auth login",
    );
  });
});
