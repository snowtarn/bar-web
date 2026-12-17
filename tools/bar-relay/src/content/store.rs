// The relay's bucket: get, put (with the headers the page's data host serves), list a prefix and
// delete, over R2's S3 API with presigned requests (rusty-s3) or, in tests, in memory.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use rusty_s3::actions::{ListObjectsV2, S3Action};
use rusty_s3::{Bucket, UrlStyle};

use super::failure::Failure;
use crate::config::Credentials;

/// How an object is served.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Meta {
    pub content_type: &'static str,
    pub cache_control: &'static str,
}

/// Named by their content: never change.
pub const IMMUTABLE: Meta = Meta {
    content_type: "application/octet-stream",
    cache_control: "public, max-age=31536000, immutable",
};
/// The package index: grows and shrinks.
pub const SHORT: Meta = Meta {
    content_type: "application/octet-stream",
    cache_control: "public, max-age=60, stale-while-revalidate=600",
};
/// The relay's own index: read by the relay only.
pub const PRIVATE: Meta = Meta {
    content_type: "application/json",
    cache_control: "no-cache",
};

pub trait Store: Send + Sync + 'static {
    fn get(&self, key: &str) -> impl Future<Output = Result<Option<Bytes>, Failure>> + Send;
    fn put(
        &self,
        key: &str,
        body: Bytes,
        meta: Meta,
    ) -> impl Future<Output = Result<(), Failure>> + Send;
    fn list(&self, prefix: &str) -> impl Future<Output = Result<Vec<String>, Failure>> + Send;
    fn delete(&self, key: &str) -> impl Future<Output = Result<(), Failure>> + Send;
}

const SIGNED_FOR: Duration = Duration::from_secs(300);

pub struct R2 {
    bucket: Bucket,
    credentials: rusty_s3::Credentials,
    client: reqwest::Client,
}

impl R2 {
    pub fn new(
        endpoint: &str,
        bucket: &str,
        region: &str,
        credentials: &Credentials,
        tls: Arc<rustls::ClientConfig>,
    ) -> Result<Self, String> {
        let endpoint = url::Url::parse(endpoint).map_err(|e| format!("R2 endpoint: {e}"))?;
        let bucket = Bucket::new(
            endpoint,
            UrlStyle::Path,
            bucket.to_string(),
            region.to_string(),
        )
        .map_err(|e| format!("R2 bucket: {e}"))?;
        let client = reqwest::Client::builder()
            .tls_backend_preconfigured((*tls).clone())
            .https_only(true)
            .timeout(Duration::from_secs(300))
            .build()
            .map_err(|e| format!("http client: {e}"))?;
        Ok(Self {
            bucket,
            credentials: rusty_s3::Credentials::new(
                credentials.key_id.clone(),
                credentials.secret.clone(),
            ),
            client,
        })
    }

    async fn list_page(
        &self,
        prefix: &str,
        token: Option<&str>,
    ) -> Result<(Vec<String>, Option<String>), Failure> {
        let mut action = ListObjectsV2::new(&self.bucket, Some(&self.credentials));
        action.with_prefix(prefix);
        if let Some(token) = token {
            action.with_continuation_token(token);
        }
        let url = action.sign(SIGNED_FOR);
        let response = self.client.get(url).send().await.map_err(failed("list"))?;
        let text = ok(response, "list")
            .await?
            .text()
            .await
            .map_err(failed("list"))?;
        let parsed = ListObjectsV2::parse_response(&text)
            .map_err(|e| Failure::bucket(format!("R2 list: {e}")))?;
        let keys = parsed.contents.into_iter().map(|c| c.key).collect();
        Ok((keys, parsed.next_continuation_token))
    }
}

// A request's error without its URL: the URL is signed (a write URL is good for minutes).
fn failed(what: &'static str) -> impl Fn(reqwest::Error) -> Failure {
    move |e| Failure::bucket(format!("R2 {what}: {}", e.without_url()))
}

async fn ok(response: reqwest::Response, what: &str) -> Result<reqwest::Response, Failure> {
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(Failure::bucket(format!("R2 {what}: {}", response.status())))
    }
}

impl Store for R2 {
    async fn get(&self, key: &str) -> Result<Option<Bytes>, Failure> {
        let url = self
            .bucket
            .get_object(Some(&self.credentials), key)
            .sign(SIGNED_FOR);
        let response = self.client.get(url).send().await.map_err(failed("get"))?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let body = ok(response, "get")
            .await?
            .bytes()
            .await
            .map_err(failed("get"))?;
        Ok(Some(body))
    }

    async fn put(&self, key: &str, body: Bytes, meta: Meta) -> Result<(), Failure> {
        let url = self
            .bucket
            .put_object(Some(&self.credentials), key)
            .sign(SIGNED_FOR);
        let response = self
            .client
            .put(url)
            .header("content-type", meta.content_type)
            .header("cache-control", meta.cache_control)
            .header("content-length", body.len())
            .body(body)
            .send()
            .await
            .map_err(failed("put"))?;
        ok(response, "put").await.map(|_| ())
    }

    async fn list(&self, prefix: &str) -> Result<Vec<String>, Failure> {
        let mut keys = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.list_page(prefix, token.as_deref()).await?;
            keys.extend(page);
            match next {
                Some(next) => token = Some(next),
                None => return Ok(keys),
            }
        }
    }

    async fn delete(&self, key: &str) -> Result<(), Failure> {
        let url = self
            .bucket
            .delete_object(Some(&self.credentials), key)
            .sign(SIGNED_FOR);
        let response = self
            .client
            .delete(url)
            .send()
            .await
            .map_err(failed("delete"))?;
        ok(response, "delete").await.map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // A bucket on a closed port of this machine: every request fails before an answer.
    fn unreachable() -> R2 {
        let credentials = Credentials {
            key_id: "key".into(),
            secret: "secret".into(),
        };
        let tls = crate::content::tls::client_config();
        R2::new("https://127.0.0.1:9", "bucket", "auto", &credentials, tls).unwrap()
    }

    #[tokio::test]
    async fn a_failed_put_names_no_signed_url() {
        let failure = unreachable()
            .put("content/x", Bytes::from_static(b"x"), IMMUTABLE)
            .await
            .unwrap_err();
        assert!(failure.detail.starts_with("R2 put"), "{failure}");
        assert!(!failure.detail.contains("X-Amz"), "{failure}");
        assert!(!failure.detail.contains("127.0.0.1"), "{failure}");
    }
}
