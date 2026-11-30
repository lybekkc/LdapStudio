//! Builds a rustls `ClientConfig` from per-profile [`TlsOptions`]
//! (custom CA, client certificate for mutual TLS / SASL EXTERNAL, skip-verify).

use std::fs::File;
use std::io::BufReader;
use std::sync::Arc;
use std::time::SystemTime;

use rustls::client::{ServerCertVerified, ServerCertVerifier, WebPkiVerifier};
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

/// Verifies the chain normally but checks the certificate against a fixed host
/// name instead of the one we dialled (needed when connecting via an SSH tunnel
/// on 127.0.0.1).
struct FixedNameVerifier {
    inner: WebPkiVerifier,
    name: ServerName,
}

impl ServerCertVerifier for FixedNameVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &Certificate,
        intermediates: &[Certificate],
        _server_name: &ServerName,
        scts: &mut dyn Iterator<Item = &[u8]>,
        ocsp_response: &[u8],
        now: SystemTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        self.inner.verify_server_cert(end_entity, intermediates, &self.name, scts, ocsp_response, now)
    }
}

/// Returns `None` when no custom CA or client cert is configured, so ldap3's
/// default config (OS trust store) can be used.
pub fn build_client_config(opts: &TlsOptions) -> Result<Option<Arc<ClientConfig>>, LdapError> {
    build_client_config_for(opts, None)
}

/// Like [`build_client_config`]; with `verify_name` the server certificate is
/// checked against that name regardless of the address actually connected to.
pub fn build_client_config_for(opts: &TlsOptions, verify_name: Option<&str>) -> Result<Option<Arc<ClientConfig>>, LdapError> {
    let ca = non_empty(&opts.ca_cert_path);
    let cert = non_empty(&opts.client_cert_path);
    let key = non_empty(&opts.client_key_path);
    let rename = verify_name.filter(|_| !opts.skip_verify);
    if ca.is_none() && cert.is_none() && rename.is_none() {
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

    let roots = Arc::new(roots);
    let builder = ClientConfig::builder().with_safe_defaults().with_root_certificates(roots.clone());
    let mut config = match (cert, key) {
        (Some(cert), Some(key)) => builder
            .with_client_auth_cert(load_certs(cert)?, load_private_key(key)?)
            .map_err(|e| LdapError::Tls(e.to_string()))?,
        (Some(_), None) => return Err(LdapError::Tls("Client certificate set but no private key".into())),
        _ => builder.with_no_client_auth(),
    };
    if opts.skip_verify {
        config.dangerous().set_certificate_verifier(Arc::new(NoVerify));
    } else if let Some(name) = rename {
        let name = ServerName::try_from(name).map_err(|e| LdapError::Tls(format!("{name}: {e}")))?;
        config.dangerous().set_certificate_verifier(Arc::new(FixedNameVerifier {
            inner: WebPkiVerifier::new(roots, None),
            name,
        }));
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
    fn tunnel_forces_custom_config_unless_skip_verify() {
        assert!(build_client_config_for(&TlsOptions::default(), Some("ldap.example.org")).unwrap().is_some());
        let skip = TlsOptions { skip_verify: true, ..Default::default() };
        assert!(build_client_config_for(&skip, Some("ldap.example.org")).unwrap().is_none());
    }

    #[test]
    fn cert_without_key_is_rejected() {
        let opts = TlsOptions { client_cert_path: Some("/x.pem".into()), ..Default::default() };
        assert!(matches!(build_client_config(&opts), Err(LdapError::Tls(_))));
    }
}
