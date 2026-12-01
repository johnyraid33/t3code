import {
  isProviderAvailable,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";

/** The active account is considered tight from this share of a window used. */
const ACCOUNT_SWITCH_USED_THRESHOLD = 90;
/** A suggested account must have at least this much more room than the active one. */
const ACCOUNT_SWITCH_MIN_GAIN = 25;
/** A suggested account must itself stay under this share used. */
const ACCOUNT_SWITCH_CANDIDATE_MAX_USED = 70;

export interface AccountSwitchHint {
  readonly from: ServerProvider;
  readonly to: ServerProvider;
  readonly fromUsedPercent: number;
  readonly toUsedPercent: number;
  /** When the tightest window of the active account refills, if known. */
  readonly fromResetsAt: string | null;
}

/** Tightest account-wide window; model-scoped windows do not describe the whole account. */
function tightestUsedPercent(provider: ServerProvider): {
  readonly usedPercent: number;
  readonly resetsAt: string | null;
} | null {
  const limits = provider.usageLimits;
  if (limits === undefined || limits.unavailable !== undefined) return null;
  let best: { usedPercent: number; resetsAt: string | null } | null = null;
  for (const window of limits.windows) {
    if (window.modelIds !== undefined && window.modelIds.length > 0) continue;
    if (window.kind !== "session" && window.kind !== "weekly") continue;
    if (best === null || window.usedPercent > best.usedPercent) {
      best = { usedPercent: window.usedPercent, resetsAt: window.resetsAt ?? null };
    }
  }
  return best;
}

/**
 * Suggests another signed-in account of the same provider when the active one is nearly out of
 * quota. It only suggests; the user switches by hand. Returns null when no account is clearly
 * better, so nothing nags while all accounts are equally loaded.
 */
export function suggestAccountSwitch(
  activeInstanceId: ProviderInstanceId,
  providers: readonly ServerProvider[],
): AccountSwitchHint | null {
  const from = providers.find((provider) => provider.instanceId === activeInstanceId);
  if (from === undefined) return null;
  const fromLimit = tightestUsedPercent(from);
  if (fromLimit === null || fromLimit.usedPercent < ACCOUNT_SWITCH_USED_THRESHOLD) return null;

  let best: { provider: ServerProvider; usedPercent: number } | null = null;
  for (const candidate of providers) {
    if (candidate.instanceId === from.instanceId || candidate.driver !== from.driver) continue;
    if (!candidate.enabled || candidate.status === "disabled" || candidate.status === "error")
      continue;
    if (!isProviderAvailable(candidate) || candidate.auth.status !== "authenticated") continue;
    const limit = tightestUsedPercent(candidate);
    if (limit === null) continue;
    if (limit.usedPercent > ACCOUNT_SWITCH_CANDIDATE_MAX_USED) continue;
    if (fromLimit.usedPercent - limit.usedPercent < ACCOUNT_SWITCH_MIN_GAIN) continue;
    if (best === null || limit.usedPercent < best.usedPercent) {
      best = { provider: candidate, usedPercent: limit.usedPercent };
    }
  }
  if (best === null) return null;
  return {
    from,
    to: best.provider,
    fromUsedPercent: Math.round(fromLimit.usedPercent),
    toUsedPercent: Math.round(best.usedPercent),
    fromResetsAt: fromLimit.resetsAt,
  };
}
