// What the pieces and reactions of the town are called. Each one goes in a node of its own, so that i18n.js finds it.

export const PIECE_NAMES = {
  house: 'House', tree: 'Tree', path: 'Path', water: 'Water',
  cafe: 'Café', library: 'Library', cinema: 'Cinema', square: 'Town square',
  field: 'Playing field', workshop: 'Workshop', greenhouse: 'Greenhouse', arcade: 'Arcade', garden: 'Garden',
};

export const REACTION_NAMES = {
  arch: 'an arch', terrace: 'a row of houses', tower: 'a tower', skybridge: 'a bridge between towers',
  lighthouse: 'a lighthouse', garden: 'a hidden garden', street: 'street lamps', tables: 'tables outside',
  clock: 'a clock tower', premiere: 'an opening night', lanterns: 'lanterns in the trees', wood: 'a small wood',
  bridge: 'a bridge', lake: 'a lake', crowd: 'a crowd', signs: 'a workshop street', flowers: 'flowers all around',
  neon: 'arcade lights', market: 'a market street', ring: 'a tram', regatta: 'a regatta',
  cabin: 'a cabin in the woods', fair: 'a town fair',
};

/** The kinds of activity, as the rest of the app names them. */
export const ACTIVITY_NAMES = {
  food: 'Food', learn: 'Learn something', video: 'Videos', social: 'Social',
  sport: 'Sport', create: 'Create', chill: 'Chill', game: 'Games',
};
