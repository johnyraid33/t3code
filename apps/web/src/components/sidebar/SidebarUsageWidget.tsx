import { useAtomValue } from "@effect/atom-react";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { collectLimitAccounts, type LimitAccount } from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { memo, useEffect, useState } from "react";

import { environmentPresentations } from "../../state/presentation";
import { providerClients } from "../settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { barColor } from "../usage/UsageLimits";

const REFRESH_MS = 60_000;

/** The account-wide windows: the 5-hour session and the weekly one, not per-model sub-limits. */
function pickWindows(account: LimitAccount): ServerProviderUsageWindow[] {
  const shared = account.limits.windows.filter((window) => !window.modelIds?.length);
  const session = shared.find((window) => window.kind === "session");
  const weekly = shared.find((window) => window.kind === "weekly");
  const picked = [session, weekly].filter((window) => window !== undefined);
  return picked.length > 0 ? picked : shared.slice(0, 2);
}

function accountName(account: LimitAccount): string {
  const driver = providerClients.get(account.driver)?.label ?? String(account.driver);
  return account.displayName?.trim() || account.email?.split("@")[0] || driver;
}

function severityColor(usedPercent: number, base: string): string {
  if (usedPercent >= 90) return "var(--color-destructive, #ef4444)";
  if (usedPercent >= 70) return "var(--color-warning, #f59e0b)";
  return base;
}

function UsageBar({
  window,
  base,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly base: string;
}) {
  const used = Math.round(window.usedPercent);
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{
            width: `${Math.min(100, Math.max(used, 2))}%`,
            background: severityColor(used, base),
          }}
        />
      </div>
      <span className="w-8 shrink-0 text-right text-3xs text-muted-foreground tabular-nums">
        {used}%
      </span>
    </div>
  );
}

/** Always-visible usage of every signed-in account. Click opens the Usage page. */
export const SidebarUsageWidget = memo(function SidebarUsageWidget() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer that re-reads the clock so reset countdowns stay current while mounted
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  const rows = collectLimitAccounts(presentations).flatMap((account) => {
    const windows = pickWindows(account);
    return windows.length > 0 ? [{ account, windows }] : [];
  });
  if (rows.length === 0) return null;

  const tooltip = (
    <div className="flex flex-col gap-1.5">
      {rows.map(({ account, windows }) => (
        <div key={account.key} className="flex flex-col">
          <span className="font-medium">{accountName(account)}</span>
          {windows.map((window) => {
            const left = gt("{remaining}% left", {
              remaining: 100 - Math.round(window.usedPercent),
            });
            const resetsIn = formatResetsIn(window, now, messages, "in");
            return (
              <span key={window.id} className="text-muted-foreground">
                {[window.label, left, resetsIn].filter(Boolean).join(" · ")}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={gt("Usage limits")}
          onClick={() => void navigate({ to: "/usage" })}
          className="flex w-full cursor-pointer flex-col gap-1.5 rounded-lg bg-sidebar-control-surface px-2.5 py-2 text-left transition-colors outline-none hover:bg-sidebar-row-hover focus-visible:bg-sidebar-row-hover"
        >
          {rows.map(({ account, windows }) => {
            const base =
              normalizeProviderAccentColor(account.accentColor) ?? barColor(account.driver);
            return (
              <div key={account.key} className="flex flex-col gap-0.5">
                <span className="truncate text-2xs font-medium text-sidebar-foreground">
                  {accountName(account)}
                </span>
                {windows.map((window) => (
                  <UsageBar key={window.id} window={window} base={base} />
                ))}
              </div>
            );
          })}
        </button>
      }
      label={tooltip}
    />
  );
});
