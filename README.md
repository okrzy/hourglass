# Hourglass

A focus timer that tracks time toward your goals. It's a web app that installs on iPhone and desktop, works offline and syncs between devices.

## How it works

| File | What it does |
| --- | --- |
| `index.html` | The page everything loads into |
| `app.css` | All colors, sizes and layout |
| `js/config.js` | Settings you might want to change: colors, default timer lengths, the quick picks for a journey, leveling |
| `js/store.js` | Saves data on the device, sends changes to Supabase and catches up with other devices |
| `js/timer.js` | The timer. It does the math from the clock, so it stays right when the phone sleeps |
| `js/pages.js` | Today, Habits, single day, To do and Analytics |
| `js/forms.js` | Timer screen, journey and task pages, Settings, login |
| `js/chart.js` | The graphs and the numbers behind them |
| `js/ui.js` | Icons, buttons, pop ups and page routing |
| `js/alerts.js` | Sound, pop up alerts and keeping the screen on |
| `js/notifications.js` | The Notifications tab and signing a device up for alerts |
| `sw.js` | Offline copy, background updates and showing notifications |
| `setup.sql` | Creates the database tables and privacy rules |
| `supabase/notifications.sql` | Decides which notifications are due and when. Runs inside the database every 15 seconds |
| `supabase/notify.ts` | Encrypts notifications and hands them to Apple, Google or Microsoft |

There is no build step. Edit a file, commit it, and the live site updates.

## Security

- Row Level Security on every table: a user can only read or change their own rows.
- Logged out visitors have no access to any table.
- The Supabase key in `js/config.js` is the publishable one, which is meant to be public. The secret key is not used anywhere.
- A Content Security Policy only lets the page run its own code and talk to Supabase.

## Built with

[Preact](https://preactjs.com) and [htm](https://github.com/developit/htm), [supabase-js](https://github.com/supabase/supabase-js), and the Inter and Nunito fonts.
