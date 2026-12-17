// Content on demand: a page asks for a game version and a map by name; what the bucket lacks is
// fetched from BAR's content hosts and stored in the layout the page reads (content/: the package
// index rapid/.../versions.gz, packages/, pool/, maps/). Limits:
//   - a name must exist in BAR's indexes (versions.gz, the file finder) before anything counts,
//     and a game version must be a recent test version (what live battles run: at most
//     `recent_test_builds` older than the one `byar:test` names);
//   - one job per name at a time (a second ask joins the first), one game job and two map jobs
//     at once;
//   - a day's budget of game and map fetches, and each client address's share of it (prefetches
//     of byar:test do not count); lookups of maps in BAR's file finder are capped by the hour, and
//     a name the finder does not know is told as failed for a while without asking again;
//   - a game version may add at most `max_game_bytes` (unpacked), a map at most `max_map_bytes`;
//   - every pool file is checked against its md5 and size, every map against the finder's md5
//     and size, off the threads that forward connections;
//   - the retention keeps the `keep_games` game versions and `keep_maps` maps last asked for.
// Two map names may share an archive's file name ("Foo Bar 1.0", "foo_bar 1.0"); the second
// is refused while the first is held or fetched.
// Beside a map's archive goes its minimap (minimap.rs), which the room view shows; a map whose
// minimap cannot be read is stored all the same (the game needs the archive only).
// The package index is written after the files it names, so a page never sees a version whose
// files are still coming; a dropped version leaves the index before its files go.

use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use bytes::Bytes;
use futures_util::{StreamExt, TryStreamExt};
use serde::Serialize;
use tokio::sync::Semaphore;

use super::budget::DayBudget;
use super::failure::Failure;
use super::index::{CONTENT, GameEntry, INDEX_KEY, Index, MapEntry};
use super::minimap::{minimap_of, minimap_path};
use super::names::{is_game_name, is_map_name, map_file_name};
use super::rapid::{self, PoolFile, VersionLine};
use super::source::{MapFile, Source};
use super::store::{IMMUTABLE, PRIVATE, SHORT, Store};
use crate::net::limits::TokenBucket;

#[derive(Debug, Clone)]
pub struct Limits {
    pub games_per_day: usize,
    pub maps_per_day: usize,
    pub games_per_ip_per_day: usize,
    pub maps_per_ip_per_day: usize,
    pub finder_lookups_per_hour: u32,
    pub max_game_bytes: u64,
    pub max_map_bytes: u64,
    pub keep_games: usize,
    pub keep_maps: usize,
    pub downloads_at_once: usize,
    /// Game versions are BAR's test versions at most this many builds older than its current.
    pub recent_test_builds: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Status {
    /// In the bucket: the page may load it.
    Ready,
    Queued,
    Fetching {
        done: u64,
        total: u64,
    },
    Failed {
        reason: String,
    },
    /// Neither held nor asked for.
    Missing,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Answer {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game: Option<Status>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub map: Option<Status>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum Want {
    Game(String),
    Map(String),
}

struct Job {
    progress: Arc<Progress>,
    failed: Option<(String, Instant)>,
}

/// A job's progress, shared between the job and the status answers.
#[derive(Default)]
struct Progress {
    started: AtomicBool,
    done: AtomicU64,
    total: AtomicU64,
}

/// How long a failure is told before the name may be asked for again.
const FAILURE_KEPT: Duration = Duration::from_secs(600);
const VERSIONS_KEPT: Duration = Duration::from_secs(300);
const PREFETCH_TAG: &str = "byar:test";

#[derive(Default)]
struct State {
    loaded: bool,
    index: Index,
    pools: Option<HashSet<String>>,
}

pub struct Content<S: Store, B: Source> {
    store: Arc<S>,
    source: Arc<B>,
    limits: Limits,
    state: tokio::sync::Mutex<State>,
    jobs: Mutex<HashMap<Want, Job>>,
    game_budget: Mutex<DayBudget>,
    map_budget: Mutex<DayBudget>,
    finder_lookups: Mutex<TokenBucket>,
    versions: Mutex<Option<(Instant, Arc<Vec<VersionLine>>)>>,
    game_slot: Semaphore,
    map_slots: Semaphore,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

fn key(path: &str) -> String {
    format!("{CONTENT}{path}")
}

impl<S: Store, B: Source> Content<S, B> {
    pub fn new(store: Arc<S>, source: Arc<B>, limits: Limits) -> Arc<Self> {
        let lookups = f64::from(limits.finder_lookups_per_hour);
        Arc::new(Self {
            store,
            source,
            game_budget: Mutex::new(DayBudget::new(
                limits.games_per_day,
                limits.games_per_ip_per_day,
            )),
            map_budget: Mutex::new(DayBudget::new(
                limits.maps_per_day,
                limits.maps_per_ip_per_day,
            )),
            finder_lookups: Mutex::new(TokenBucket::new(lookups / 3600.0, lookups, Instant::now())),
            limits,
            state: tokio::sync::Mutex::new(State::default()),
            jobs: Mutex::new(HashMap::new()),
            versions: Mutex::new(None),
            game_slot: Semaphore::new(1),
            map_slots: Semaphore::new(2),
        })
    }

    /// Where `game` and `map` stand; asks nothing of BAR and starts nothing.
    pub async fn status(&self, game: Option<&str>, map: Option<&str>) -> Result<Answer, Failure> {
        let state = self.loaded_state().await?;
        Ok(Answer {
            game: game.map(|g| self.status_of(&state, &Want::Game(g.to_string()))),
            map: map.map(|m| self.status_of(&state, &Want::Map(m.to_string()))),
        })
    }

    /// Makes the bucket hold `game` and `map` for `client`, fetching what it lacks (see the top).
    pub async fn request(
        self: &Arc<Self>,
        client: IpAddr,
        game: Option<&str>,
        map: Option<&str>,
    ) -> Result<Answer, String> {
        if game.is_some_and(|g| !is_game_name(g)) {
            return Err("not a BAR game version".into());
        }
        if map.is_some_and(|m| !is_map_name(m)) {
            return Err("not a map name".into());
        }
        let game = match game {
            Some(g) => Some(self.want_game(g, Some(client)).await),
            None => None,
        };
        let map = match map {
            Some(m) => Some(self.want_map(m, client).await),
            None => None,
        };
        Ok(Answer { game, map })
    }

    /// Fetches BAR's current test version if the bucket lacks it (no budget).
    pub async fn prefetch(self: &Arc<Self>) -> Result<String, Failure> {
        let lines = self.bar_versions().await?;
        let name = rapid::find(&lines, PREFETCH_TAG)
            .ok_or_else(|| Failure::told(format!("{PREFETCH_TAG} is not in BAR's versions")))?
            .name
            .clone();
        let status = self.want_game(&name, None).await;
        Ok(format!("{name}: {status:?}"))
    }

    // A fetch for a client counts against the budget; a prefetch (no client) does not.
    async fn want_game(self: &Arc<Self>, name: &str, client: Option<IpAddr>) -> Status {
        let want = Want::Game(name.to_string());
        if let Some(status) = self.known(&want).await {
            return status;
        }
        let lines = match self.bar_versions().await {
            Ok(lines) => lines,
            Err(e) => return lookup_failed(&e),
        };
        let Some(line) = rapid::find(&lines, name)
            .filter(|l| l.name == name)
            .cloned()
        else {
            return failed("not a game version on BAR's servers");
        };
        if !line.depends.is_empty() {
            return failed("a package that depends on another is not supported");
        }
        if !rapid::is_recent_test(&lines, name, self.limits.recent_test_builds) {
            return failed("not one of BAR's recent test versions");
        }
        let budget = client.map(|c| (&self.game_budget, c));
        self.start(want, budget, move |c, job| async move {
            c.fetch_game(line, job).await
        })
    }

    async fn want_map(self: &Arc<Self>, name: &str, client: IpAddr) -> Status {
        let want = Want::Map(name.to_string());
        if let Some(status) = self.known(&want).await {
            return status;
        }
        if let Ok(state) = self.loaded_state().await
            && let Some(other) = held_namesake(&state.index, name)
        {
            return failed(&namesake(&other));
        }
        if !self
            .finder_lookups
            .lock()
            .unwrap()
            .take(1.0, Instant::now())
        {
            return failed("too many map lookups for now; try again later");
        }
        let found = match self.source.find_map(name).await {
            Ok(Some(found)) => found,
            Ok(None) => return self.remember_failure(want, "not a map on BAR's servers"),
            Err(e) => return lookup_failed(&e),
        };
        if let Some(problem) = self.map_problem(&found) {
            return failed(&problem);
        }
        let name = name.to_string();
        let budget = Some((&self.map_budget, client));
        self.start(want, budget, move |c, job| async move {
            c.fetch_map(name, found, job).await
        })
    }

    fn map_problem(&self, found: &MapFile) -> Option<String> {
        if !found.filename.to_lowercase().ends_with(".sd7") {
            return Some(format!("not an .sd7 archive: {}", found.filename));
        }
        if found.size > self.limits.max_map_bytes {
            return Some(format!(
                "the map is {} bytes, over {}",
                found.size, self.limits.max_map_bytes
            ));
        }
        (!rapid::is_md5(&found.md5)).then(|| "the finder gave no md5".into())
    }

    // Held (Ready, and marked as asked for now) or in a job: its status; otherwise None.
    async fn known(&self, want: &Want) -> Option<Status> {
        let mut state = self.loaded_state().await.ok()?;
        let asked = now_secs();
        let held = match want {
            Want::Game(n) => state.index.games.get_mut(n).map(|g| g.asked = asked),
            Want::Map(n) => state.index.maps.get_mut(n).map(|m| m.asked = asked),
        };
        if held.is_some() {
            return Some(Status::Ready);
        }
        match self.status_of(&state, want) {
            Status::Missing => None,
            status => Some(status),
        }
    }

    fn status_of(&self, state: &State, want: &Want) -> Status {
        let held = match want {
            Want::Game(n) => state.index.games.contains_key(n),
            Want::Map(n) => state.index.maps.contains_key(n),
        };
        if held {
            return Status::Ready;
        }
        let mut jobs = self.jobs.lock().unwrap();
        let Some(job) = jobs.get(want) else {
            return Status::Missing;
        };
        match &job.failed {
            Some((_, at)) if at.elapsed() > FAILURE_KEPT => {
                jobs.remove(want);
                Status::Missing
            }
            Some((reason, _)) => failed(reason),
            None if !job.progress.started.load(Ordering::Relaxed) => Status::Queued,
            None => Status::Fetching {
                done: job.progress.done.load(Ordering::Relaxed),
                total: job.progress.total.load(Ordering::Relaxed),
            },
        }
    }

    // Tells `reason` for `want` as a failed job's for a while (FAILURE_KEPT), and forgets the
    // failures told long enough.
    fn remember_failure(&self, want: Want, reason: &str) -> Status {
        let mut jobs = self.jobs.lock().unwrap();
        jobs.retain(|_, j| {
            !j.failed
                .as_ref()
                .is_some_and(|(_, at)| at.elapsed() > FAILURE_KEPT)
        });
        let job = Job {
            progress: Arc::default(),
            failed: Some((reason.to_string(), Instant::now())),
        };
        jobs.insert(want, job);
        failed(reason)
    }

    // Starts the job for `want`, one per name (a second ask finds the first), when the day's
    // budget (if any) allows a fetch for its client.
    fn start<F, Fut>(
        self: &Arc<Self>,
        want: Want,
        budget: Option<(&Mutex<DayBudget>, IpAddr)>,
        run: F,
    ) -> Status
    where
        F: FnOnce(Arc<Self>, Arc<Progress>) -> Fut + Send + 'static,
        Fut: std::future::Future<Output = Result<(), Failure>> + Send,
    {
        let progress = Arc::new(Progress::default());
        {
            let mut jobs = self.jobs.lock().unwrap();
            if jobs.get(&want).is_some_and(|j| j.failed.is_none()) {
                return Status::Queued;
            }
            if let Some(other) = fetched_namesake(&jobs, &want) {
                return failed(&namesake(&other));
            }
            if let Some((budget, client)) = budget
                && let Err(reason) = budget.lock().unwrap().spend(client, Instant::now())
            {
                return failed(reason);
            }
            jobs.insert(
                want.clone(),
                Job {
                    progress: Arc::clone(&progress),
                    failed: None,
                },
            );
        }
        let content = Arc::clone(self);
        tokio::spawn(async move {
            let result = run(Arc::clone(&content), progress).await;
            content.finish(&want, result);
        });
        Status::Queued
    }

    fn finish(&self, want: &Want, result: Result<(), Failure>) {
        let mut jobs = self.jobs.lock().unwrap();
        match result {
            Ok(()) => {
                jobs.remove(want);
                tracing::info!(target: "content", want = ?want, "stored");
            }
            Err(failure) => {
                tracing::warn!(target: "content", want = ?want, reason = %failure, "failed");
                if let Some(job) = jobs.get_mut(want) {
                    job.failed = Some((failure.told, Instant::now()));
                }
            }
        }
    }

    async fn loaded_state(&self) -> Result<tokio::sync::MutexGuard<'_, State>, Failure> {
        let mut state = self.state.lock().await;
        if !state.loaded {
            if let Some(bytes) = self.store.get(INDEX_KEY).await? {
                state.index = Index::parse(&bytes).map_err(Failure::bucket)?;
            }
            state.loaded = true;
        }
        Ok(state)
    }

    async fn bar_versions(&self) -> Result<Arc<Vec<VersionLine>>, Failure> {
        if let Some((at, lines)) = self.versions.lock().unwrap().as_ref()
            && at.elapsed() < VERSIONS_KEPT
        {
            return Ok(Arc::clone(lines));
        }
        let lines = Arc::new(rapid::parse_versions(&self.source.versions().await?));
        *self.versions.lock().unwrap() = Some((Instant::now(), Arc::clone(&lines)));
        Ok(lines)
    }

    // The pool files the bucket holds (listed once, then kept current).
    async fn held_pools(&self) -> Result<HashSet<String>, Failure> {
        let mut state = self.loaded_state().await?;
        if state.pools.is_none() {
            let keys = self.store.list(&key("pool/")).await?;
            state.pools = Some(keys.into_iter().collect());
        }
        Ok(state.pools.clone().unwrap_or_default())
    }

    async fn fetch_game(
        self: Arc<Self>,
        line: VersionLine,
        job: Arc<Progress>,
    ) -> Result<(), Failure> {
        let _slot = self.game_slot.acquire().await.map_err(closed)?;
        job.started.store(true, Ordering::Relaxed);
        let package_path = rapid::package_path(&line.package);
        let package = self
            .source
            .rapid_file(&package_path, rapid::MAX_INDEX)
            .await?;
        let files = rapid::package_files(&package).map_err(Failure::source)?;
        let held = self.held_pools().await?;
        let missing: Vec<_> = files
            .into_iter()
            .filter(|f| !held.contains(&key(&rapid::pool_path(&f.md5))))
            .collect();
        let bytes: u64 = missing.iter().map(|f| f.size).sum();
        if bytes > self.limits.max_game_bytes {
            return Err(Failure::told(format!(
                "the game version adds {bytes} bytes, over {}",
                self.limits.max_game_bytes
            )));
        }
        job.total.store(missing.len() as u64, Ordering::Relaxed);
        futures_util::stream::iter(missing)
            .map(|f| self.copy_pool_file(f, &job))
            .buffer_unordered(self.limits.downloads_at_once.max(1))
            .try_collect::<Vec<()>>()
            .await?;
        self.store
            .put(&key(&package_path), package, IMMUTABLE)
            .await?;
        self.add_game(line).await
    }

    async fn copy_pool_file(&self, file: PoolFile, job: &Progress) -> Result<(), Failure> {
        let path = rapid::pool_path(&file.md5);
        let max = rapid::packed_bound(file.size);
        let bytes = self.source.rapid_file(&path, max).await?;
        let packed = bytes.clone();
        let matches = tokio::task::spawn_blocking(move || {
            rapid::pool_file_matches(&packed, &file.md5, file.size)
        })
        .await
        .map_err(joined)?;
        if !matches {
            return Err(Failure::told(format!("{path} does not match its md5")));
        }
        self.store.put(&key(&path), bytes, IMMUTABLE).await?;
        if let Some(pools) = self.state.lock().await.pools.as_mut() {
            pools.insert(key(&path));
        }
        job.done.fetch_add(1, Ordering::Relaxed);
        Ok(())
    }

    async fn add_game(&self, line: VersionLine) -> Result<(), Failure> {
        let mut state = self.loaded_state().await?;
        let entry = GameEntry {
            line: line.line.clone(),
            package: line.package.clone(),
            asked: now_secs(),
        };
        state.index.games.insert(line.name.clone(), entry);
        let dropped: Vec<GameEntry> = state
            .index
            .games_to_drop(self.limits.keep_games)
            .iter()
            .filter_map(|n| state.index.games.remove(n))
            .collect();
        self.write_indexes(&state.index).await?;
        if !dropped.is_empty() {
            self.remove_games(&mut state, &dropped).await?;
        }
        Ok(())
    }

    // Deletes the packages of `dropped` and the pool files no held game version uses.
    async fn remove_games(&self, state: &mut State, dropped: &[GameEntry]) -> Result<(), Failure> {
        let mut kept = HashSet::new();
        for game in state.index.games.values() {
            kept.extend(self.pools_of(&game.package).await?);
        }
        for game in dropped {
            for pool in self.pools_of(&game.package).await? {
                if !kept.contains(&pool) {
                    self.store.delete(&pool).await?;
                    if let Some(pools) = state.pools.as_mut() {
                        pools.remove(&pool);
                    }
                }
            }
            self.store
                .delete(&key(&rapid::package_path(&game.package)))
                .await?;
            tracing::info!(target: "content", package = %game.package, "game version dropped");
        }
        Ok(())
    }

    // The pool file keys of a held package.
    async fn pools_of(&self, package: &str) -> Result<Vec<String>, Failure> {
        let path = key(&rapid::package_path(package));
        let bytes = self
            .store
            .get(&path)
            .await?
            .ok_or_else(|| Failure::bucket(format!("{path} is missing")))?;
        Ok(rapid::package_files(&bytes)
            .map_err(Failure::bucket)?
            .iter()
            .map(|f| key(&rapid::pool_path(&f.md5)))
            .collect())
    }

    async fn fetch_map(
        self: Arc<Self>,
        name: String,
        found: MapFile,
        job: Arc<Progress>,
    ) -> Result<(), Failure> {
        let _slot = self.map_slots.acquire().await.map_err(closed)?;
        job.started.store(true, Ordering::Relaxed);
        job.total.store(found.size, Ordering::Relaxed);
        let bytes = self.download_map(&found).await?;
        job.done.store(found.size, Ordering::Relaxed);
        let path = map_path(&name);
        if let Some(other) = held_namesake(&self.loaded_state().await?.index, &name) {
            return Err(Failure::told(namesake(&other)));
        }
        self.put_minimap(&path, bytes.clone()).await?;
        self.store.put(&key(&path), bytes, IMMUTABLE).await?;
        self.add_map(name, path, found.md5).await
    }

    // Writes the minimap of the archive stored at `path`; a minimap that cannot be read is
    // logged and left out. Only the bucket's failure is an error.
    async fn put_minimap(&self, path: &str, archive: Bytes) -> Result<bool, Failure> {
        let read = tokio::task::spawn_blocking(move || minimap_of(&archive))
            .await
            .map_err(joined)?;
        match read {
            Ok(minimap) => {
                let target = key(&minimap_path(path));
                self.store
                    .put(&target, Bytes::from(minimap), IMMUTABLE)
                    .await?;
                Ok(true)
            }
            Err(reason) => {
                tracing::warn!(target: "content", %path, %reason, "no minimap");
                Ok(false)
            }
        }
    }

    /// Writes the minimap of every held map that has none (maps stored before the relay wrote
    /// minimaps), one after the other.
    pub async fn backfill_minimaps(&self) -> Result<Backfill, Failure> {
        let paths: Vec<String> = {
            let state = self.loaded_state().await?;
            state.index.maps.values().map(|m| m.path.clone()).collect()
        };
        let held: HashSet<String> = self.store.list(&key("maps/")).await?.into_iter().collect();
        let mut done = Backfill::default();
        for path in paths {
            if held.contains(&key(&minimap_path(&path))) {
                done.had += 1;
                continue;
            }
            let Some(archive) = self.store.get(&key(&path)).await? else {
                done.failed.push(format!("{path}: missing"));
                continue;
            };
            match self.put_minimap(&path, archive).await? {
                true => done.written.push(path),
                false => done.failed.push(path),
            }
        }
        Ok(done)
    }

    // The map's archive from the first mirror that gives the right bytes.
    async fn download_map(&self, found: &MapFile) -> Result<Bytes, Failure> {
        let mut last = Failure::source("the finder named no mirror");
        for url in &found.mirrors {
            let bytes = match self.source.map_archive(url, found.size).await {
                Ok(bytes) => bytes,
                Err(e) => {
                    last = e;
                    continue;
                }
            };
            if bytes.len() as u64 == found.size && md5_hex(bytes.clone()).await? == found.md5 {
                return Ok(bytes);
            }
            last = Failure {
                told: "the map's archive does not match the finder's md5 and size".into(),
                detail: format!("{url} does not match the finder's md5 and size"),
            };
        }
        Err(last)
    }

    async fn add_map(&self, name: String, path: String, md5: String) -> Result<(), Failure> {
        let mut state = self.loaded_state().await?;
        let entry = MapEntry {
            path,
            md5,
            asked: now_secs(),
        };
        state.index.maps.insert(name, entry);
        let dropped: Vec<MapEntry> = state
            .index
            .maps_to_drop(self.limits.keep_maps)
            .iter()
            .filter_map(|n| state.index.maps.remove(n))
            .collect();
        self.write_indexes(&state.index).await?;
        for map in dropped {
            self.store.delete(&key(&minimap_path(&map.path))).await?;
            self.store.delete(&key(&map.path)).await?;
        }
        Ok(())
    }

    async fn write_indexes(&self, index: &Index) -> Result<(), Failure> {
        let versions = Bytes::from(index.versions_file());
        self.store
            .put(&key(rapid::VERSIONS_PATH), versions, SHORT)
            .await?;
        self.store
            .put(INDEX_KEY, Bytes::from(index.to_bytes()), PRIVATE)
            .await
    }
}

/// What a backfill of minimaps did: the maps that had one, the archives it wrote one for, and
/// those whose minimap could not be read.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Backfill {
    pub had: usize,
    pub written: Vec<String>,
    pub failed: Vec<String>,
}

fn failed(reason: &str) -> Status {
    Status::Failed {
        reason: reason.to_string(),
    }
}

// A lookup before any job (BAR's versions, the file finder) that failed: logged, told in general.
fn lookup_failed(failure: &Failure) -> Status {
    tracing::warn!(target: "content", reason = %failure, "lookup failed");
    failed(&failure.told)
}

fn map_path(name: &str) -> String {
    format!("maps/{}", map_file_name(name))
}

fn namesake(other: &str) -> String {
    format!("the map {other} is stored under the same file name")
}

// A held map other than `name` whose archive has the same path.
fn held_namesake(index: &Index, name: &str) -> Option<String> {
    let path = map_path(name);
    index
        .maps
        .iter()
        .find(|(n, m)| n.as_str() != name && m.path == path)
        .map(|(n, _)| n.clone())
}

// A map other than `want` being fetched whose archive has the same path.
fn fetched_namesake(jobs: &HashMap<Want, Job>, want: &Want) -> Option<String> {
    let Want::Map(name) = want else {
        return None;
    };
    let path = map_path(name);
    jobs.iter().find_map(|(w, job)| match w {
        Want::Map(n) if n != name && job.failed.is_none() && map_path(n) == path => Some(n.clone()),
        _ => None,
    })
}

// The md5 of `bytes`, hashed off the threads that forward connections.
async fn md5_hex(bytes: Bytes) -> Result<String, Failure> {
    use md5::{Digest, Md5};
    tokio::task::spawn_blocking(move || hex::encode(Md5::digest(&bytes)))
        .await
        .map_err(joined)
}

fn joined(e: tokio::task::JoinError) -> Failure {
    Failure {
        told: "the relay failed".into(),
        detail: e.to_string(),
    }
}

fn closed(e: tokio::sync::AcquireError) -> Failure {
    Failure::told(e.to_string())
}
