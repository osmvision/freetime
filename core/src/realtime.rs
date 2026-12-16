//! The live connection to Supabase Realtime: new messages and invites arrive the moment they are
//! saved, instead of on the next check.
//!
//! One websocket, only while signed in. The sign-in token goes in the join message (never in the
//! URL), and Realtime applies each table's Row Level Security to it, so the server only sends rows
//! this user may read: their own conversations' messages, and invites they sent or got.
//! Phoenix channel protocol (vsn 1.0.0): join, heartbeat every 25 s, access_token on refresh.

use crate::account::{Message, PROJECT_URL, PUBLISHABLE_KEY};
use anyhow::{anyhow, Result};
use serde_json::{json, Value};
use std::{
    io::ErrorKind,
    net::TcpStream,
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};
use tungstenite::{stream::MaybeTlsStream, Message as Frame, WebSocket};

const TOPIC: &str = "realtime:freetime";
/// Tower duels have their own channel: a channel that names a table the server doesn't have yet
/// gets nothing at all, and messages must not depend on that.
const TOWER_TOPIC: &str = "realtime:freetime-tower";
const HEARTBEAT: Duration = Duration::from_secs(25);
const READ_TIMEOUT: Duration = Duration::from_secs(2);

/// What the live connection reports.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// Subscribed: from now on, changes arrive live.
    Live,
    /// The connection dropped; it will retry.
    Down,
    Message(Message),
    /// A message of yours or a friend's was edited or got a reaction.
    MessageChanged(Message),
    /// An invite was created or answered: (id, its from_user, its to_user, status, title, starts_at).
    Invite { id: i64, from_user: String, to_user: String, status: String, title: String, category: String, starts_at: String, inserted: bool },
    /// A profile you may see changed (yours or a friend's): who, and their "free until" (None = not free).
    Profile { id: String, display_name: String, free_until: Option<String> },
    /// A quiz duel you're in was created or changed (someone played, declined or cancelled).
    Duel { id: String, challenger: String, opponent: String, status: String, inserted: bool },
    /// A Ticket Tower duel you're in was created or changed (opened, played, declined or cancelled).
    TowerDuel { id: String, challenger: String, opponent: String, status: String, inserted: bool },
    /// A game you're in was started or moved on: whose turn it is now (0 = player_a), if anyone's.
    Match { id: String, game: String, player_a: String, player_b: String, turn: Option<i64>, status: String, b_moved: bool, inserted: bool },
}

pub fn websocket_url() -> String {
    let host = PROJECT_URL.trim_start_matches("https://");
    format!("wss://{host}/realtime/v1/websocket?apikey={PUBLISHABLE_KEY}&vsn=1.0.0")
}

pub fn join_frame(token: &str, r#ref: u64) -> String {
    join(
        TOPIC,
        json!([
            { "event": "INSERT", "schema": "public", "table": "messages" },
            { "event": "UPDATE", "schema": "public", "table": "messages" },
            { "event": "*", "schema": "public", "table": "invites" },
            { "event": "UPDATE", "schema": "public", "table": "profiles" },
            { "event": "*", "schema": "public", "table": "duels" },
            { "event": "*", "schema": "public", "table": "matches" }
        ]),
        token,
        r#ref,
    )
}

pub fn tower_join_frame(token: &str, r#ref: u64) -> String {
    join(TOWER_TOPIC, json!([{ "event": "*", "schema": "public", "table": "tower_duels" }]), token, r#ref)
}

fn join(topic: &str, changes: Value, token: &str, r#ref: u64) -> String {
    json!({
        "topic": topic,
        "event": "phx_join",
        "payload": {
            "config": {
                "broadcast": { "self": false },
                "presence": { "key": "" },
                "postgres_changes": changes,
                "private": false
            },
            "access_token": token
        },
        "ref": r#ref.to_string(),
        "join_ref": r#ref.to_string()
    })
    .to_string()
}

pub fn heartbeat_frame(r#ref: u64) -> String {
    json!({ "topic": "phoenix", "event": "heartbeat", "payload": {}, "ref": r#ref.to_string() }).to_string()
}

pub fn token_frame(topic: &str, token: &str, r#ref: u64) -> String {
    json!({ "topic": topic, "event": "access_token", "payload": { "access_token": token }, "ref": r#ref.to_string() }).to_string()
}

/// Reads one frame from the server. Only well-formed changes of the subscribed tables come out.
pub fn parse(text: &str) -> Option<Event> {
    let v: Value = serde_json::from_str(text).ok()?;
    let event = v.get("event")?.as_str()?;
    let payload = v.get("payload")?;
    if event == "phx_reply" && v.get("topic")?.as_str()? == TOPIC {
        let ok = payload.get("status").and_then(Value::as_str) == Some("ok");
        // The join reply lists the subscriptions the server accepted.
        let subscribed = payload.pointer("/response/postgres_changes").and_then(Value::as_array).is_some_and(|a| !a.is_empty());
        return (ok && subscribed).then_some(Event::Live);
    }
    if event != "postgres_changes" {
        return None;
    }
    let data = payload.get("data")?;
    let record = data.get("record")?;
    let text_of = |k: &str| record.get(k).and_then(Value::as_str).map(str::to_string);
    match (data.get("table")?.as_str()?, data.get("type")?.as_str()?) {
        ("messages", kind @ ("INSERT" | "UPDATE")) => {
            let m = Message {
                id: record.get("id")?.as_i64()?,
                sender: text_of("sender")?,
                body: text_of("body")?,
                created_at: text_of("created_at")?,
                edited_at: text_of("edited_at"),
                reactions: record.get("reactions").filter(|r| r.is_object()).cloned().unwrap_or_else(|| serde_json::json!({})),
                conversation_id: text_of("conversation_id"),
            };
            Some(if kind == "INSERT" { Event::Message(m) } else { Event::MessageChanged(m) })
        }
        ("invites", kind @ ("INSERT" | "UPDATE")) => Some(Event::Invite {
            id: record.get("id")?.as_i64()?,
            from_user: text_of("from_user")?,
            to_user: text_of("to_user")?,
            status: text_of("status")?,
            title: text_of("title").unwrap_or_default(),
            category: text_of("category").unwrap_or_default(),
            starts_at: text_of("starts_at").unwrap_or_default(),
            inserted: kind == "INSERT",
        }),
        ("profiles", "UPDATE") => Some(Event::Profile {
            id: text_of("id")?,
            display_name: text_of("display_name").unwrap_or_default(),
            free_until: text_of("free_until"),
        }),
        ("duels", kind @ ("INSERT" | "UPDATE")) => Some(Event::Duel {
            id: text_of("id")?,
            challenger: text_of("challenger")?,
            opponent: text_of("opponent")?,
            status: text_of("status")?,
            inserted: kind == "INSERT",
        }),
        ("tower_duels", kind @ ("INSERT" | "UPDATE")) => Some(Event::TowerDuel {
            id: text_of("id")?,
            challenger: text_of("challenger")?,
            opponent: text_of("opponent")?,
            status: text_of("status")?,
            inserted: kind == "INSERT",
        }),
        ("matches", kind @ ("INSERT" | "UPDATE")) => Some(Event::Match {
            id: text_of("id")?,
            game: text_of("game")?,
            player_a: text_of("player_a")?,
            player_b: text_of("player_b")?,
            turn: record.get("turn").and_then(Value::as_i64),
            status: text_of("status")?,
            b_moved: record.get("b_moved").and_then(Value::as_bool).unwrap_or(false),
            inserted: kind == "INSERT",
        }),
        _ => None,
    }
}

fn set_read_timeout(ws: &mut WebSocket<MaybeTlsStream<TcpStream>>, t: Duration) {
    let stream = match ws.get_mut() {
        MaybeTlsStream::Plain(s) => s,
        MaybeTlsStream::NativeTls(s) => s.get_mut(),
        _ => return,
    };
    let _ = stream.set_read_timeout(Some(t));
}

/// One connection, until it drops, `stop` is set, or there is no token any more (signed out).
fn session(token: &dyn Fn() -> Option<String>, tower_duels: &dyn Fn() -> bool, on_event: &dyn Fn(Event), stop: &AtomicBool) -> Result<()> {
    let mut current = token().ok_or_else(|| anyhow!("signed out"))?;
    let (mut ws, _) = tungstenite::connect(websocket_url()).map_err(|e| anyhow!("realtime: {e}"))?;
    set_read_timeout(&mut ws, READ_TIMEOUT);
    let mut r#ref = 1u64;
    ws.send(Frame::Text(join_frame(&current, r#ref).into()))?;
    let mut topics = vec![TOPIC];
    if tower_duels() {
        r#ref += 1;
        ws.send(Frame::Text(tower_join_frame(&current, r#ref).into()))?;
        topics.push(TOWER_TOPIC);
    }
    let mut last_beat = Instant::now();
    let mut last_token_check = Instant::now();
    loop {
        if stop.load(Ordering::Relaxed) {
            let _ = ws.close(None);
            return Ok(());
        }
        if last_beat.elapsed() >= HEARTBEAT {
            r#ref += 1;
            ws.send(Frame::Text(heartbeat_frame(r#ref).into()))?;
            last_beat = Instant::now();
        }
        // A refreshed sign-in token is handed over so the subscription keeps its rights.
        if last_token_check.elapsed() >= Duration::from_secs(60) {
            last_token_check = Instant::now();
            match token() {
                Some(t) if t != current => {
                    current = t;
                    for topic in &topics {
                        r#ref += 1;
                        ws.send(Frame::Text(token_frame(topic, &current, r#ref).into()))?;
                    }
                }
                Some(_) => {}
                None => {
                    let _ = ws.close(None);
                    return Ok(());
                }
            }
        }
        match ws.read() {
            Ok(Frame::Text(text)) => {
                if let Some(e) = parse(&text) {
                    on_event(e);
                }
            }
            Ok(Frame::Close(_)) => return Err(anyhow!("realtime: closed by the server")),
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            Err(e) => return Err(anyhow!("realtime: {e}")),
        }
    }
}

/// Keeps a live connection while `token()` gives a sign-in token, reconnecting with a growing
/// pause (2 s up to 60 s) when it drops. Returns when `stop` is set. `tower_duels()` says, for each
/// connection, whether the server has tower duels to follow.
pub fn run(token: impl Fn() -> Option<String>, tower_duels: impl Fn() -> bool, on_event: impl Fn(Event), stop: &AtomicBool) {
    let mut pause = Duration::from_secs(2);
    while !stop.load(Ordering::Relaxed) {
        if token().is_none() {
            thread::sleep(Duration::from_secs(10));
            continue;
        }
        let started = Instant::now();
        let result = session(&token, &tower_duels, &on_event, stop);
        on_event(Event::Down);
        if result.is_ok() || started.elapsed() > Duration::from_secs(120) {
            pause = Duration::from_secs(2);
        }
        if stop.load(Ordering::Relaxed) {
            return;
        }
        thread::sleep(pause);
        pause = (pause * 2).min(Duration::from_secs(60));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_token_goes_in_the_join_message_not_the_url() {
        let url = websocket_url();
        assert!(url.starts_with("wss://tgvphbmbxfembnsfdxlp.supabase.co/realtime/v1/websocket?apikey=sb_publishable_"));
        assert!(!url.contains("access_token"));
        let join: Value = serde_json::from_str(&join_frame("TOKEN", 1)).unwrap();
        assert_eq!(join["event"], "phx_join");
        assert_eq!(join["payload"]["access_token"], "TOKEN");
        assert_eq!(join["payload"]["config"]["postgres_changes"].as_array().unwrap().len(), 6);
    }

    #[test]
    fn reads_a_new_message() {
        let frame = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"messages","type":"INSERT","schema":"public","record":{"id":42,"conversation_id":"3f0c1a2b-1111-4222-8333-444455556666","sender":"00000000-0000-4000-8000-00000000000a","body":"hi","created_at":"2026-11-18T19:00:00+00:00"}},"ids":[1]},"ref":null}"#;
        match parse(frame) {
            Some(Event::Message(m)) => {
                assert_eq!((m.id, m.body.as_str()), (42, "hi"));
                assert_eq!(m.conversation_id.as_deref(), Some("3f0c1a2b-1111-4222-8333-444455556666"));
                assert_eq!((m.edited_at, m.reactions), (None, serde_json::json!({})));
            }
            other => panic!("{other:?}"),
        }
        // An edit or a reaction arrives as an update of the same message.
        let changed = frame
            .replace("INSERT", "UPDATE")
            .replace(r#""body":"hi""#, r#""body":"hi!","edited_at":"2026-11-18T19:01:00+00:00","reactions":{"heart":["b"]}"#);
        match parse(&changed) {
            Some(Event::MessageChanged(m)) => {
                assert_eq!((m.id, m.body.as_str(), m.edited_at.as_deref()), (42, "hi!", Some("2026-11-18T19:01:00+00:00")));
                assert_eq!(m.reactions, serde_json::json!({ "heart": ["b"] }));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn reads_invites_and_the_join_reply() {
        let invite = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"invites","type":"UPDATE","record":{"id":7,"from_user":"a","to_user":"b","status":"accepted","title":"Hades","category":"game","starts_at":"2026-11-18T21:00:00+00:00"}}}}"#;
        assert!(matches!(parse(invite), Some(Event::Invite { id: 7, inserted: false, category, .. }) if category == "game"));
        let profile = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"profiles","type":"UPDATE","record":{"id":"b","display_name":"Julian","free_until":"2026-11-19T21:30:00+00:00"}}}}"#;
        assert_eq!(parse(profile), Some(Event::Profile { id: "b".into(), display_name: "Julian".into(), free_until: Some("2026-11-19T21:30:00+00:00".into()) }));
        let not_free = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"profiles","type":"UPDATE","record":{"id":"b","display_name":"Julian","free_until":null}}}}"#;
        assert!(matches!(parse(not_free), Some(Event::Profile { free_until: None, .. })));
        let joined = r#"{"topic":"realtime:freetime","event":"phx_reply","payload":{"status":"ok","response":{"postgres_changes":[{"id":1},{"id":2}]}},"ref":"1"}"#;
        assert_eq!(parse(joined), Some(Event::Live));
        let refused = r#"{"topic":"realtime:freetime","event":"phx_reply","payload":{"status":"error","response":{"reason":"bad token"}},"ref":"1"}"#;
        assert_eq!(parse(refused), None);
    }

    #[test]
    fn reads_duels() {
        let frame = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"duels","type":"INSERT","record":{"id":"d1","challenger":"a","opponent":"b","questions":["q001"],"challenger_score":null,"opponent_score":null,"status":"open"}}}}"#;
        assert_eq!(parse(frame), Some(Event::Duel { id: "d1".into(), challenger: "a".into(), opponent: "b".into(), status: "open".into(), inserted: true }));
        let done = frame.replace("INSERT", "UPDATE").replace("\"open\"", "\"done\"");
        assert_eq!(parse(&done), Some(Event::Duel { id: "d1".into(), challenger: "a".into(), opponent: "b".into(), status: "done".into(), inserted: false }));
    }

    #[test]
    fn tower_duels_have_their_own_channel() {
        // Older servers don't have the table: naming it here would cut everyone's messages.
        assert!(!join_frame("TOKEN", 1).contains("tower"));
        let join: Value = serde_json::from_str(&tower_join_frame("TOKEN", 2)).unwrap();
        assert_eq!(join["topic"], "realtime:freetime-tower");
        assert_eq!(join["payload"]["config"]["postgres_changes"], json!([{ "event": "*", "schema": "public", "table": "tower_duels" }]));
        // Its join never counts as being live, accepted or refused.
        let joined = r#"{"topic":"realtime:freetime-tower","event":"phx_reply","payload":{"status":"ok","response":{"postgres_changes":[{"id":1}]}},"ref":"2"}"#;
        assert_eq!(parse(joined), None);
        let frame = r#"{"topic":"realtime:freetime-tower","event":"postgres_changes","payload":{"data":{"table":"tower_duels","type":"INSERT","record":{"id":"t1","challenger":"a","opponent":"b","rules":1,"status":"open","challenger_score":null,"opponent_score":null,"opened_at":null}}}}"#;
        assert_eq!(parse(frame), Some(Event::TowerDuel { id: "t1".into(), challenger: "a".into(), opponent: "b".into(), status: "open".into(), inserted: true }));
    }

    #[test]
    fn reads_games() {
        let frame = r#"{"topic":"realtime:freetime","event":"postgres_changes","payload":{"data":{"table":"matches","type":"UPDATE","record":{"id":"m1","game":"four","player_a":"a","player_b":"b","state":{"board":[]},"turn":1,"status":"active","b_moved":true,"version":3}}}}"#;
        assert_eq!(
            parse(frame),
            Some(Event::Match { id: "m1".into(), game: "four".into(), player_a: "a".into(), player_b: "b".into(), turn: Some(1), status: "active".into(), b_moved: true, inserted: false })
        );
        let over = frame.replace("\"turn\":1", "\"turn\":null");
        assert!(matches!(parse(&over), Some(Event::Match { turn: None, .. })));
    }

    #[test]
    fn ignores_everything_else() {
        for frame in ["not json", "{}", r#"{"event":"presence_state","payload":{}}"#, r#"{"topic":"phoenix","event":"phx_reply","payload":{"status":"ok"}}"#,
            r#"{"event":"postgres_changes","payload":{"data":{"table":"profiles","type":"UPDATE","record":{}}}}"#,
            r#"{"event":"postgres_changes","payload":{"data":{"table":"messages","type":"INSERT","record":{"id":"x"}}}}"#] {
            assert_eq!(parse(frame), None, "{frame}");
        }
    }
}
