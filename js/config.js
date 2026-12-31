// Settings you are most likely to change.

// Where your data lives. Both of these are safe to be public.
// Never put the secret key (sb_secret_...) in this file.
export const SUPABASE_URL = 'https://cusozgedrqfzurhlqwqs.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_zYsiZxIGrcdNTjWXcKjUFg_Fzy7ajJ2';

// Starting timer lengths, in minutes. The Settings page changes these per account.
export const DEFAULTS = {
  focus: 25,
  rest: 5,
  longRest: 15,
  longEvery: 4, // a long break after this many sessions
  noLimit: false,
  sound: true,
  awake: true
};

// The quick picks for a journey's own focus length, in minutes, and the longest you can type.
export const QUICK_LENGTHS = [10, 25, 45];
export const MAX_LENGTH = 240;

// Extra time stops counting after this many hours, since by then you most likely walked away.
export const MAX_EXTRA_HOURS = 4;

// Leveling: hours per level, and how many minutes a finished task is worth.
export const HOURS_PER_LEVEL = 10;
export const TASK_XP_MINUTES = 10;

// Journey colors. "ink" is the bright color. "heat" goes from no time to the most time.
export const COLORS = {
  blue: { ink: '#9CC2FF', heat: ['#36363B', '#2B4C7E', '#4472B5', '#6F9EE3', '#B5D2FF'] },
  orange: { ink: '#F3B65F', heat: ['#36363B', '#6A4A1C', '#97702A', '#C8923E', '#FFCF87'] },
  green: { ink: '#8FD6A8', heat: ['#36363B', '#2A5A3D', '#3F8A5C', '#66B585', '#B4EBC7'] },
  pink: { ink: '#F2A0B5', heat: ['#36363B', '#6B3346', '#A04F6B', '#D07A96', '#FFC4D3'] },
  purple: { ink: '#C3B1F5', heat: ['#36363B', '#473C73', '#6B5BAB', '#9A88DB', '#D9CCFF'] }
};
