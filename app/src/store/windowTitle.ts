import { getCurrentWindow } from "@tauri-apps/api/window";

const BASE_TITLE = "LDAP Studio";

/** Show the connected profile in the OS window title so windows are distinguishable. */
export function setWindowTitle(profileName: string | null) {
  const title = profileName ? `${profileName} — ${BASE_TITLE}` : BASE_TITLE;
  void getCurrentWindow().setTitle(title).catch(() => {});
}
