//! The paper town: the pieces your activities gave, and its file (core/src/town.rs). The interface
//! alone knows what is in a town; nothing goes online.

use crate::commands::err;
use freetime_core::{
    history::{self, History},
    town::{self, Piece, Saved},
};

type Res<T> = Result<T, String>;

#[tauri::command(async)]
pub fn town_earned(day_one: bool) -> Vec<Piece> {
    town::earned(&History::load(), day_one, history::now())
}

#[tauri::command(async)]
pub fn read_town() -> Res<Saved> {
    town::read().map_err(err)
}

/// False when the file no longer holds `base`: read it again and make the change on that.
#[tauri::command(async)]
pub fn write_town(base: Option<String>, text: String) -> Res<bool> {
    town::write(base.as_deref(), &text).map_err(err)
}

#[tauri::command(async)]
pub fn set_town_aside(text: String) -> Res<bool> {
    town::set_aside(&text).map_err(err)
}

#[tauri::command(async)]
pub fn delete_town() -> Res<()> {
    town::delete().map_err(err)
}
