use ldap_core::LdapClient;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

/// Per-window LDAP session. Each window owns an independent connection, so
/// several servers can be browsed side by side.
pub struct Session {
    pub client:        Mutex<Option<LdapClient>>,
    /// Replaced at the start of each search; cancel() to abort
    pub search_cancel: Mutex<Option<CancellationToken>>,
    /// Per-DN paging cookies for DIT tree browsing
    pub tree_cookies:  Mutex<HashMap<String, Vec<u8>>>,
    /// Page size for both search and tree — set by frontend
    pub page_size:     Mutex<i32>,
}

impl Session {
    fn new() -> Self {
        Self {
            client:        Mutex::new(None),
            search_cancel: Mutex::new(None),
            tree_cookies:  Mutex::new(HashMap::new()),
            page_size:     Mutex::new(100),
        }
    }
}

/// Shared application state managed by Tauri
pub struct AppState {
    /// Sessions keyed by window label
    sessions:          Mutex<HashMap<String, Arc<Session>>>,
    pub profiles:      Mutex<HashMap<String, ldap_core::ConnectionProfile>>, // kept for potential future server-side profile cache
}

impl AppState {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            profiles: Mutex::new(HashMap::new()),
        }
    }

    /// Get (or lazily create) the session belonging to a window.
    pub async fn session(&self, window_label: &str) -> Arc<Session> {
        self.sessions
            .lock()
            .await
            .entry(window_label.to_string())
            .or_insert_with(|| Arc::new(Session::new()))
            .clone()
    }

    /// Drop a window's session, cancelling any running search and unbinding.
    pub async fn remove_session(&self, window_label: &str) {
        let Some(session) = self.sessions.lock().await.remove(window_label) else { return };
        if let Some(tok) = session.search_cancel.lock().await.take() {
            tok.cancel();
        }
        let client = session.client.lock().await.take();
        if let Some(mut client) = client {
            let _ = client.disconnect().await;
        }
    }
}

/// Helper: map any error to a String for Tauri command results
pub fn err_str<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}
