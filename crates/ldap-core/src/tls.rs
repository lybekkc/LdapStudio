//! Builds a rustls `ClientConfig` from per-profile [`TlsOptions`]
//! (custom CA, client certificate for mutual TLS / SASL EXTERNAL, skip-verify).

use std::sync::Arc;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::client::WebPkiServerVerifier;
use rustls::crypto::{ring, verify_tls12_signature, verify_tls13_signature, CryptoProvider, WebPkiSupportedAlgorithms};
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, RootCertStore, SignatureScheme};

use crate::types::{LdapError, TlsOptions};

fn non_empty(p: &Option<String>) -> Option<&str> {
    p.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

fn tls_err(path: &str, e: impl std::fmt::Display) -> LdapError {
    LdapError::Tls(format!("{path}: {e}"))
}

pub fn load_certs(path: &str) -> Result<Vec<CertificateDer<'static>>, LdapError> {
    let certs = CertificateDer::pem_file_iter(path)
        .map_err(|e| tls_err(path, e))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| tls_err(path, e))?;
    if certs.is_empty() {
        return Err(LdapError::Tls(format!("{path}: no PEM certificates found")));
    }
    Ok(certs)
}

pub fn load_private_key(path: &str) -> Result<PrivateKeyDer<'static>, LdapError> {
    PrivateKeyDer::from_pem_file(path).map_err(|e| tls_err(path, e))
}

fn provider() -> Arc<CryptoProvider> {
    Arc::new(ring::default_provider())
}

#[derive(Debug)]
struct NoVerify(WebPkiSupportedAlgorithms);

impl ServerCertVerifier for NoVerify {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls12_signature(message, cert, dss, &self.0)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        verify_tls13_signature(message, cert, dss, &self.0)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.supported_schemes()
    }
}

/// Verifies the chain normally but checks the certificate against a fixed host
/// name instead of the one we dialled (needed when connecting via an SSH tunnel
/// on 127.0.0.1).
#[derive(Debug)]
struct FixedNameVerifier {
    inner: Arc<WebPkiServerVerifier>,
    name: ServerName<'static>,
}

impl ServerCertVerifier for FixedNameVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        ocsp_response: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        self.inner.verify_server_cert(end_entity, intermediates, &self.name, ocsp_response, now)
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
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
    let native = rustls_native_certs::load_native_certs();
    for e in &native.errors {
        tracing::warn!("Could not load OS trust store: {e}");
    }
    roots.add_parsable_certificates(native.certs);
    if let Some(ca) = ca {
        for c in load_certs(ca)? {
            roots.add(c).map_err(|e| tls_err(ca, e))?;
        }
    }

    let provider = provider();
    let roots = Arc::new(roots);
    let builder = ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .map_err(|e| LdapError::Tls(e.to_string()))?
        .with_root_certificates(roots.clone());
    let mut config = match (cert, key) {
        (Some(cert), Some(key)) => builder
            .with_client_auth_cert(load_certs(cert)?, load_private_key(key)?)
            .map_err(|e| LdapError::Tls(e.to_string()))?,
        (Some(_), None) => return Err(LdapError::Tls("Client certificate set but no private key".into())),
        _ => builder.with_no_client_auth(),
    };
    if opts.skip_verify {
        config
            .dangerous()
            .set_certificate_verifier(Arc::new(NoVerify(provider.signature_verification_algorithms)));
    } else if let Some(name) = rename {
        let name = ServerName::try_from(name.to_owned()).map_err(|e| tls_err(name, e))?;
        let inner = WebPkiServerVerifier::builder_with_provider(roots, provider)
            .build()
            .map_err(|e| LdapError::Tls(e.to_string()))?;
        config.dangerous().set_certificate_verifier(Arc::new(FixedNameVerifier { inner, name }));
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
