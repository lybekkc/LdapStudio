
# AGENTS.md — LdapStudio Codebase Guide

## Architecture Overview

Three distinct layers communicate strictly top-down:

```
app/src/               → React/TypeScript UI (Ant Design, Zustand)
app/src-tauri/src/     → Tauri command handlers + app state (Rust)
crates/ldap-core/src/  → Pure Rust LDAP library (ldap3 wrapper)
```

`ldap-core` is intentionally framework-agnostic — it has no Tauri dependency and can be used standalone. The Tauri layer (`commands.rs`, `state.rs`) is a thin adapter.

## Developer Workflows

**All dev/build commands run from `app/`, not the repo root:**
```bash
cd app
npm install
npm run tauri dev      # hot-reload; first build takes 2–4 min
npm run tauri build    # release bundle → target/release/bundle/
```

**Testing**:
```bash
cargo test --workspace                 # unit tests
cd app && npm test                     # vitest (src/**/__tests__)
# integration tests (skipped unless LDAP_TEST_HOST is set) – see crates/ldap-core/tests/integration.rs
LDAP_TEST_HOST=localhost LDAP_TEST_PORT=3890 cargo test -p ldap-core --test integration
```

**Logging**: Tauri backend emits `tracing` logs. Default filter: `ldap_studio_app=debug,ldap_core=debug`. Override with `RUST_LOG` env var.

**Releasing**: Follow the `release` skill (`.github/skills/release/SKILL.md`). `release.sh` at repo root is the interactive, macOS-only equivalent for humans.

## Adding a Tauri Command (Critical Pattern)

Every new backend command requires **four coordinated changes**:

1. **`crates/ldap-core/src/`** — implement logic on `LdapClient` (if touching LDAP)
2. **`app/src-tauri/src/commands.rs`** — add `#[tauri::command] pub async fn my_command(..., state: State<'_, AppState>) -> Result<T, String>`; always use `.map_err(err_str)` for errors
3. **`app/src-tauri/src/lib.rs`** — register in `tauri::generate_handler![..., my_command]`
4. **`app/src/api/commands.ts`** — add `export const myCommand = (...) => invoke<T>("my_command", { ... })`

Tauri automatically converts `snake_case` Rust params ↔ `camelCase` TypeScript args.

## Type Synchronization

TypeScript types for everything in `crates/ldap-core/src/types.rs` are **generated** with ts-rs into `app/src/generated/` (committed; never edit by hand). After changing a Rust type, regenerate:
```bash
cargo test -p ldap-core --features ts export_bindings
```
`app/src/types.ts` re-exports the generated types and holds frontend-only types. `ConnectionProfile` there is the wire type with `readOnly`/`tls` made optional plus the frontend-only `enterpriseBaseOid`. CI fails if the bindings are stale. Every new serializable type in `types.rs` needs `#[cfg_attr(feature = "ts", derive(ts_rs::TS), ts(export))]`; `u64` fields need `ts(type = "number")`.

## Shared App State (Rust)

`AppState` in `app/src-tauri/src/state.rs` holds one `Session` **per window** (keyed by window label), so each window has an independent LDAP connection. Session-bound commands take `window: tauri::Window, app_state: State<'_, AppState>` and start with `let state = app_state.session(window.label()).await;`. The session is dropped (search cancelled, connection unbound) when its window is destroyed. `Session` fields, all behind `tokio::sync::Mutex`:
- `client: Mutex<Option<LdapClient>>` — the window's LDAP connection; commands call `g.as_mut().ok_or("Not connected")?`
- `tree_cookies: Mutex<HashMap<String, Vec<u8>>>` — per-DN paging cookies for DIT tree
- `search_cancel: Mutex<Option<CancellationToken>>` — replaced per search; call `.cancel()` to abort
- `page_size: Mutex<i32>` — shared by search and tree, set from frontend

New windows are created by `open_new_window` (labels `window-N`, matched by `window-*` in `capabilities/default.json`). It must stay an `async` command — creating windows from sync commands deadlocks on Windows. Each window has its own JS context and Zustand store; the plugin-store files are shared, so writers re-read before modifying and call `broadcast()` from `store/sync.ts` so other windows reload (profiles, saved searches, undo history, entry clipboard).

## Frontend State (Zustand)

Single store `useAppStore` composed in `app/src/store/appStore.ts` from slices in `app/src/store/slices/` (`connection`, `entry`, `search`, `schema`, `undo`, `ui`); each slice is a `SliceCreator<T>` and may call any action on the combined `AppStore` via `get()`. Persistence helpers live in `store/persistence.ts`, reconnect/keepalive timers and `isConnectionError` in `store/connection.ts`. Add new state to the matching slice (or a new slice + `AppStore` intersection in `slices/types.ts`). Key conventions:
- All async actions wrap API calls and call `get().triggerReconnect()` on `isConnectionError(e)`
- **Write guard**: `writeUnlocked` state; components must check this before showing write UI
- Persistence uses `@tauri-apps/plugin-store`: `profiles.json` (shared), `searches-{profileId}.json`, `undo-{profileId}.json` (per profile)
- **Profile passwords are never persisted in `profiles.json`**: `saveProfile` moves them to the OS keychain (`store_profile_password`) and stores an empty password; backend commands that connect with a profile call `secrets::with_stored_password()` to fill it back in
- `ditTreeVersion` is an integer incremented to signal full DIT tree reload without prop drilling

## Undo System

Write operations (`modifyEntry`, `deleteEntry`, `addEntry`, `renameEntry`, `modifySchemaEntry`) in the store **capture inverse operations before executing**, then call `pushUndo()`. Sensitive attributes (`SENSITIVE_ATTRS` set) are never captured in snapshots. Undo records are persisted per-profile and survive app restarts.

## Auto-Reconnect & Keepalive

- Keepalive: `api.ping()` every 30 s; on `isConnectionError` → `triggerReconnect()`
- Reconnect: exponential backoff `[2,4,8,16,30,30,...]` seconds, 10 max attempts
- `isConnectionError()` in `store/connection.ts` lists all known disconnect error strings (including Norwegian "ikke tilkoblet" patterns and LDAP error codes 81/91)

## UI Strings (i18n)

User-facing strings go through `const t = useT()` from `app/src/i18n/useT.ts`. Add the key to `i18n/en.ts` first (it defines `MessageKey`), then to `i18n/nb.ts`; the tests fail if `nb` is missing a key or uses different `{placeholders}`. Language is the persisted `language` setting (`auto` follows the OS locale).

## Key Files

| File | Purpose |
|------|---------|
| `crates/ldap-core/src/client.rs` | Core `LdapClient` — all LDAP operations |
| `crates/ldap-core/src/types.rs` | Shared Rust types (source of truth for types) |
| `crates/ldap-core/src/ldif.rs` | LDIF parser/formatter, `is_operational_attr()` |
| `app/src-tauri/src/commands.rs` | All Tauri command implementations |
| `app/src-tauri/src/state.rs` | `AppState` definition |
| `app/src-tauri/src/lib.rs` | Command registration + plugin setup |
| `app/src/api/commands.ts` | TypeScript wrappers for all `invoke()` calls |
| `app/src/types.ts` | Re-exports generated types (`app/src/generated/`) + frontend-only types |
| `app/src/store/appStore.ts` | Composes the Zustand slices into `useAppStore` |
| `app/src/store/slices/` | Store slices (connection, entry, search, schema, undo, ui) |
| `app/src/store/persistence.ts` | plugin-store persistence, keychain-safe profiles, `SENSITIVE_ATTRS` |
| `crates/ldap-core/src/tunnel.rs` | SSH tunnel (system `ssh -L`) used by `LdapClient::connect` |
| `app/src-tauri/src/updater.rs` | Updater commands; disabled while `plugins.updater.pubkey` is empty |
| `app/src/i18n/` | UI strings: `en.ts` (source keys), `nb.ts`, `useT()` hook |

