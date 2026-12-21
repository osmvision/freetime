//! Friends' feed: what you and your friends shared in the last 7 days, with reactions, and the
//! social settings (notifications, quiet hours, sharing). Signed in only for the feed.

use crate::commands::{err, live_session, AppState};
use freetime_core::{
    account::{shareable_id, Client, FeedOptions},
    config::Config,
};
use serde::{Deserialize, Serialize};
use tauri::State;

type Res<T> = Result<T, String>;

#[tauri::command(async)]
pub fn friend_feed(state: State<'_, AppState>) -> Res<serde_json::Value> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.friend_feed(&s).map_err(err)
}

#[derive(Deserialize)]
pub struct NewPost {
    kind: String,
    idea_id: Option<String>,
    title: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    detail: String,
}

#[tauri::command(async)]
pub fn share_post(state: State<'_, AppState>, post: NewPost) -> Res<i64> {
    let s = live_session(&state)?;
    // Only ids the app itself makes: built-in ideas, Steam games, videos, Epic games, quizzes.
    let idea = post.idea_id.filter(|id| shareable_id(id));
    Client::new()
        .map_err(err)?
        .share_post(&s, &post.kind, idea.as_deref(), &post.title, &post.category, &post.detail)
        .map_err(err)
}

/// How many friends would see a post; `supported: false` from a server without sentences.
#[tauri::command(async)]
pub fn feed_options(state: State<'_, AppState>) -> Res<FeedOptions> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.feed_options(&s).map_err(err)
}

#[derive(Deserialize)]
pub struct NewActivityPost {
    client: String,
    idea_id: String,
    title: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    note: String,
}

/// Shows your friends something you did, with your sentence. The same `client` twice posts once.
#[tauri::command(async)]
pub fn post_activity(state: State<'_, AppState>, post: NewActivityPost) -> Res<i64> {
    if !shareable_id(&post.idea_id) {
        return Err("This idea can’t be shown to friends.".into());
    }
    let s = live_session(&state)?;
    Client::new()
        .map_err(err)?
        .post_activity(&s, &post.client, &post.idea_id, &post.title, &post.category, &post.note)
        .map_err(err)
}

#[tauri::command(async)]
pub fn delete_post(state: State<'_, AppState>, id: i64) -> Res<()> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.delete_post(&s, id).map_err(err)
}

#[tauri::command(async)]
pub fn toggle_reaction(state: State<'_, AppState>, post: i64, emoji: String) -> Res<bool> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.toggle_reaction(&s, post, &emoji).map_err(err)
}

#[derive(Serialize, Deserialize)]
pub struct SocialPrefs {
    notify_messages: bool,
    notify_invites: bool,
    notify_free_together: bool,
    quiet_hours: bool,
    /// "ask", "always" or "never"
    share_activity: String,
}

#[tauri::command(async)]
pub fn get_social_prefs() -> Res<SocialPrefs> {
    let c = Config::load().map_err(err)?;
    Ok(SocialPrefs {
        notify_messages: c.notify_messages,
        notify_invites: c.notify_invites,
        notify_free_together: c.notify_free_together,
        quiet_hours: c.quiet_hours,
        share_activity: c.share_activity,
    })
}

#[tauri::command(async)]
pub fn set_social_prefs(prefs: SocialPrefs) -> Res<SocialPrefs> {
    let mut c = Config::load().map_err(err)?;
    c.notify_messages = prefs.notify_messages;
    c.notify_invites = prefs.notify_invites;
    c.notify_free_together = prefs.notify_free_together;
    c.quiet_hours = prefs.quiet_hours;
    c.share_activity = match prefs.share_activity.as_str() {
        "always" | "never" => prefs.share_activity,
        _ => "ask".to_string(),
    };
    c.save().map_err(err)?;
    get_social_prefs()
}

/// Streaks together with each friend (weeks in a row with an accepted invite, one wildcard a
/// month). Keyed by friend id; friends with nothing together yet are left out.
#[tauri::command(async)]
pub fn together_streaks(state: State<'_, AppState>) -> Res<std::collections::HashMap<String, freetime_core::streaks::Streak>> {
    let s = live_session(&state)?;
    let weeks = Client::new().map_err(err)?.together_weeks(&s).map_err(err)?;
    let today = chrono::Local::now().date_naive();
    Ok(freetime_core::streaks::by_friend(weeks, today))
}

#[tauri::command(async)]
pub fn report_post(state: State<'_, AppState>, id: i64, reason: String, details: String) -> Res<()> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.report_post(&s, id, &reason, &details).map_err(err)
}

#[tauri::command(async)]
pub fn reported_posts(state: State<'_, AppState>) -> Res<serde_json::Value> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.reported_posts(&s).map_err(err)
}

#[tauri::command(async)]
pub fn decide_reported_post(state: State<'_, AppState>, report: i64, remove: bool) -> Res<()> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.decide_reported_post(&s, report, remove).map_err(err)
}

#[tauri::command(async)]
pub fn reported_people(state: State<'_, AppState>) -> Res<serde_json::Value> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.reported_people(&s).map_err(err)
}

#[tauri::command(async)]
pub fn decide_reported_person(state: State<'_, AppState>, report: i64, warn: bool) -> Res<()> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.decide_reported_person(&s, report, warn).map_err(err)
}

/// The team's decisions about your posts and reports (signed out: none).
#[tauri::command(async)]
pub fn my_notices(state: State<'_, AppState>) -> Res<serde_json::Value> {
    let Ok(s) = live_session(&state) else { return Ok(serde_json::json!([])) };
    Client::new().map_err(err)?.my_notices(&s).map_err(err)
}

#[tauri::command(async)]
pub fn notices_seen(state: State<'_, AppState>, last: i64) -> Res<()> {
    let s = live_session(&state)?;
    Client::new().map_err(err)?.notices_seen(&s, last).map_err(err)
}
