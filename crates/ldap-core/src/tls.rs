//! Builds a rustls `ClientConfig` from per-profile [`TlsOptions`]
//! (custom CA, client certificate for mutual TLS / SASL EXTERNAL, skip-verify).

use std::fs::File;
use std::io::BufReader;
use std::sync::Arc;
use std::time::SystemTime;

use rustls::client::{ServerCertVerified, ServerCertVerifier};
use rustls::{Certificate, ClientConfig, PrivateKey, RootCertStore, ServerName};

use crate::types::{LdapError, TlsOptions};

fn non_empty(p: &Option<String>) -> Option<&str> {
    p.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

fn open(path: &str) -> Result<BufReader<File>, LdapError> {
    File::open(path)
        .map(BufReader::new)
        .map_err(|e| LdapError::Tls(format!("{path}: {e}")))
}

pub fn load_certs(path: &str) -> Result<Vec<Certificate>, LdapError> {
    let certs = rustls_pemfile::certs(&mut open(path)?)
        .map_err(|e| LdapError::Tls(format!("{path}: {e}")))?;
    if certs.is_empty() {
        return Err(LdapError::Tls(format!("{path}: no PEM certificates found")));
    }
    Ok(certs.into_iter().map(Certificate).collect())
}

pub fn load_private_key(path: &str) -> Result<PrivateKey, LdapError> {
    use rustls_pemfile::Item;
    let mut reader = open(path)?;
    loop {
        match rustls_pemfile::read_one(&mut reader).map_err(|e| LdapError::Tls(format!("{path}: {e}")))? {
            Some(Item::PKCS8Key(k)) | Some(Item::RSAKey(k)) | Some(Item::ECKey(k)) => return Ok(PrivateKey(k)),
            Some(_) => continue,
            None => return Err(LdapError::Tls(format!("{path}: no PEM private key found"))),
        }
    }
}

struct NoVerify;

impl ServerCertVerifier for NoVerify {
    fn verify_server_cert(
        &self,
        _end_entity: &Certificate,
        _intermediates: &[Certificate],
        _server_name: &ServerName,
        _scts: &mut dyn Iterator<Item = &[u8]>,
        _ocsp_response: &[u8],
        _now: SystemTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }
}

/// Returns `None` when no custom CA or client cert is configured, so ldap3's
/// default config (OS trust store) can be used.
pub fn build_client_config(opts: &TlsOptions) -> Result<Option<Arc<ClientConfig>>, LdapError> {
    let ca = non_empty(&opts.ca_cert_path);
    let cert = non_empty(&opts.client_cert_path);
    let key = non_empty(&opts.client_key_path);
    if ca.is_none() && cert.is_none() {
        return Ok(None);
    }

    let mut roots = RootCertStore::empty();
    match rustls_native_certs::load_native_certs() {
        Ok(native) => {
            for c in native {
                let _ = roots.add(&Certificate(c.0));
            }
        }
        Err(e) => tracing::warn!("Could not load OS trust store: {e}"),
    }
    if let Some(ca) = ca {
        for c in load_certs(ca)? {
            roots.add(&c).map_err(|e| LdapError::Tls(format!("{ca}: {e}")))?;
        }
    }

    let builder = ClientConfig::builder().with_safe_defaults().with_root_certificates(roots);
    let mut config = match (cert, key) {
        (Some(cert), Some(key)) => builder
            .with_client_auth_cert(load_certs(cert)?, load_private_key(key)?)
            .map_err(|e| LdapError::Tls(e.to_string()))?,
        (Some(_), None) => return Err(LdapError::Tls("Client certificate set but no private key".into())),
        _ => builder.with_no_client_auth(),
    };
    if opts.skip_verify {
        config.dangerous().set_certificate_verifier(Arc::new(NoVerify));
    }
    Ok(Some(Arc::new(config)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_options_use_ldap3_defaults() {
        assert!(build_client_config(&TlsOptions::default()).unwrap().is_none());
    }

    #[test]
    fn missing_ca_file_is_a_tls_error() {
        let opts = TlsOptions { ca_cert_path: Some("/nonexistent/ca.pem".into()), ..Default::default() };
        assert!(matches!(build_client_config(&opts), Err(LdapError::Tls(_))));
    }

    #[test]
    fn cert_without_key_is_rejected() {
        let opts = TlsOptions { client_cert_path: Some("/x.pem".into()), ..Default::default() };
        assert!(matches!(build_client_config(&opts), Err(LdapError::Tls(_))));
    }
}
