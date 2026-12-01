import type { ThreadId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { threadLinkMatcher } from "../ThreadLinkPicker.logic";
import {
  Command,
  CommandDialog,
  CommandDialogPopup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";

export function SidebarThreadParentPicker({
  candidates,
  onClose,
  onSelect,
}: {
  candidates: readonly { readonly id: ThreadId; readonly title: string }[];
  onClose: () => void;
  onSelect: (id: ThreadId) => Promise<boolean>;
}) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const match = threadLinkMatcher(query);
  const visible = candidates.filter((thread) => match(thread.title));

  async function select(id: ThreadId) {
    if (pending) return;
    setPending(true);
    if (await onSelect(id)) onClose();
    else setPending(false);
  }

  return (
    <CommandDialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <CommandDialogPopup aria-label={gt("Move under…")}>
        <Command mode="none" value={query} onValueChange={setQuery}>
          <CommandInput placeholder={gt("Search threads")} disabled={pending} />
          <CommandList className="max-h-80 overflow-y-auto" aria-busy={pending}>
            {visible.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                <T>No active threads found.</T>
              </div>
            ) : (
              visible.map((thread) => (
                <CommandItem
                  key={thread.id}
                  value={thread.id}
                  disabled={pending}
                  onClick={() => void select(thread.id)}
                >
                  <span className="truncate">{thread.title || gt("Untitled thread")}</span>
                </CommandItem>
              ))
            )}
          </CommandList>
        </Command>
      </CommandDialogPopup>
    </CommandDialog>
  );
}
