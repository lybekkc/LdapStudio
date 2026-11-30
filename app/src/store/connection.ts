// ─── Reconnect helpers (module-level timers) ────────────────────────────────

export const RECONNECT_DELAYS = [2, 4, 8, 16, 30, 30, 30, 30, 30, 30]; // seconds
export const MAX_RECONNECT_ATTEMPTS = RECONNECT_DELAYS.length;

export const timers = {
  reconnectTimeout:  null as ReturnType<typeof setTimeout>  | null,
  countdownInterval: null as ReturnType<typeof setInterval> | null,
  keepaliveInterval: null as ReturnType<typeof setInterval> | null,
};

export function clearReconnectTimers() {
  if (timers.reconnectTimeout)  { clearTimeout(timers.reconnectTimeout);   timers.reconnectTimeout  = null; }
  if (timers.countdownInterval) { clearInterval(timers.countdownInterval); timers.countdownInterval = null; }
}

export function clearKeepalive() {
  if (timers.keepaliveInterval) { clearInterval(timers.keepaliveInterval); timers.keepaliveInterval = null; }
}

/** Returns true when the error string looks like a dropped connection */
export function isConnectionError(e: unknown): boolean {
  const msg = String(e).toLowerCase();
  return (
    msg.includes("not connected") ||
    msg.includes("connection refused") ||
    msg.includes("broken pipe") ||
    msg.includes("connection reset") ||
    msg.includes("connection was closed") ||
    msg.includes("eof") ||
    msg.includes("transport") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("ldap error 81") ||  // SERVER_DOWN
    msg.includes("ldap error 91") ||   // CONNECT_ERROR
    msg.includes("channel closed") ||  // ldap3: connection channel dropped
    msg.includes("op send error")      // ldap3: send on closed connection
  );
}
