use crate::engine::arg;
use anyhow::{bail, Context, Result};
use chrono::{DateTime, Local};
use freetime_core::{
    account::{shareable_id, Client, NewEvening, NewInvite, ProfileEdit},
    duel,
    history::History,
    quiz::{self, QuizLog},
    ranked, streaks,
};
use serde_json::{json, Value};

pub fn invoke(
    cmd: &str,
    args: &Value,
    token: Option<&str>,
    history: &History,
    quizzes: &QuizLog,
    now: DateTime<Local>,
) -> Result<Value> {
    if cmd == "sync_points" && token.is_none() {
        return Ok(Value::Null);
    }
    let token = token.context("Sign in to use this feature")?;
    let client = Client::new()?;
    let session = client.browser_session(token, now.timestamp())?;
    let text = |name| arg::<String>(args, name);
    let value = match cmd {
        "ranked_overview" => {
            let scope = text("scope")?;
            if !matches!(scope.as_str(), "friends" | "global") {
                bail!("unknown leaderboard");
            }
            let today = ranked::sync_points(&client, &session, history, quizzes, now)?;
            json!(ranked::overview(&client, &session, scope, today, now.date_naive())?)
        }
        "sync_points" => {
            ranked::sync_points(&client, &session, history, quizzes, now)?;
            Value::Null
        }
        "player_card" => json!(ranked::card(&client, &session, &text("userId")?)?),
        "visit_town" => json!(client.visit_town(&session, arg::<Option<String>>(args, "userId")?.as_deref())?),
        "share_town" => {
            let sheet = &args["sheet"];
            client.share_town(&session, (!sheet.is_null()).then_some(sheet))?;
            Value::Null
        }
        "friend_feed" => client.friend_feed(&session)?,
        "feed_options" => json!(client.feed_options(&session)?),
        "share_post" => {
            let post = &args["post"];
            let idea = post["idea_id"].as_str().filter(|id| shareable_id(id));
            let part = |name: &str| post[name].as_str().unwrap_or_default();
            json!(client.share_post(&session, part("kind"), idea, part("title"), part("category"), part("detail"))?)
        }
        "post_activity" => {
            let post = &args["post"];
            let part = |name: &str| post[name].as_str().unwrap_or_default();
            if !shareable_id(part("idea_id")) {
                bail!("This idea can’t be shown to friends.");
            }
            json!(client.post_activity(&session, part("client"), part("idea_id"), part("title"), part("category"), part("note"))?)
        }
        "delete_post" => {
            client.delete_post(&session, arg(args, "id")?)?;
            Value::Null
        }
        "toggle_reaction" => json!(client.toggle_reaction(&session, arg(args, "post")?, &text("emoji")?)?),
        "together_streaks" => json!(streaks::by_friend(client.together_weeks(&session)?, now.date_naive())),
        "set_global_ranking" => {
            client.set_show_in_global(&session, arg(args, "enabled")?)?;
            Value::Null
        }
        "get_account" => {
            json!({"id":session.user_id,"email":session.email,"profile":client.profile(&session)?})
        }
        "save_profile" => {
            json!(client.update_profile(&session, &arg::<ProfileEdit>(args, "edit")?)?)
        }
        "profile_photos" => json!(client.profile_photos(&session, &arg::<Vec<String>>(args, "ids")?)?),
        "reset_friend_tag" => json!(client.reset_friend_tag(&session)?),
        "export_my_data" => client.export_my_data(&session)?,
        "delete_my_account" => {
            client.delete_my_account(&session)?;
            Value::Null
        }
        "report_post" => {
            client.report_post(&session, arg(args, "id")?, &text("reason")?, &text("details")?)?;
            Value::Null
        }
        "reported_posts" => client.reported_posts(&session)?,
        "decide_reported_post" => {
            client.decide_reported_post(&session, arg(args, "report")?, arg(args, "remove")?)?;
            Value::Null
        }
        "reported_people" => client.reported_people(&session)?,
        "decide_reported_person" => {
            client.decide_reported_person(&session, arg(args, "report")?, arg(args, "warn")?)?;
            Value::Null
        }
        "my_notices" => client.my_notices(&session)?,
        "notices_seen" => {
            client.notices_seen(&session, arg(args, "last")?)?;
            Value::Null
        }
        "report_user" => {
            client.report(
                &session,
                &text("userId")?,
                &text("reason")?,
                &text("details")?,
                &arg::<Vec<i64>>(args, "messageIds")?,
            )?;
            Value::Null
        }
        "support_tickets" => json!(client.tickets(&session, arg::<Option<String>>(args, "status")?.as_deref())?),
        "support_ticket_photos" => json!(client.ticket_photos(&session, arg(args, "id")?)?),
        "update_support_ticket" => {
            client.update_ticket(&session, arg::<i64>(args, "id")?, &text("status")?, &text("note")?)?;
            Value::Null
        }
        "social_overview" => {
            json!({"me":session.user_id,"friends":client.friends(&session)?,"conversations":client.conversations(&session)?})
        }
        "friend_request" => json!(client.send_friend_request(&session, &text("tag")?)?),
        "accept_friend" => {
            client.accept_friend(&session, &text("userId")?)?;
            Value::Null
        }
        "unfriend" => {
            client.remove_friend(&session, &text("userId")?)?;
            Value::Null
        }
        "block_user" => {
            client.block(&session, &text("userId")?)?;
            Value::Null
        }
        "open_chat" => json!(client.open_direct(&session, &text("friend")?)?),
        "friend_groups" => json!(client.friend_groups(&session)?),
        "manage_friend_group" => json!(client.manage_friend_group(&session, &arg(args, "edit")?)?),
        "chat_messages" => {
            json!(client.messages(&session, &text("conversation")?, arg(args, "after")?)?)
        }
        "send_message" => {
            json!(client.send_message(&session, &text("conversation")?, &text("body")?)?)
        }
        "changed_messages" => json!(client.changed_messages(&session, &text("conversation")?, &text("since")?)?),
        "react_to_message" => client.toggle_message_reaction(&session, arg(args, "id")?, &text("emoji")?)?,
        "edit_message" => client.edit_message(&session, arg(args, "id")?, &text("body")?)?,
        "my_surprise" => client.my_surprise(&session)?,
        "surprise_seen" => {
            client.surprise_seen(&session, arg(args, "id")?)?;
            Value::Null
        }
        "mark_read" => {
            client.mark_read(&session, &text("conversation")?, arg(args, "upTo")?)?;
            Value::Null
        }
        "set_free" => json!(client.set_free(&session, arg(args, "minutes")?)?),
        "get_invites" => json!(client.invites(&session)?),
        "send_invites" => {
            let invites: Vec<NewInvite> = arg(args, "invites")?;
            if invites.len() > 20 {
                bail!("Invite at most 20 friends at once");
            }
            for invite in &invites {
                client.send_invite(&session, invite)?;
            }
            json!(invites.len())
        }
        "answer_invite" => {
            client.answer_invite(&session, arg(args, "id")?, arg(args, "accept")?)?;
            Value::Null
        }
        "cancel_invite" => {
            client.cancel_invite(&session, arg(args, "id")?)?;
            Value::Null
        }
        "meet_people" => json!({
            "visible": client.my_ranking(&session)?.show_in_global,
            "people": client.meet_people(&session)?,
        }),
        "request_friend" => json!(client.request_friend(&session, &text("userId")?)?),
        "my_duels" => json!(client.my_duels(&session)?),
        "create_duel" => json!(client.create_duel(&session, &text("friend")?)?),
        "duel_questions" => json!(duel::questions(&quiz::load(), &text("id")?, &arg::<Vec<String>>(args, "questions")?)?),
        "play_duel" => {
            let (id, questions): (String, Vec<String>) = (text("id")?, arg(args, "questions")?);
            let bank = quiz::load();
            let sent = duel::bank_answers(&bank, &id, &questions, &arg::<Vec<usize>>(args, "answers")?)?;
            let mut r = client.play_duel(&session, &id, &sent)?;
            r.key = duel::questions(&bank, &id, &questions)?.iter().map(|q| q.answer).collect();
            json!(r)
        }
        "drop_duel" => {
            client.drop_duel(&session, &text("id")?)?;
            Value::Null
        }
        "tower_duels" => json!(client.tower_duels(&session)?),
        "start_tower_round" => json!(client.start_tower_round(&session, arg(args, "rules")?)?),
        "create_tower_duel" => json!(client.create_tower_duel(
            &session,
            &text("opponent")?,
            &arg::<Vec<u32>>(args, "presses")?,
            arg(args, "seed")?,
            arg(args, "rules")?,
        )?),
        "open_tower_duel" => json!(client.open_tower_duel(&session, &text("id")?, arg(args, "rules")?)?),
        "play_tower_duel" => json!(client.play_tower_duel(&session, &text("id")?, &arg::<Vec<u32>>(args, "presses")?)?),
        "drop_tower_duel" => {
            client.drop_tower_duel(&session, &text("id")?)?;
            Value::Null
        }
        "tower_duel_runs" => json!(client.tower_duel_runs(&session, &text("id")?)?),
        "game_action" => client.game_action(&session, &arg::<Value>(args, "request")?)?,
        "my_matches" => client.my_matches(&session)?,
        "game_leaderboard" => client.game_leaderboard(&session, &text("game")?, &text("scope")?)?,
        "leave_match" => json!(client.leave_match(&session, &text("id")?)?),
        "match_here" => client.match_here(&session, &text("id")?)?,
        "head_to_head" => client.head_to_head(&session, &text("other")?, arg::<Option<String>>(args, "game").ok().flatten().as_deref())?,
        "share_daily_result" => {
            let score = arg::<Option<u32>>(args, "score").ok().flatten();
            client.share_daily_result(&session, &text("day")?, &text("kind")?, arg(args, "secs")?, score)?;
            Value::Null
        }
        "stop_sharing_daily_results" => {
            client.stop_sharing_daily_results(&session)?;
            Value::Null
        }
        "friends_daily_results" => client.friends_daily_results(&session, &text("day")?)?,
        "create_evening" => json!(client.create_evening(&session, &arg::<NewEvening>(args, "evening")?)?),
        "answer_evening" => {
            client.answer_evening(&session, arg(args, "id")?, &arg::<Vec<bool>>(args, "slots")?, arg::<Option<u8>>(args, "activity").ok().flatten())?;
            Value::Null
        }
        "settle_evening" => {
            client.settle_evening(&session, arg(args, "id")?, arg(args, "slot")?, arg(args, "activity")?)?;
            Value::Null
        }
        "cancel_evening" => {
            client.cancel_evening(&session, arg(args, "id")?)?;
            Value::Null
        }
        "my_evenings" => client.my_evenings(&session)?,
        "preferences_status" => {
            let v = client.my_preferences(&session)?;
            if v.is_null() { Value::Null } else { json!({ "saved_at": v["saved_at"] }) }
        }
        "forget_preferences" => {
            client.forget_my_preferences(&session)?;
            Value::Null
        }
        "hide_match" => {
            client.hide_match(&session, &text("id")?)?;
            Value::Null
        }
        "hide_finished_matches" => json!(client.hide_finished_matches(&session)?),
        _ => bail!("Unknown web command"),
    };
    Ok(value)
}
