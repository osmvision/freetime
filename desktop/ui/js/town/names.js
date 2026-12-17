// What the pieces and reactions of the town are called. Each one goes in a node of its own, so that i18n.js finds it.

export const PIECE_NAMES = {
  house: 'House', tree: 'Tree', path: 'Path', water: 'Water',
  cafe: 'Café', library: 'Library', cinema: 'Cinema', square: 'Town square',
  field: 'Playing field', workshop: 'Workshop', greenhouse: 'Greenhouse', arcade: 'Arcade', garden: 'Garden',
};

/** Said when a stamp gives a landmark. */
export const PIECE_EARNED = {
  cafe: 'A café for your town', library: 'A library for your town', cinema: 'A cinema for your town',
  square: 'A town square for your town', field: 'A playing field for your town', workshop: 'A workshop for your town',
  greenhouse: 'A greenhouse for your town', arcade: 'An arcade for your town',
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
