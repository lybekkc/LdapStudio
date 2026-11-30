//! Profile passwords in the OS credential store
//! (macOS Keychain, Windows Credential Manager, Linux Secret Service).
//! Entries are keyed by profile id so passwords never need to be written to `profiles.json`.

use keyring::{Entry, Error as KeyringError};
use ldap_core::{AuthMethod, ConnectionProfile};

const SERVICE: &str = "com.ldapstudio.app";

fn entry(profile_id: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, profile_id).map_err(|e| e.to_string())
}

async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

pub async fn set_password(profile_id: String, password: String) -> Result<(), String> {
    blocking(move || entry(&profile_id)?.set_password(&password).map_err(|e| e.to_string())).await
}

pub async fn get_password(profile_id: String) -> Result<Option<String>, String> {
    blocking(move || match entry(&profile_id)?.get_password() {
        Ok(p) => Ok(Some(p)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    })
    .await
}

pub async fn delete_password(profile_id: String) -> Result<(), String> {
    blocking(move || match entry(&profile_id)?.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    })
    .await
}

/// If the profile carries no password, fill it in from the credential store.
pub async fn with_stored_password(mut profile: ConnectionProfile) -> ConnectionProfile {
    let slot = match &mut profile.auth {
        AuthMethod::SimpleBind { password, .. } | AuthMethod::SaslPlain { password, .. } => password,
        AuthMethod::Anonymous => return profile,
    };
    if slot.is_empty() {
        match get_password(profile.id.clone()).await {
            Ok(Some(p)) => *slot = p,
            Ok(None) => {}
            Err(e) => tracing::warn!("Could not read password from OS keychain: {e}"),
        }
    }
    profile
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Touches the real OS keychain – run manually: `cargo test -p ldap-studio-app -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn keychain_roundtrip() {
        let id = format!("test-{}", std::process::id());
        let profile = ConnectionProfile {
            id: id.clone(),
            auth: AuthMethod::SimpleBind { bind_dn: "cn=x".into(), password: String::new() },
            ..Default::default()
        };

        set_password(id.clone(), "s3cret".into()).await.unwrap();
        let hydrated = with_stored_password(profile.clone()).await;
        assert!(matches!(hydrated.auth, AuthMethod::SimpleBind { ref password, .. } if password == "s3cret"));

        delete_password(id.clone()).await.unwrap();
        assert_eq!(get_password(id.clone()).await.unwrap(), None);
        delete_password(id).await.unwrap(); // idempotent
    }
}
