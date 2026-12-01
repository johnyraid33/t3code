import {
  AuthProvidersManageScope,
  ProviderDriverKind,
  ProviderInstanceId,
  type EnvironmentId,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { randomUUID } from "../../lib/utils";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Input } from "../ui/input";
import { WizardFooter, WizardHeader, WizardPanel, WizardPopup } from "../ui/wizard";
import { MultipleAccountsNote } from "./MultipleAccountsNote";
import { SettingsRow } from "./settingsLayout";

const CLAUDE_DRIVER_KIND = ProviderDriverKind.make("claudeAgent");

/** `Work account` -> `work_account`; never empty. */
export function claudeAccountSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug.length > 0 ? slug : "account";
}

/** A config directory no other Claude instance in this environment already uses. */
export function claudeAccountHomePath(name: string, takenPaths: ReadonlySet<string>): string {
  const base = `~/.claude_${claudeAccountSlug(name)}`;
  if (!takenPaths.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}_${suffix}`;
    if (!takenPaths.has(candidate)) return candidate;
  }
}

export function claudeLoginCommand(homePath: string): string {
  return `CLAUDE_CONFIG_DIR=${homePath} claude auth login`;
}

/**
 * Two steps: name the account (T3 picks its own config directory), then sign in from a terminal
 * while this page watches the instance and closes itself once Claude reports it signed in.
 */
export function AddClaudeAccountDialog({
  environmentId,
  onClose,
  onAccountCreated,
}: {
  readonly environmentId: EnvironmentId;
  readonly onClose: () => void;
  readonly onAccountCreated?:
    | ((instanceId: ProviderInstanceId, displayName: string) => void)
    | undefined;
}) {
  const gt = useGT();
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const settings = useEnvironmentSettings(environmentId);
  const providers = useAtomValue(serverEnvironment.providersValueAtom(environmentId));
  const update = useAtomCommand(serverEnvironment.updateSettings, "Add Claude account");
  const [name, setName] = useState(() =>
    gt("Work", { $context: "default name for a second Claude account" }),
  );
  const [created, setCreated] = useState<{
    readonly instanceId: ProviderInstanceId;
    readonly displayName: string;
    readonly homePath: string;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const { copyToClipboard, isCopied } = useCopyToClipboard();

  const provider = providers?.find((candidate) => candidate.instanceId === created?.instanceId);
  const signedIn = provider?.auth.status === "authenticated";

  const createAccount = async () => {
    if (pending || !name.trim() || !readEnvironmentScope(environmentId, AuthProvidersManageScope))
      return;
    setPending(true);
    const takenPaths = new Set(
      Object.values(settings.providerInstances ?? {}).flatMap((instance) => {
        const homePath = (instance.config as { readonly homePath?: unknown } | undefined)?.homePath;
        return typeof homePath === "string" && homePath.trim() ? [homePath.trim()] : [];
      }),
    );
    const homePath = claudeAccountHomePath(name, takenPaths);
    const displayName = `Claude - ${name.trim()}`;
    const instanceId = ProviderInstanceId.make(`claudeAgent_${randomUUID()}`);
    const result = await update({
      environmentId,
      input: {
        patch: {
          providerInstances: {
            ...settings.providerInstances,
            [instanceId]: {
              driver: CLAUDE_DRIVER_KIND,
              displayName,
              enabled: true,
              config: { enabled: true, homePath },
            },
          },
        },
      },
    });
    if (result._tag === "Success") {
      onAccountCreated?.(instanceId, displayName);
      setCreated({ instanceId, displayName, homePath });
    }
    setPending(false);
  };

  const command = created ? claudeLoginCommand(created.homePath) : "";

  return (
    <Dialog
      open={!signedIn}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open && signedIn) onClose();
      }}
    >
      <WizardPopup size="wide">
        <WizardHeader
          title={created ? created.displayName : gt("Add Claude account")}
          description={
            created
              ? gt("Step 2 of 2 · Sign in")
              : gt("Step 1 of 2 · Each account keeps its own sign-in and limits.")
          }
        />
        <WizardPanel>
          {created ? (
            <div className="grid gap-3">
              <SettingsRow
                title={gt("Sign in to the other account")}
                description={gt(
                  "Run this in a terminal on the machine that runs T3 Code, and sign in with the account you want to add. This page notices when you are done.",
                )}
              />
              <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2">
                <code className="min-w-0 flex-1 break-all font-mono text-xs">{command}</code>
                <Button
                  variant="outline"
                  size="xs"
                  aria-label={gt("Copy sign-in command")}
                  onClick={() => copyToClipboard(command, undefined)}
                >
                  {isCopied ? (
                    <CheckIcon className="size-3.5" />
                  ) : (
                    <CopyIcon className="size-3.5" />
                  )}
                  {isCopied ? gt("Copied") : gt("Copy")}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground" role="status">
                {gt("Waiting for sign-in…")}
              </p>
            </div>
          ) : (
            <form
              id="add-claude-account"
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void createAccount();
              }}
            >
              <SettingsRow
                title={gt("Account name")}
                description={gt("Shown in the provider list, model picker and Usage.")}
                control={
                  <Input
                    aria-label={gt("Account name")}
                    value={name}
                    disabled={pending}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={gt("e.g. Personal or Work")}
                  />
                }
              />
              <MultipleAccountsNote environmentId={environmentId} driver={CLAUDE_DRIVER_KIND} />
            </form>
          )}
        </WizardPanel>
        <WizardFooter>
          {created ? (
            <Button variant="outline" onClick={onClose}>
              <T>Finish later</T>
            </Button>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={onClose}>
                <T>Cancel</T>
              </Button>
              <Button
                type="submit"
                form="add-claude-account"
                disabled={pending || !name.trim() || !canManageProviders}
              >
                {pending ? gt("Adding account…") : gt("Continue")}
              </Button>
            </>
          )}
        </WizardFooter>
      </WizardPopup>
    </Dialog>
  );
}
