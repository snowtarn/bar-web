// BAR's content hosts, read over HTTPS: the rapid repository of the game (versions.gz, packages,
// pool files) and the file finder that names a map's archive, its md5, size and mirrors (as
// pr-downloader asks it, PRD_HTTP_SEARCH_URL). Nothing else is fetched: a redirect is followed
// only to these hosts and the map mirrors', over HTTPS.

use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use serde::Deserialize;

use super::failure::Failure;
use crate::content::rapid;

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct MapFile {
    pub filename: String,
    pub springname: String,
    pub md5: String,
    pub size: u64,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub mirrors: Vec<String>,
}

/// Where content comes from; BarHttp in the relay, a fake in tests.
pub trait Source: Send + Sync + 'static {
    /// The text of BAR's versions.gz.
    fn versions(&self) -> impl Future<Output = Result<String, Failure>> + Send;
    /// A file of the rapid repository ("packages/<md5>.sdp", "pool/xx/yyy.gz"), as stored, at
    /// most `max` bytes.
    fn rapid_file(
        &self,
        path: &str,
        max: u64,
    ) -> impl Future<Output = Result<Bytes, Failure>> + Send;
    /// The map called `name` exactly, if BAR's finder has one.
    fn find_map(&self, name: &str)
    -> impl Future<Output = Result<Option<MapFile>, Failure>> + Send;
    /// A map archive from one of its mirrors (an allowed host), at most `max` bytes.
    fn map_archive(
        &self,
        url: &str,
        max: u64,
    ) -> impl Future<Output = Result<Bytes, Failure>> + Send;
}

/// The largest finder answer and rapid file read.
const MAX_ANSWER: u64 = 64 << 20;
const MAX_RAPID_FILE: u64 = 1 << 30;
const MAX_REDIRECTS: usize = 5;

pub struct BarHttp {
    client: reqwest::Client,
    repo: String,
    finder: String,
    mirror_hosts: Vec<String>,
}

impl BarHttp {
    pub fn new(
        tls: Arc<rustls::ClientConfig>,
        repo: &str,
        finder: &str,
        mirror_hosts: &[String],
    ) -> Result<Self, String> {
        let hosts = content_hosts(repo, finder, mirror_hosts)?;
        let client = reqwest::Client::builder()
            .tls_backend_preconfigured((*tls).clone())
            .user_agent(concat!("bar-relay/", env!("CARGO_PKG_VERSION")))
            .https_only(true)
            .redirect(redirects_within(hosts))
            .connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(600))
            .build()
            .map_err(|e| format!("http client: {e}"))?;
        Ok(Self {
            client,
            repo: repo.trim_end_matches('/').to_string(),
            finder: finder.to_string(),
            mirror_hosts: mirror_hosts.to_vec(),
        })
    }

    // The body at `url`, refused when larger than `max` bytes.
    async fn get(&self, url: &str, max: u64) -> Result<Bytes, Failure> {
        let failed = |e: reqwest::Error| Failure::source(format!("GET {url}: {}", e.without_url()));
        let mut response = self.client.get(url).send().await.map_err(failed)?;
        if !response.status().is_success() {
            return Err(Failure::source(format!("GET {url}: {}", response.status())));
        }
        let too_large = || Failure::source(format!("GET {url}: larger than {max} bytes"));
        if response.content_length().is_some_and(|n| n > max) {
            return Err(too_large());
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(failed)? {
            if (body.len() + chunk.len()) as u64 > max {
                return Err(too_large());
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Bytes::from(body))
    }
}

/// The hosts content comes from: the repository's, the finder's and the mirrors'.
fn content_hosts(repo: &str, finder: &str, mirrors: &[String]) -> Result<Vec<String>, String> {
    let mut hosts = mirrors.to_vec();
    for url in [repo, finder] {
        let parsed = url::Url::parse(url).map_err(|e| format!("{url}: {e}"))?;
        hosts.extend(parsed.host_str().map(String::from));
    }
    Ok(hosts)
}

/// Follows a redirect only to an https address on one of `hosts`, and only a few times.
fn redirects_within(hosts: Vec<String>) -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if mirror_allowed(attempt.url().as_str(), &hosts) {
            attempt.follow()
        } else {
            attempt.error("a redirect to a host content does not come from")
        }
    })
}

/// Whether `url` is an https address on one of `hosts`.
pub fn mirror_allowed(url: &str, hosts: &[String]) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https" && u.host_str().is_some_and(|h| hosts.iter().any(|a| a == h))
    })
}

impl Source for BarHttp {
    async fn versions(&self) -> Result<String, Failure> {
        let gz = self
            .get(&format!("{}/versions.gz", self.repo), rapid::MAX_INDEX)
            .await?;
        let text = rapid::gunzip(&gz, rapid::MAX_INDEX).map_err(Failure::source)?;
        String::from_utf8(text).map_err(|_| Failure::source("versions.gz is not text"))
    }

    async fn rapid_file(&self, path: &str, max: u64) -> Result<Bytes, Failure> {
        self.get(&format!("{}/{path}", self.repo), max.min(MAX_RAPID_FILE))
            .await
    }

    async fn find_map(&self, name: &str) -> Result<Option<MapFile>, Failure> {
        let mut url = url::Url::parse(&self.finder).map_err(|e| Failure::source(e.to_string()))?;
        url.query_pairs_mut()
            .append_pair("category", "map")
            .append_pair("springname", name);
        let body = self.get(url.as_str(), MAX_ANSWER).await?;
        let found: Vec<MapFile> = serde_json::from_slice(&body)
            .map_err(|e| Failure::source(format!("file finder: {e}")))?;
        Ok(found
            .into_iter()
            .find(|m| m.springname == name && m.category == "map"))
    }

    async fn map_archive(&self, url: &str, max: u64) -> Result<Bytes, Failure> {
        if !mirror_allowed(url, &self.mirror_hosts) {
            return Err(Failure::source(format!("not an allowed mirror: {url}")));
        }
        self.get(url, max).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mirrors_on_allowed_hosts_over_https_only() {
        let hosts = vec!["files-cdn.beyondallreason.dev".to_string()];
        assert!(mirror_allowed(
            "https://files-cdn.beyondallreason.dev/file/x/a.sd7",
            &hosts
        ));
        assert!(!mirror_allowed(
            "http://files-cdn.beyondallreason.dev/file/x/a.sd7",
            &hosts
        ));
        assert!(!mirror_allowed("https://evil.example/a.sd7", &hosts));
        assert!(!mirror_allowed(
            "https://files-cdn.beyondallreason.dev.evil.example/a.sd7",
            &hosts
        ));
    }

    #[test]
    fn content_comes_from_the_repository_finder_and_mirrors() {
        let hosts = content_hosts(
            "https://repos.example/byar",
            "https://finder.example/find",
            &["mirror.example".to_string()],
        )
        .unwrap();
        assert_eq!(hosts, ["mirror.example", "repos.example", "finder.example"]);
    }

    // A server on this machine that answers every request with a redirect to `location`.
    async fn redirecting_to(location: &'static str) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = [0u8; 1024];
            let _ = stream.read(&mut request).await;
            let answer =
                format!("HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\n\r\n");
            stream.write_all(answer.as_bytes()).await.unwrap();
        });
        format!("http://{addr}/file")
    }

    #[tokio::test]
    async fn redirects_elsewhere_are_not_followed() {
        let url = redirecting_to("https://127.0.0.2:9/file").await;
        let client = reqwest::Client::builder()
            .tls_backend_preconfigured((*crate::content::tls::client_config()).clone())
            .redirect(redirects_within(vec!["127.0.0.1".into()]))
            .build()
            .unwrap();
        let error = client.get(url).send().await.unwrap_err();
        assert!(error.is_redirect(), "{error:?}");
    }

    #[test]
    fn finder_answer_parses() {
        let body = r#"[{"filename":"comet_catcher_remake_1.8.sd7","springname":"Comet Catcher Remake 1.8","md5":"478e53f181d0940b76d028411093b47a","category":"map","path":"maps","tags":[],"size":41565457,"mirrors":["https://files-cdn.beyondallreason.dev/file/478e53f181d0940b76d028411093b47a/comet_catcher_remake_1.8.sd7"]}]"#;
        let found: Vec<MapFile> = serde_json::from_str(body).unwrap();
        assert_eq!(found[0].size, 41_565_457);
        assert_eq!(found[0].mirrors.len(), 1);
    }
}
