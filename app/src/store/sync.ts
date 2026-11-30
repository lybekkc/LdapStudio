import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

// Several windows share the same plugin-store files. Writers re-read before
// modifying and then broadcast, so other windows can refresh their in-memory copy.

export type SyncKind = "profiles" | "searches" | "undo" | "clipboard";

interface SyncPayload { kind: SyncKind; profileId?: string; data?: unknown; source: string }

const SYNC_EVENT = "store-sync";

function ownLabel(): string {
  try { return getCurrentWindow().label; } catch { return "main"; }
}

export function broadcast(kind: SyncKind, profileId?: string, data?: unknown) {
  void emit(SYNC_EVENT, { kind, profileId, data, source: ownLabel() } satisfies SyncPayload)
    .catch((e) => console.warn("store-sync emit failed:", e));
}

export function onRemoteChange(handler: (kind: SyncKind, profileId?: string, data?: unknown) => void) {
  const me = ownLabel();
  return listen<SyncPayload>(SYNC_EVENT, ({ payload }) => {
    if (payload.source !== me) handler(payload.kind, payload.profileId, payload.data);
  });
}
