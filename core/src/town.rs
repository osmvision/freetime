//! The paper town: which activities give a piece, and its file on this PC. What a town looks like is
//! none of Rust's business: `desktop/ui/js/town/rules.js` is the only place that understands one, and
//! here it is text, kept so that neither a crash nor a mistake can lose it.

use crate::book::{done, local_day};
use crate::history::{Entry, History, RATE_WINDOW_SECS};
use crate::model::Category;
use crate::{config, store};
use anyhow::{bail, Context, Result};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};

/// A piece for the town: one activity you really did. The same id and time are the same piece.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Piece {
    pub id: String,
    pub ts: i64,
    pub kind: Category,
    pub title: String,
    /// The day it was picked, like "2026-12-17": an idea gives one piece a day.
    pub day: String,
}

/// You said you did it: stamped, rated either way, or "done, not rated". Stricter than the ticket
/// book, where a pick counts from Start: a stamp there can be taken back, a placed piece can't.
fn confirmed(e: &Entry) -> bool {
    e.imprint.is_some() || (done(e) && (e.rating.is_some() || e.skip_rating))
}

/// The pieces this history gives, oldest first. `day_one`: the town is new, so old picks that were
/// never answered count too, as in the ticket book, once freetime no longer asks about them.
/// The town adds what it doesn't have yet (`addEarned` in rules.js) and never gives one back.
pub fn earned(history: &History, day_one: bool, now: i64) -> Vec<Piece> {
    let settled = |e: &Entry| day_one && done(e) && now - e.ts > RATE_WINDOW_SECS;
    let mut entries: Vec<&Entry> = history.entries.iter().filter(|e| !e.played_here() && (confirmed(e) || settled(e))).collect();
    entries.sort_by_key(|e| e.ts);
    let mut given = HashSet::new();
    entries
        .into_iter()
        .filter_map(|e| {
            let day = local_day(e.ts)?;
            given.insert((e.id.as_str(), day)).then(|| Piece {
                id: e.id.clone(),
                ts: e.ts,
                kind: e.category,
                title: e.title.clone(),
                day: day.to_string(),
            })
        })
        .collect()
}

// ---------------------------------------------------------------- the file

/// The town and the save before it, as they are on the disk, or None for a file that isn't there.
#[derive(Debug, PartialEq, Serialize)]
pub struct Saved {
    pub town: Option<String>,
    pub backup: Option<String>,
}

/// One change at a time: each looks at the file before touching it.
static CHANGING: Mutex<()> = Mutex::new(());

fn path() -> PathBuf {
    config::data_dir().join("town.json")
}

pub fn read() -> Result<Saved> {
    read_at(&path())
}

/// Saves the town if the file still holds `base`, the text last read (None: no file yet). Otherwise
/// another window changed it: returns false, with nothing written, and the change is to be made again
/// on the new text.
pub fn write(base: Option<&str>, text: &str) -> Result<bool> {
    write_at(&path(), base, text)
}

/// Moves a town that can't be read out of the way, to `town.damaged.json`, if the file still holds
/// `text`. Returns false when it changed in the meantime.
pub fn set_aside(text: &str) -> Result<bool> {
    set_aside_at(&path(), text)
}

/// Deletes the town with everything kept beside it: its backup and the damaged ones.
pub fn delete() -> Result<()> {
    delete_at(&path())
}

fn read_at(path: &Path) -> Result<Saved> {
    Ok(Saved { town: text_of(path)?, backup: text_of(&path.with_file_name("town.bak.json"))? })
}

/// A file that can't be read right now is an error, never an empty town: it would be written over.
fn text_of(path: &Path) -> Result<Option<String>> {
    match store::read(path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e).with_context(|| format!("reading {}", path.display())),
    }
}

fn whole(text: &str) -> bool {
    serde_json::from_str::<serde::de::IgnoredAny>(text).is_ok()
}

fn write_at(path: &Path, base: Option<&str>, text: &str) -> Result<bool> {
    if !whole(text) {
        bail!("That isn't a whole town.");
    }
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    let last = text_of(path)?;
    if last.as_deref() != base {
        return Ok(false);
    }
    match last {
        // Only a file that still reads becomes the backup: a damaged one never replaces a good one.
        Some(last) if whole(&last) => {
            let _ = store::write(&path.with_file_name("town.bak.json"), last);
        }
        Some(_) => move_aside(path)?,
        None => {}
    }
    store::write(path, text)?;
    Ok(true)
}

fn set_aside_at(path: &Path, text: &str) -> Result<bool> {
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    if text_of(path)?.as_deref() != Some(text) {
        return Ok(false);
    }
    move_aside(path)?;
    Ok(true)
}

fn delete_at(path: &Path) -> Result<()> {
    let _one = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
    let folder = path.parent().context("no folder")?;
    // The backup goes first: alone, it would bring the town back.
    let mut files = vec![path.with_file_name("town.bak.json"), path.to_path_buf()];
    files.extend(fs::read_dir(folder).into_iter().flatten().flatten().map(|f| f.path()).filter(|f| {
        f.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("town.damaged") && n.ends_with(".json"))
    }));
    for file in files {
        match fs::remove_file(&file) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e).with_context(|| format!("deleting {}", file.display())),
            _ => {}
        }
    }
    Ok(())
}

/// Under a name of its own each time: an older damaged town may still be wanted.
fn move_aside(path: &Path) -> Result<()> {
    let names = std::iter::once("town.damaged.json".to_string()).chain((2..).map(|n| format!("town.damaged-{n}.json")));
    let free = names.map(|n| path.with_file_name(n)).find(|p| !p.exists()).context("no free name")?;
    fs::rename(path, &free).with_context(|| format!("setting {} aside", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::{Imprint, Tuning};
    use chrono::{Local, TimeZone};

    fn at(d: u32, h: u32) -> i64 {
        Local.with_ymd_and_hms(2026, 11, d, h, 0, 0).single().unwrap().timestamp()
    }

    fn entry(id: &str, ts: i64, rating: Option<i8>) -> Entry {
        Entry { id: id.into(), category: Category::Food, title: id.into(), tags: vec![], ts, rating, skip_rating: false, minutes: None, imprint: None }
    }

    fn history(entries: Vec<Entry>) -> History {
        History { entries, ..History::default() }
    }

    fn ids(history: &History, day_one: bool, now: i64) -> Vec<String> {
        earned(history, day_one, now).into_iter().map(|p| p.id).collect()
    }

    #[test]
    fn a_piece_comes_from_each_way_to_say_you_did_it_and_not_from_start() {
        let t = at(10, 12);
        let mut stamped = entry("idea:stamped", t, None);
        stamped.stamp(Imprint::default());
        let mut unrated = entry("idea:done-not-rated", t, None);
        unrated.rate(None);
        let h = history(vec![
            entry("idea:started", t, None),
            stamped,
            entry("idea:loved", t, Some(1)),
            entry("idea:not-for-me", t, Some(-1)),
            unrated,
            entry("idea:did-not", t, Some(0)),
        ]);
        assert_eq!(ids(&h, false, t), ["idea:stamped", "idea:loved", "idea:not-for-me", "idea:done-not-rated"]);
        let p = &earned(&h, false, t)[1];
        assert_eq!(serde_json::to_value(p).unwrap(), serde_json::json!({ "id": "idea:loved", "ts": t, "kind": "food", "title": "idea:loved", "day": "2026-11-10" }));
    }

    #[test]
    fn a_stamp_stays_confirmed_whatever_is_answered_later_but_a_rating_can_be_taken_back() {
        let t = at(10, 12);
        let mut h = history(vec![entry("idea:a", t, None), entry("idea:b", t, Some(1))]);
        h.entries[0].stamp(Imprint::default());
        for e in &mut h.entries {
            e.rate(Some(0));
        }
        // The town keeps the piece "idea:b" gave before: rules.js never removes one.
        assert_eq!(ids(&h, false, t), ["idea:a"]);
    }

    #[test]
    fn an_idea_gives_one_piece_a_day_and_other_ideas_count_normally() {
        let mut entries: Vec<Entry> = (8..18).map(|hour| entry("idea:walk", at(10, hour), Some(1))).collect();
        entries.push(entry("idea:pasta", at(10, 19), Some(-1)));
        entries.push(entry("idea:walk", at(11, 9), Some(1)));
        let got = earned(&history(entries), false, at(12, 0));
        let got: Vec<_> = got.iter().map(|p| (p.id.as_str(), p.ts, p.day.as_str())).collect();
        assert_eq!(got, [("idea:walk", at(10, 8), "2026-11-10"), ("idea:pasta", at(10, 19), "2026-11-10"), ("idea:walk", at(11, 9), "2026-11-11")]);
    }

    #[test]
    fn on_day_one_old_picks_count_like_in_the_ticket_book_then_never_again() {
        let now = at(28, 12);
        let h = history(vec![
            entry("idea:old", at(5, 12), None),
            entry("idea:old-did-not", at(5, 12), Some(0)),
            entry("idea:still-asked", at(20, 12), None),
            entry("idea:rated", at(27, 12), Some(1)),
        ]);
        assert_eq!(ids(&h, true, now), ["idea:old", "idea:rated"]);
        assert_eq!(ids(&h, false, now), ["idea:rated"]);
    }

    #[test]
    fn games_played_inside_freetime_give_nothing_but_a_game_or_a_video_you_picked_does() {
        let t = at(1, 12);
        let mut h = history(vec![entry("steam:570", t, Some(1)), entry("yt:abc", t, Some(1)), entry("mine:1", t, Some(1))]);
        for id in ["quiz:2026-11-01", "puzzle:path:2026-11-01"] {
            h.entries.push(entry(id, t, Some(1)));
            h.entries.push(entry(id, t + 1, None));
        }
        assert_eq!(ids(&h, true, at(28, 0)), ["steam:570", "yt:abc", "mine:1"]);
    }

    #[test]
    fn preferences_from_another_device_give_each_activity_once() {
        let mut h = history(vec![entry("idea:here", at(10, 12), Some(1))]);
        let there: Tuning = history(vec![entry("idea:here", at(10, 12), Some(1)), entry("idea:there", at(9, 12), Some(-1)), entry("idea:started", at(9, 13), None)]).tuning();
        h.merge_tuning(there.clone());
        let once = earned(&h, false, at(12, 0));
        h.merge_tuning(there);
        assert_eq!(earned(&h, false, at(12, 0)), once);
        assert_eq!(once.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["idea:there", "idea:here"]);
    }

    /// A folder of its own for each test, never the real one.
    fn temp_town(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("freetime-town-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir.join("town.json")
    }

    fn files(path: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(path.parent().unwrap()).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        names
    }

    const ONE: &str = r#"{"version":1,"n":1}"#;
    const TWO: &str = r#"{"version":1,"n":2}"#;

    #[test]
    fn the_file_keeps_the_save_before_it() {
        let path = temp_town("backup");
        assert_eq!(read_at(&path).unwrap(), Saved { town: None, backup: None });
        assert!(write_at(&path, None, ONE).unwrap());
        assert!(write_at(&path, Some(ONE), TWO).unwrap());
        assert_eq!(read_at(&path).unwrap(), Saved { town: Some(TWO.into()), backup: Some(ONE.into()) });
        assert_eq!(files(&path), ["town.bak.json", "town.json"]);
        assert!(write_at(&path, Some(TWO), "{\"version\":1,").is_err(), "half a town is never written");
        assert_eq!(read_at(&path).unwrap().town.as_deref(), Some(TWO));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn two_windows_never_write_over_each_other() {
        let path = temp_town("windows");
        write_at(&path, None, ONE).unwrap();
        assert!(!write_at(&path, None, TWO).unwrap(), "thought there was no town");
        assert!(write_at(&path, Some(ONE), TWO).unwrap());
        assert!(!write_at(&path, Some(ONE), r#"{"version":1,"n":3}"#).unwrap(), "read before the other one wrote");
        assert_eq!(read_at(&path).unwrap().town.as_deref(), Some(TWO));
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_write_cut_off_half_way_loses_nothing() {
        let path = temp_town("cut");
        write_at(&path, None, ONE).unwrap();
        write_at(&path, Some(ONE), TWO).unwrap();
        // The app closed while writing the new file, before it took the place of the old one.
        fs::write(store::sibling(&path, ".1-0.tmp"), &TWO.as_bytes()[..7]).unwrap();
        assert_eq!(read_at(&path).unwrap().town.as_deref(), Some(TWO));

        // The file itself cut short, by a disk or another program.
        let cut = &TWO[..7];
        fs::write(&path, cut).unwrap();
        assert_eq!(read_at(&path).unwrap(), Saved { town: Some(cut.into()), backup: Some(ONE.into()) });
        assert!(!set_aside_at(&path, TWO).unwrap(), "only the text that was found damaged");
        assert!(set_aside_at(&path, cut).unwrap());
        assert_eq!(read_at(&path).unwrap(), Saved { town: None, backup: Some(ONE.into()) });
        assert!(write_at(&path, None, TWO).unwrap());
        assert_eq!(fs::read_to_string(path.with_file_name("town.damaged.json")).unwrap(), cut);

        // Even without being told: a damaged file is moved, never written over, and spares the backup.
        fs::write(&path, cut).unwrap();
        assert!(write_at(&path, Some(cut), TWO).unwrap());
        assert_eq!(read_at(&path).unwrap(), Saved { town: Some(TWO.into()), backup: Some(ONE.into()) });
        assert_eq!(fs::read_to_string(path.with_file_name("town.damaged-2.json")).unwrap(), cut);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn deleting_leaves_nothing_behind_and_touches_nothing_else() {
        let path = temp_town("delete");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        assert!(delete_at(&path).is_ok(), "no town yet");
        for name in ["town.json", "town.bak.json", "town.damaged.json", "town.damaged-2.json", "history.json"] {
            fs::write(path.with_file_name(name), ONE).unwrap();
        }
        delete_at(&path).unwrap();
        let left: Vec<_> = fs::read_dir(path.parent().unwrap()).unwrap().map(|f| f.unwrap().file_name()).collect();
        assert_eq!(left, ["history.json"]);
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_file_that_cannot_be_read_is_not_taken_for_no_town() {
        let path = temp_town("held");
        fs::create_dir_all(&path).unwrap(); // a folder in its place: reading fails, but it is there
        assert!(read_at(&path).is_err());
        assert!(write_at(&path, None, ONE).is_err());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }
}
