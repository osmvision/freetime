//! Saving the user's files so that a crash, a power cut or two actions at once can't damage them.

use anyhow::{Context, Result};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::Duration,
};

/// An antivirus, a backup or a sync tool may hold a file for a moment: tried again for about 0.3 s.
const TRIES: u32 = 12;
const PAUSE: Duration = Duration::from_millis(25);

/// Replaces the file in one step: whatever happens, it holds the old content or the new one, whole.
pub fn write(path: &Path, content: impl AsRef<[u8]>) -> Result<()> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    // Next to the file: a rename is only one step on the same disk.
    let new = sibling(path, &format!(".{}-{}.tmp", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)));
    let done = fs::File::create(&new)
        .and_then(|mut f| {
            f.write_all(content.as_ref())?;
            f.sync_all() // on the disk before it takes the place of the old one
        })
        .and_then(|()| patiently(|| fs::rename(&new, path)));
    if done.is_err() {
        let _ = fs::remove_file(&new);
    }
    done.with_context(|| format!("writing {}", path.display()))
}

/// Reads a file, waiting a little if something else holds it.
pub fn read(path: &Path) -> io::Result<Vec<u8>> {
    patiently(|| fs::read(path))
}

/// `history.json` with `.bak` gives `history.json.bak`.
pub fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(suffix);
    path.with_file_name(name)
}

fn patiently<T>(work: impl Fn() -> io::Result<T>) -> io::Result<T> {
    for _ in 1..TRIES {
        match work() {
            Err(e) if e.kind() != io::ErrorKind::NotFound => thread::sleep(PAUSE),
            answer => return answer,
        }
    }
    work()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_replaced_whole_and_nothing_is_left_behind() {
        let dir = std::env::temp_dir().join(format!("freetime-store-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let path = dir.join("sub").join("notes.json");
        write(&path, "first, and longer").unwrap();
        write(&path, "second").unwrap();
        assert_eq!(read(&path).unwrap(), b"second");
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1, "no temporary file stays");

        // A write that can't happen says so, keeps what was there and cleans up.
        let folder = dir.join("folder");
        fs::create_dir_all(folder.join("full")).unwrap();
        assert!(write(&folder, "x").is_err());
        assert!(folder.join("full").exists());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
        fs::remove_dir_all(&dir).unwrap();
    }
}
