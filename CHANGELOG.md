# Changelog

All notable changes to LDAP Studio are documented here.
Format based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [Unreleased]

## [0.12.1] - 2026-12-01

### Security
- Resolved all open Dependabot alerts:
  - **ldap3 0.12 / rustls 0.23.** Replaces rustls 0.21, ring 0.16 and rustls-webpki 0.101, which had known vulnerabilities. Uses the `ring` crypto provider.
  - **Updater no longer pulls in the vulnerable `zip` crate.** Its zip feature is unused with v2 updater artifacts.
  - **tauri 2.13** (gtk 0.19 / glib 0.22) via `cargo update`.
  - **vite 8.4, vitest 4.1 and refreshed transitive npm packages** (tinypool, postcss, browserslist and others).
  - **xlsx 0.20.3** from the official SheetJS CDN, because npm has no patched release.

## [0.12.0] - 2026-12-01

### Security
- **Profile passwords moved to the OS credential store** — macOS Keychain, Windows Credential Manager and Linux Secret Service. Passwords are no longer written to `profiles.json`; existing plaintext passwords are migrated automatically on startup. Falls back to the old behaviour if no credential store is available
- When editing a saved profile the password field may be left blank to keep the stored password

### Added
- UI language setting (English / Norsk bokmål, "Auto" follows the system locale): toolbar, settings, command palette, connection dialog, shortcuts, live updates and update notifications are translated; antd components use the matching locale
- In-app updates (`tauri-plugin-updater`): optional startup check, "Check for updates" in settings and the command palette, signed download with progress and restart; disabled until a signing public key is configured, CI produces updater bundles only when the signing secret exists
- SSH tunnel per profile: spawns the system `ssh -N -L` (key/agent auth, `accept-new` host keys), closes it with the connection; TLS certificates are still verified against the real LDAP host name
- Live updates: optional polling of `modifyTimestamp` (`whenChanged` on AD) under the active base; toolbar badge lists entries changed by others and the entry view warns when the open entry changes on the server
- Subtree sync: push or pull a subtree between profiles with a dry-run plan (add parents-first, modify, optional delete children-first), DN-value rebasing, ignore list, per-item selection and results; binary attributes are reported and never touched
- Server status window: root DSE with named extensions/controls, `cn=monitor` metrics with auto-refresh and per-second rates (OpenLDAP, 389-DS/OpenDJ), and contextCSN replication comparison across profiles
- Set-password dialog: server-side Password Modify extended operation (RFC 3062, incl. server-generated passwords) or client-side SSHA hashing, random generator and strength meter; rootDSE supportedExtension/supportedControl are now read
- **Group manager** — new *Members* / *Groups* view on entries: add members by searching names, uids or e-mail; remove members (guards the last required `member`); see effective members through nested groups (cycle-safe); for users, list and edit group memberships (groupOfNames, groupOfUniqueNames, posixGroup/memberUid, Active Directory)
- **Entry templates** in *Create new entry* — built-in user, POSIX user, group and OU templates (only shown when the server schema supports them) with auto-derived cn/uid/homeDirectory, syntax validation (DN, e-mail, numbers, paths), and *Save as template* for your own templates (passwords never stored)
- **Command palette** (⌘K / Ctrl+K) — fuzzy-search all commands, saved searches and connection profiles; type a name to find entries in the directory or paste a DN to jump straight to it
- **Large result sets** — search results are virtualized (smooth with 100k+ entries) and the next page loads automatically when scrolling to the end; new sort selector uses the server-side sort control (RFC 2891) and falls back to local sorting when the server does not support it
- **Faster startup** — vendor libraries split into cacheable chunks; Schema, Compare, LDIF/CSV export and Help are loaded on demand (initial app chunk 1.9 MB → 170 kB, xlsx no longer loaded at startup)
- **Security & status view** — new tab in entry details that interprets account state for OpenLDAP ppolicy, 389-DS/RHDS and Active Directory (locked / disabled / must change password, failed logins, expiry, with dates), offers one-click Unlock / Lock / Enable / Disable / Force password change (with undo), lists group memberships, parses `aci` and `olcAccess` rules into readable allow/deny rows, and shows entry metadata (created/modified by/at, UUID, …)
- **Bulk modify** — select search results (shift-click for ranges) and add / replace / delete attribute values on all of them at once; supports per-entry `{{attr}}` placeholders, skips changes that are already in place, shows a per-entry plan and LDIF preview before applying, can be stopped mid-run, and records an undo entry for every modified entry
- **Visual filter builder** — edit filters as a tree of nested AND / OR / NOT groups with schema-aware attribute and objectClass autocomplete, date pickers for GeneralizedTime attributes and correct RFC 4515 value escaping; existing filters are parsed back into the tree, and invalid filter syntax is highlighted in the search field
- **Compare entry across servers** — diff an entry against the same DN on another profile (DN is re-rooted to the other profile's base DN), see attributes that differ / exist on only one side, and pull selected attributes into the current entry (with undo)
- **Multiple windows** — open a new window (toolbar button or ⌘/Ctrl+Shift+N) with its own independent connection to browse several servers side by side; the window title shows the connected profile, and the entry clipboard works across windows (copy from one server, paste into another)
- **TLS options per profile** — extra CA certificate, client certificate + key (mutual TLS), and "skip verification" for test servers
- **SASL EXTERNAL** — bind with a TLS client certificate
- **SASL GSSAPI (Kerberos)** — on Windows (SSPI) and Linux (MIT krb5); not available on macOS

### Fixed
- Undo snapshots for modifications of an entry other than the selected one were taken from the selected entry; multi-valued ADD/DELETE now get value-level inverses
- LDIF import accepted only `attr: value`; `attr:value` (no space, allowed by RFC 2849) is now parsed too

### Developer
- Split the 1000-line Zustand store into slices (`store/slices/`) plus `persistence.ts`/`connection.ts`; extracted SearchView and EntryDetails sub-components into `components/search/` and `components/entry/`; unit tests for entry modification diffing
- Unit tests for the LDIF parser/formatter and schema parsers, an opt-in integration test suite against a real LDAP server (`crates/ldap-core/tests/integration.rs`), and vitest for frontend utilities (`npm test`)
- TypeScript types are generated from the Rust types with ts-rs (`app/src/generated/`); CI checks they are up to date
- CI workflow (`ci.yml`): clippy (`-D warnings`) + tests on macOS/Windows/Linux, typecheck + vitest, and integration tests against an OpenLDAP service container

### Changed
- The old "SASL PLAIN" option was really a simple bind; existing profiles are migrated to Simple Bind

---

## [0.9.0] - 2026-06-14

### Added
- **Enterprise base OID (PEN) per connection profile** — enter your IANA Private Enterprise Number prefix (e.g. `1.3.6.1.4.1.53391`) in the connection form; object classes and attributes whose OID starts with that prefix are marked as custom. Visual breakdown in the help text explains the OID structure and links to the IANA Enterprise Numbers registry
- **Help system** — 📖 button in the toolbar (and `F1` shortcut) opens a 6-tab reference: Getting Started, Browser, Search, Schema, Import/Export, Shortcuts
- **Custom schema LDIF export** — "Export custom schema" button in the Schema Browser toolbar generates a ready-to-import LDIF file with all your custom attribute types and object classes (in dependency order). Preview the LDIF in-app, copy to clipboard or save directly to a `.ldif` file

### Fixed
- **Page size button** — `window.prompt()` is blocked in Tauri's WebView; replaced with an Ant Design Popover + InputNumber so changing the page size actually works
- **Enterprise OID validation fires too early** — `validateTrigger` changed to `onBlur` so the "invalid OID" error no longer shows while you are still typing

### Changed
- **Full English UI** — all Norwegian text in the application has been translated to English (component labels, tooltips, error messages, help text, placeholders)
- Enterprise OID field placeholder and help text now clearly explain that the PEN root (e.g. `1.3.6.1.4.1.NNNNN`) should be entered, not a deeper sub-arc; the Schema Browser banner shows the active matching pattern (`OIDs starting with prefix.*`)

---

## [0.8.0] - 2026-06-14

### Added
- **Custom schema detection** — object classes and attribute types that don't belong to known standards (X.500, inetOrgPerson, OpenLDAP, etc.) are marked with an orange `custom` badge in the Schema Browser
- **"Custom only" toggle** in the Schema Browser — filter the list to show only your own OC/AT definitions
- **Enterprise OID arc (PEN) support** — set your IANA Private Enterprise Number base OID in the connection profile; `custom` badges and the "Custom only" filter then apply exclusively to OIDs under your own arc instead of all third-party OIDs
- **PEN banner** in the Schema Browser shows the active enterprise arc when one is configured
- **Auto-suggest next OID** — a 💡 button next to the OID field in the ObjectClass and AttributeType editors automatically proposes the next available OID under your enterprise arc

---

## [0.7.0] - 2026-06-14

### Added
- **Edit saved searches** — pencil icon on each saved search opens the modal pre-filled; supports changing name, filter, base DN and scope
- **Auto-generated search name** — if you leave the name field blank when saving, a readable name is generated from the filter and base DN (e.g. `objectClass=person @ ou=Personer`)
- **DN browser button** in the save/edit search modal — browse the DIT tree to pick a base DN without typing
- Filter and base DN are now fully editable in the save/edit modal

### Fixed
- Save search (star icon) did nothing — `SaveSearchModal` was placed inside `<Splitter>` which silently ignores non-Panel children; moved outside the Splitter
- Edit saved search modal did not pre-fill values — replaced `useEffect`+`setFieldsValue` pattern with `key`-based remount and `initialValues` for reliable form population
- Production build failed after Vite 8 upgrade — `minify: "esbuild"` requires esbuild to be installed separately in Vite 8; changed to `minify: true` (uses built-in OXC minifier)
- Updated macOS build target from `safari13` (2019) to `safari15` to match Tauri 2 minimum requirements

### Changed
- **React 18 → 19**, **Vite 6 → 8**, **@vitejs/plugin-react 4 → 6** — no breaking changes in application code
- Rust patch dependency updates (wasm-bindgen, time, memchr, etc.)

---

## [0.6.0] - 2026-06-12

### Added
- Profile name shown as a **colored badge** in the toolbar — each profile gets a stable, automatically assigned color so it is easy to tell environments apart at a glance
- Window title updates to `«Profile name» — LDAP Studio` when connected, making it easy to distinguish multiple running instances (e.g. in the macOS Dock)
- Server Info popover (ℹ) now shows profile name, host:port and active base DN
- **F5** keyboard shortcut refreshes the DIT tree; a refresh button (↺) is also available in the tree toolbar
- **Saved searches are now per connection profile** — stored in `searches-{profileId}.json`, loaded on connect and cleared on disconnect (same pattern as undo history)

### Fixed
- DIT tree did not recover after deleting an entry — the parent node now automatically reloads its children immediately after a deletion instead of leaving the tree empty

---

## [0.5.0] - 2026-06-12

### Added
- DIT tree now shows **all naming contexts as root nodes** — matches Apache Directory Studio behaviour; servers with multiple roots (e.g. `dc=prodreg,dc=no`, `ou=am-config`, `ou=identities`) are all visible and browsable at the same time
- Clickable naming contexts in the Server Info popover — switch the active base DN (used for search defaults) without reconnecting
- LDIF import now writes a `.log` file next to the imported file (Apache Directory Studio convention) — one line per entry with result code and error message
- `defaultNamingContext` fallback when reading rootDSE — improves compatibility with Active Directory

### Fixed
- LDIF import silently succeeded even when LDAP operations failed (rc=68 entryAlreadyExists, rc=53, etc.) — result codes are now properly checked and surfaced per entry
- LDIF import could not read files outside the app bundle — Tauri filesystem scope now covers home, downloads, desktop and documents directories
- DIT tree did not refresh after LDIF import completed
- `namingContexts` was not found on servers that return LDAP attribute names in lowercase — all rootDSE attribute lookups are now case-insensitive

### Changed
- Active base DN auto-detection now prefers `dc=` style naming contexts (domain roots) over `ou=` and other types when a server reports multiple contexts

---

## [0.4.1] - 2026-06-12

### Fixed
- White screen crash when clicking certain DIT tree nodes — React hooks were called after early returns in `EntryDetails`, violating Rules of Hooks

### Changed
- Custom SVG app icon (LDAP tree + magnifying glass with blue/indigo gradient) replaces default Tauri icon on all platforms
- Toolbar logo updated to use the same SVG icon component

---

## [0.4.0] - 2026-06-12

### Added
- Undo/redo history per connection profile — stored locally in `undo-{profileId}.json`, survives restarts
  - Tracks: modify, delete, create, rename/move and schema changes
  - Password attributes are excluded from snapshots
  - History panel accessible from toolbar (clock icon with badge count)
- Rename / Move entry (LDAP ModifyDN) — change RDN and/or move to a new parent DN
  - Live DN preview in modal
  - DN browser button to pick new parent visually
  - Undo support
- Schema undo support — ObjectClass and AttributeType create/modify/delete are now tracked in undo history
- Keyboard shortcuts (`⌘/Ctrl+Z` undo, `⌘/Ctrl+H` history, `⌘/Ctrl+1/2/3` tabs, `⌘/Ctrl+E` edit, `⌘/Ctrl+S` save, `?` show shortcuts)
- Copy/Paste entries — copy a selected entry to an in-memory clipboard and paste it as a new entry
  - Passwords and server-generated attributes are excluded from the clipboard
  - Toolbar shows a visual indicator when clipboard is occupied (golden icon + tooltip with source DN)
  - `⌘/Ctrl+C` copies the selected entry; `⌘/Ctrl+V` opens New Entry drawer pre-filled with clipboard data
  - RDN value is intentionally left blank so the user must provide a unique value

---

## [0.2.0] - 2026-06-12

### Added
- Native file save/open dialogs for LDIF, CSV and Excel export/import
- Last used export/import directory is persisted between sessions
- DN browser button on Base DN field in all export dialogs — browse the DIT tree visually instead of typing the DN manually

### Changed
- Dropped macOS Intel (x86_64) build — Apple Silicon only for macOS

---

## [0.1.0] - 2026-06-12

### Added
- Initial release
- DIT tree browser with lazy loading and pagination
- Entry details with attribute view
- LDAP search with filtering and pagination
- Schema browser (ObjectClass, AttributeType, Syntaxes, Matching Rules)
- Create, edit and delete LDAP entries
- LDIF export and import with dry-run support
- CSV and Excel (.xlsx) export with configurable columns
- Schema editor (ObjectClass and AttributeType via LDAP modify)
- Auto-reconnect on VPN/network drop (keepalive + exponential backoff)
- Read-only connection profiles with temporary unlock
- objectClass add/remove directly in edit mode
- Schema-based completion hints in edit mode
- Sibling analysis for hints about missing attributes
- RDN pattern detection (UUID, number, email) when creating entries
- Password attribute support with SSHA/SSHA256/SSHA512 hashing
- Connection profiles with persistence
- Settings (page size, OC display, splitter sizes)

