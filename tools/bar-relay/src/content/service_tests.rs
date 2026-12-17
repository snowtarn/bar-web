use std::collections::{BTreeMap, HashMap};
use std::net::{IpAddr, Ipv4Addr};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use md5::{Digest, Md5};

use super::failure::Failure;
use super::minimap::tests::{archive, minimap, smf};
use super::names::map_file_name;
use super::rapid::{self, gzip, tests::package};
use super::service::{Answer, Backfill, Content, Limits, Status};
use super::source::{MapFile, Source};
use super::store::{IMMUTABLE, Meta, SHORT, Store};

const G1: &str = "Beyond All Reason test-31-aaa";
const G2: &str = "Beyond All Reason test-32-bbb";
const MAP: &str = "Comet Catcher Remake 1.8";
const CLIENT: IpAddr = IpAddr::V4(Ipv4Addr::new(192, 0, 2, 1));
const OTHER: IpAddr = IpAddr::V4(Ipv4Addr::new(192, 0, 2, 2));

// The bucket, in memory; `broken` fails every write with a detail no client may see.
#[derive(Default)]
struct Memory {
    objects: Mutex<BTreeMap<String, (Bytes, Meta)>>,
    broken: bool,
}

const SECRET_DETAIL: &str = "R2 put: https://r2.example/x?X-Amz-Signature=secret";

impl Memory {
    fn keys(&self) -> Vec<String> {
        self.objects.lock().unwrap().keys().cloned().collect()
    }

    fn meta(&self, key: &str) -> Option<Meta> {
        self.objects.lock().unwrap().get(key).map(|(_, m)| *m)
    }
}

impl Store for Memory {
    async fn get(&self, key: &str) -> Result<Option<Bytes>, Failure> {
        Ok(self
            .objects
            .lock()
            .unwrap()
            .get(key)
            .map(|(b, _)| b.clone()))
    }

    async fn put(&self, key: &str, body: Bytes, meta: Meta) -> Result<(), Failure> {
        if self.broken {
            return Err(Failure::bucket(SECRET_DETAIL));
        }
        self.objects
            .lock()
            .unwrap()
            .insert(key.to_string(), (body, meta));
        Ok(())
    }

    async fn list(&self, prefix: &str) -> Result<Vec<String>, Failure> {
        let objects = self.objects.lock().unwrap();
        Ok(objects
            .keys()
            .filter(|k| k.starts_with(prefix))
            .cloned()
            .collect())
    }

    async fn delete(&self, key: &str) -> Result<(), Failure> {
        self.objects.lock().unwrap().remove(key);
        Ok(())
    }
}

#[derive(Default)]
struct FakeBar {
    versions: String,
    files: HashMap<String, Bytes>,
    maps: HashMap<String, (MapFile, Bytes)>,
    fetched: AtomicUsize,
    lookups: AtomicUsize,
    log: Mutex<Vec<String>>,
}

impl FakeBar {
    // A game version whose package holds `files` (name, content), its pool files beside it.
    fn add_game(&mut self, tag: &str, name: &str, files: &[(&str, &[u8])]) {
        let sdp = package(files);
        let md5 = hex::encode(Md5::digest(&sdp));
        self.versions.push_str(&format!("{tag},{md5},,{name}\n"));
        self.files
            .insert(rapid::package_path(&md5), Bytes::from(sdp));
        for (_, content) in files {
            let pool = rapid::pool_path(&hex::encode(Md5::digest(content)));
            self.files.insert(pool, Bytes::from(gzip(content)));
        }
    }

    // A map whose mirror URL holds its archive's md5, as the finder's do.
    fn add_map(&mut self, name: &str, archive: &[u8], size: u64) {
        let md5 = hex::encode(Md5::digest(archive));
        let file = map_file_name(name);
        let found = MapFile {
            filename: "comet_catcher_remake_1.8.sd7".into(),
            springname: name.into(),
            mirrors: vec![format!("https://files-cdn.example/{md5}/{file}")],
            md5,
            size,
            category: "map".into(),
        };
        self.maps
            .insert(name.into(), (found, Bytes::copy_from_slice(archive)));
    }
}

impl Source for FakeBar {
    async fn versions(&self) -> Result<String, Failure> {
        Ok(self.versions.clone())
    }

    async fn rapid_file(&self, path: &str, _max: u64) -> Result<Bytes, Failure> {
        self.fetched.fetch_add(1, Ordering::Relaxed);
        self.log.lock().unwrap().push(path.to_string());
        let missing = || Failure::source(format!("404 {path}"));
        self.files.get(path).cloned().ok_or_else(missing)
    }

    async fn find_map(&self, name: &str) -> Result<Option<MapFile>, Failure> {
        self.lookups.fetch_add(1, Ordering::Relaxed);
        Ok(self.maps.get(name).map(|(m, _)| m.clone()))
    }

    async fn map_archive(&self, url: &str, _max: u64) -> Result<Bytes, Failure> {
        self.fetched.fetch_add(1, Ordering::Relaxed);
        let found = self.maps.values().find(|(m, _)| m.mirrors[0] == url);
        let missing = || Failure::source(format!("404 {url}"));
        found.map(|(_, b)| b.clone()).ok_or_else(missing)
    }
}

fn limits() -> Limits {
    Limits {
        games_per_day: 5,
        maps_per_day: 5,
        games_per_ip_per_day: 5,
        maps_per_ip_per_day: 5,
        finder_lookups_per_hour: 100,
        max_game_bytes: 1 << 20,
        max_map_bytes: 1 << 20,
        keep_games: 2,
        keep_maps: 2,
        downloads_at_once: 4,
        recent_test_builds: 10,
    }
}

type Service = Arc<Content<Memory, FakeBar>>;

fn service(bar: FakeBar, limits: Limits) -> (Service, Arc<Memory>, Arc<FakeBar>) {
    service_on(Memory::default(), bar, limits)
}

fn service_on(store: Memory, bar: FakeBar, limits: Limits) -> (Service, Arc<Memory>, Arc<FakeBar>) {
    let store = Arc::new(store);
    let bar = Arc::new(bar);
    let content = Content::new(Arc::clone(&store), Arc::clone(&bar), limits);
    (content, store, bar)
}

fn two_games() -> FakeBar {
    let mut bar = FakeBar::default();
    bar.add_game(
        "byar:test-old",
        G1,
        &[("a.lua", b"shared"), ("b.lua", b"only one")],
    );
    bar.add_game(
        "byar:test",
        G2,
        &[("a.lua", b"shared"), ("c.lua", b"only two")],
    );
    bar
}

fn pool_key(content: &[u8]) -> String {
    format!(
        "content/{}",
        rapid::pool_path(&hex::encode(Md5::digest(content)))
    )
}

fn game_status(answer: Answer) -> Status {
    answer.game.unwrap()
}

// The status once its job has ended.
async fn settled(content: &Service, game: Option<&str>, map: Option<&str>) -> Answer {
    for _ in 0..200 {
        let answer = content.status(game, map).await.unwrap();
        let busy = [&answer.game, &answer.map]
            .iter()
            .any(|s| matches!(s, Some(Status::Queued | Status::Fetching { .. })));
        if !busy {
            return answer;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    panic!("the job did not end");
}

async fn versions_text(store: &Memory) -> String {
    use super::store::Store;
    let key = format!("content/{}", rapid::VERSIONS_PATH);
    let gz = store.get(&key).await.unwrap().unwrap();
    String::from_utf8(rapid::gunzip(&gz, rapid::MAX_INDEX).unwrap()).unwrap()
}

#[tokio::test]
async fn a_game_version_is_stored_in_the_pages_layout() {
    let (content, store, _) = service(two_games(), limits());
    let first = content.request(CLIENT, Some(G1), None).await.unwrap();
    assert_eq!(game_status(first), Status::Queued);
    assert_eq!(
        game_status(settled(&content, Some(G1), None).await),
        Status::Ready
    );
    let keys = store.keys();
    assert!(keys.contains(&pool_key(b"shared")));
    assert!(keys.contains(&pool_key(b"only one")));
    assert!(keys.iter().any(|k| k.starts_with("content/packages/")));
    assert_eq!(store.meta(&pool_key(b"shared")), Some(IMMUTABLE));
    assert!(versions_text(&store).await.contains(G1));
    let versions_key = format!("content/{}", rapid::VERSIONS_PATH);
    assert_eq!(store.meta(&versions_key), Some(SHORT));
}

#[tokio::test]
async fn a_held_game_version_is_not_fetched_again() {
    let (content, _, bar) = service(two_games(), limits());
    content.request(CLIENT, Some(G1), None).await.unwrap();
    settled(&content, Some(G1), None).await;
    let fetched = bar.fetched.load(Ordering::Relaxed);
    let again = content.request(CLIENT, Some(G1), None).await.unwrap();
    assert_eq!(game_status(again), Status::Ready);
    assert_eq!(bar.fetched.load(Ordering::Relaxed), fetched);
}

#[tokio::test]
async fn a_second_ask_joins_the_first_job() {
    let (content, _, bar) = service(two_games(), limits());
    let (a, b) = tokio::join!(
        content.request(CLIENT, Some(G1), None),
        content.request(CLIENT, Some(G1), None)
    );
    assert!(a.is_ok() && b.is_ok());
    settled(&content, Some(G1), None).await;
    let packages = bar
        .log
        .lock()
        .unwrap()
        .iter()
        .filter(|p| p.starts_with("packages/"))
        .count();
    assert_eq!(packages, 1);
}

#[tokio::test]
async fn names_must_exist_on_bars_servers() {
    let (content, _, _) = service(two_games(), limits());
    let unknown = content
        .request(CLIENT, Some("Beyond All Reason test-30-zzz"), None)
        .await
        .unwrap();
    assert!(
        matches!(game_status(unknown), Status::Failed { reason } if reason.contains("not a game version"))
    );
    assert!(
        content
            .request(CLIENT, Some("../etc/passwd"), None)
            .await
            .is_err()
    );
    assert!(content.request(CLIENT, None, Some("a/b")).await.is_err());
}

#[tokio::test]
async fn old_versions_are_not_fetched() {
    let mut bar = two_games();
    bar.add_game(
        "byar:git:old",
        "Beyond All Reason test-1-ccc",
        &[("d.lua", b"old")],
    );
    let (content, _, bar) = service(bar, limits());
    let old = content
        .request(CLIENT, Some("Beyond All Reason test-1-ccc"), None)
        .await
        .unwrap();
    assert!(matches!(game_status(old), Status::Failed { reason } if reason.contains("recent")));
    assert_eq!(bar.fetched.load(Ordering::Relaxed), 0);
}

#[tokio::test]
async fn a_pool_file_that_does_not_match_its_md5_fails_the_job() {
    let mut bar = two_games();
    let path = rapid::pool_path(&hex::encode(Md5::digest(b"only one")));
    bar.files.insert(path, Bytes::from(gzip(b"tampered")));
    let (content, store, _) = service(bar, limits());
    content.request(CLIENT, Some(G1), None).await.unwrap();
    let status = game_status(settled(&content, Some(G1), None).await);
    assert!(matches!(status, Status::Failed { reason } if reason.contains("md5")));
    assert!(!store.keys().iter().any(|k| k.contains("versions.gz")));
}

#[tokio::test]
async fn a_game_version_over_the_size_limit_is_refused() {
    let (content, _, _) = service(
        two_games(),
        Limits {
            max_game_bytes: 5,
            ..limits()
        },
    );
    content.request(CLIENT, Some(G1), None).await.unwrap();
    let status = game_status(settled(&content, Some(G1), None).await);
    assert!(matches!(status, Status::Failed { reason } if reason.contains("over 5")));
}

#[tokio::test]
async fn the_days_budget_bounds_fetches() {
    let (content, _, _) = service(
        two_games(),
        Limits {
            games_per_day: 1,
            ..limits()
        },
    );
    content.request(CLIENT, Some(G1), None).await.unwrap();
    let second = game_status(content.request(OTHER, Some(G2), None).await.unwrap());
    assert!(matches!(second, Status::Failed { reason } if reason.contains("budget")));
}

#[tokio::test]
async fn the_retention_drops_the_least_recently_asked_version() {
    let (content, store, _) = service(
        two_games(),
        Limits {
            keep_games: 1,
            ..limits()
        },
    );
    content.request(CLIENT, Some(G1), None).await.unwrap();
    settled(&content, Some(G1), None).await;
    content.request(CLIENT, Some(G2), None).await.unwrap();
    settled(&content, Some(G2), None).await;
    let keys = store.keys();
    assert!(keys.contains(&pool_key(b"shared")));
    assert!(keys.contains(&pool_key(b"only two")));
    assert!(!keys.contains(&pool_key(b"only one")));
    assert_eq!(
        keys.iter()
            .filter(|k| k.starts_with("content/packages/"))
            .count(),
        1
    );
    let versions = versions_text(&store).await;
    assert!(versions.contains(G2) && !versions.contains(G1));
}

#[tokio::test]
async fn prefetch_takes_bars_test_version_without_budget() {
    let (content, _, _) = service(
        two_games(),
        Limits {
            games_per_day: 0,
            ..limits()
        },
    );
    let done = content.prefetch().await.unwrap();
    assert!(done.starts_with(G2));
    assert_eq!(
        game_status(settled(&content, Some(G2), None).await),
        Status::Ready
    );
}

#[tokio::test]
async fn a_map_is_stored_where_the_page_reads_it() {
    let mut bar = FakeBar::default();
    bar.add_map(MAP, b"archive", 7);
    let (content, store, _) = service(bar, limits());
    content.request(CLIENT, None, Some(MAP)).await.unwrap();
    assert_eq!(
        settled(&content, None, Some(MAP)).await.map,
        Some(Status::Ready)
    );
    let key = "content/maps/comet_catcher_remake_1.8.sd7";
    assert_eq!(store.meta(key), Some(IMMUTABLE));
}

#[tokio::test]
async fn a_map_that_does_not_match_the_finder_fails() {
    let mut bar = FakeBar::default();
    bar.add_map(MAP, b"archive", 8);
    let (content, store, _) = service(bar, limits());
    content.request(CLIENT, None, Some(MAP)).await.unwrap();
    let status = settled(&content, None, Some(MAP)).await.map.unwrap();
    assert!(matches!(status, Status::Failed { reason } if reason.contains("md5")));
    assert!(store.keys().is_empty());
}

#[tokio::test]
async fn a_map_over_the_size_limit_is_not_downloaded() {
    let mut bar = FakeBar::default();
    bar.add_map(MAP, b"archive", 7);
    let (content, _, bar) = service(
        bar,
        Limits {
            max_map_bytes: 6,
            ..limits()
        },
    );
    let status = content
        .request(CLIENT, None, Some(MAP))
        .await
        .unwrap()
        .map
        .unwrap();
    assert!(matches!(status, Status::Failed { reason } if reason.contains("over 6")));
    assert_eq!(bar.fetched.load(Ordering::Relaxed), 0);
}

#[tokio::test]
async fn status_starts_nothing() {
    let (content, _, bar) = service(two_games(), limits());
    let answer = content.status(Some(G1), Some(MAP)).await.unwrap();
    assert_eq!(answer.game, Some(Status::Missing));
    assert_eq!(answer.map, Some(Status::Missing));
    assert_eq!(bar.fetched.load(Ordering::Relaxed), 0);
}

const MAP_KEY: &str = "content/maps/comet_catcher_remake_1.8.sd7";
const MINIMAP_KEY: &str = "content/maps/comet_catcher_remake_1.8.minimap";

fn map_archive() -> Vec<u8> {
    archive(&[("maps/comet.smf", &smf(1024))])
}

// The relay with MAP (a real archive) stored.
async fn with_map() -> (Service, Arc<Memory>) {
    let mut bar = FakeBar::default();
    let bytes = map_archive();
    bar.add_map(MAP, &bytes, bytes.len() as u64);
    let (content, store, _) = service(bar, limits());
    content.request(CLIENT, None, Some(MAP)).await.unwrap();
    settled(&content, None, Some(MAP)).await;
    (content, store)
}

async fn stored(store: &Memory, key: &str) -> Option<Bytes> {
    use super::store::Store;
    store.get(key).await.unwrap()
}

#[tokio::test]
async fn a_map_is_stored_with_its_minimap() {
    let (_, store) = with_map().await;
    assert_eq!(stored(&store, MINIMAP_KEY).await.unwrap(), minimap());
    assert_eq!(store.meta(MINIMAP_KEY), Some(IMMUTABLE));
}

#[tokio::test]
async fn a_map_without_a_readable_minimap_is_stored_all_the_same() {
    let mut bar = FakeBar::default();
    bar.add_map(MAP, b"archive", 7);
    let (content, store, _) = service(bar, limits());
    content.request(CLIENT, None, Some(MAP)).await.unwrap();
    assert_eq!(
        settled(&content, None, Some(MAP)).await.map,
        Some(Status::Ready)
    );
    assert_eq!(
        store
            .keys()
            .iter()
            .filter(|k| k.starts_with("content/maps/"))
            .count(),
        1
    );
}

#[tokio::test]
async fn a_dropped_map_takes_its_minimap_along() {
    let mut bar = FakeBar::default();
    let bytes = map_archive();
    for name in [MAP, "Second Map", "Third Map"] {
        bar.add_map(name, &bytes, bytes.len() as u64);
    }
    let (content, store, _) = service(bar, limits());
    for name in [MAP, "Second Map", "Third Map"] {
        content.request(CLIENT, None, Some(name)).await.unwrap();
        settled(&content, None, Some(name)).await;
    }
    assert!(stored(&store, MAP_KEY).await.is_none());
    assert!(stored(&store, MINIMAP_KEY).await.is_none());
    assert!(
        stored(&store, "content/maps/third_map.minimap")
            .await
            .is_some()
    );
}

#[tokio::test]
async fn the_backfill_writes_the_minimaps_held_maps_lack() {
    let (content, store) = with_map().await;
    use super::store::Store;
    store.delete(MINIMAP_KEY).await.unwrap();
    let done = content.backfill_minimaps().await.unwrap();
    assert_eq!(
        done,
        Backfill {
            had: 0,
            written: vec!["maps/comet_catcher_remake_1.8.sd7".into()],
            failed: vec![]
        }
    );
    assert_eq!(stored(&store, MINIMAP_KEY).await.unwrap(), minimap());
    assert_eq!(content.backfill_minimaps().await.unwrap().had, 1);
}

#[tokio::test]
async fn a_failed_bucket_write_is_told_without_its_detail() {
    let broken = Memory {
        broken: true,
        ..Memory::default()
    };
    let (content, _, _) = service_on(broken, two_games(), limits());
    content.request(CLIENT, Some(G1), None).await.unwrap();
    let status = game_status(settled(&content, Some(G1), None).await);
    let Status::Failed { reason } = status else {
        panic!("{status:?}")
    };
    assert_eq!(reason, Failure::bucket("").told);
}

fn three_maps() -> FakeBar {
    let mut bar = FakeBar::default();
    for name in [MAP, "Second Map", "Third Map"] {
        bar.add_map(name, b"archive", 7);
    }
    bar
}

fn map_status(answer: Answer) -> Status {
    answer.map.unwrap()
}

#[tokio::test]
async fn one_address_gets_only_its_share_of_the_days_maps() {
    let (content, _, _) = service(
        three_maps(),
        Limits {
            maps_per_ip_per_day: 1,
            ..limits()
        },
    );
    let first = content.request(CLIENT, None, Some(MAP)).await.unwrap();
    assert_eq!(map_status(first), Status::Queued);
    let second = content.request(CLIENT, None, Some("Second Map")).await;
    assert!(
        matches!(map_status(second.unwrap()), Status::Failed { reason } if reason.contains("share"))
    );
    let other = content.request(OTHER, None, Some("Second Map")).await;
    assert_eq!(map_status(other.unwrap()), Status::Queued);
}

#[tokio::test]
async fn an_unknown_map_is_looked_up_once_for_a_while() {
    let (content, _, bar) = service(three_maps(), limits());
    for _ in 0..3 {
        let answer = content.request(CLIENT, None, Some("No Such Map")).await;
        let status = map_status(answer.unwrap());
        assert!(matches!(status, Status::Failed { reason } if reason.contains("not a map")));
    }
    assert_eq!(bar.lookups.load(Ordering::Relaxed), 1);
    let told = content.status(None, Some("No Such Map")).await.unwrap();
    assert!(matches!(map_status(told), Status::Failed { .. }));
}

#[tokio::test]
async fn finder_lookups_are_capped() {
    let (content, _, bar) = service(
        three_maps(),
        Limits {
            finder_lookups_per_hour: 1,
            ..limits()
        },
    );
    content
        .request(CLIENT, None, Some("No Such Map"))
        .await
        .unwrap();
    let answer = content.request(OTHER, None, Some(MAP)).await.unwrap();
    assert!(matches!(map_status(answer), Status::Failed { reason } if reason.contains("lookups")));
    assert_eq!(bar.lookups.load(Ordering::Relaxed), 1);
}

fn namesakes() -> FakeBar {
    let mut bar = FakeBar::default();
    bar.add_map("Foo Bar 1.0", b"first", 5);
    bar.add_map("foo_bar 1.0", b"second", 6);
    bar
}

#[tokio::test]
async fn a_map_named_like_a_held_one_is_refused() {
    let (content, store, _) = service(namesakes(), limits());
    content
        .request(CLIENT, None, Some("Foo Bar 1.0"))
        .await
        .unwrap();
    settled(&content, None, Some("Foo Bar 1.0")).await;
    let second = content.request(CLIENT, None, Some("foo_bar 1.0")).await;
    let status = map_status(second.unwrap());
    assert!(
        matches!(&status, Status::Failed { reason } if reason.contains("same file name")),
        "{status:?}"
    );
    let held = stored(&store, "content/maps/foo_bar_1.0.sd7").await;
    assert_eq!(held.unwrap(), &b"first"[..]);
}

#[tokio::test]
async fn a_map_named_like_one_being_fetched_is_refused() {
    let (content, _, _) = service(namesakes(), limits());
    let (first, second) = tokio::join!(
        content.request(CLIENT, None, Some("Foo Bar 1.0")),
        content.request(CLIENT, None, Some("foo_bar 1.0"))
    );
    let statuses = [map_status(first.unwrap()), map_status(second.unwrap())];
    let refused = statuses
        .iter()
        .filter(|s| matches!(s, Status::Failed { reason } if reason.contains("same file name")));
    assert_eq!(refused.count(), 1);
}
