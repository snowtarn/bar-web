// TLS to BAR's content hosts and to R2: rustls with the aws-lc-rs provider (post-quantum key exchange)
// and the Mozilla roots built in, so the static binary needs no system certificate store.

use std::sync::Arc;

use rustls::ClientConfig;

pub fn client_config() -> Arc<ClientConfig> {
    let roots = rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("aws-lc-rs supports the default protocol versions")
        .with_root_certificates(roots)
        .with_no_client_auth();
    Arc::new(config)
}

#[cfg(test)]
mod tests {
    #[test]
    fn builds_with_roots() {
        let config = super::client_config();
        assert!(config.alpn_protocols.is_empty());
    }
}
