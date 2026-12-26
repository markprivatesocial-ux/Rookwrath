# Rookwrath

![Rookwrath](docs/rookwrath.png)

A free chess game with no ads. Challenge a friend by username, play people online, take on seven computer opponents, or work through endless puzzles, daily challenges and a Journey that never ends. Four coaches teach you the game if you're new.

## Download

**[Download Rookwrath for Windows](https://github.com/markprivatesocial-ux/Rookwrath/releases/latest/download/Rookwrath-Setup.exe)**, then open the file. It installs itself and starts.

Windows may say it doesn't recognise the app, because it isn't signed. Choose **More info**, then **Run anyway**.

Not on Windows? [Play in your browser](https://rookwrath.onrender.com) instead. Your account works in both.

Every version is on the [Releases page](https://github.com/markprivatesocial-ux/Rookwrath/releases).

## Play a friend

1. You both open **Play online** and create a free account. No email needed.
2. Pick a game time, type your friend's username under **Challenge a friend**, and press **Challenge**.
3. They need the game open to see it. If they don't have an account, press **Send a link instead**.

Bots, puzzles, challenges and lessons also work without an internet connection.

# For whoever runs Rookwrath

## Update the live server

The server runs on Render and doesn't update itself when files here change. In Render open Rookwrath and choose **Manual Deploy**. That restarts it and ends any games being played, so do it when nobody is on.

## Put your own copy on the internet

You need a GitHub account and a Render account. A domain name is optional.

1. **Upload the code.** On github.com make a new repository, choose "uploading an existing file", and drag in everything from this folder except `node_modules`. Commit.
2. **Start the site.** On render.com choose New, then Blueprint, and pick that repository. Render reads `render.yaml` and starts the site at an address ending in `.onrender.com`. Online games work there straight away.
3. **Add your domain.** Buy it from any domain registrar. In Render open the service, then Settings, then Custom Domains, and add it. Render shows the DNS records to copy into your registrar's DNS page.

**Before step 2, make the free database.** Sign up at neon.com, create a project, and copy its connection string. Render asks for it as `DATABASE_URL`. Accounts, ratings and reports are kept there. Treat that string like a password and never put it in the code.

Render's free plan puts the site to sleep after 15 minutes without visitors, and waking takes about a minute. Accounts are safe, but a game in progress ends if the server restarts. For an always-on site, pick a paid size under **Compute** in Render. The smallest was $7 a month in December 2026.

4. **Make yourself the admin.** Sign up on your new site straight away. In Render open the service, then Environment, copy `ADMIN_CODE`, then open your site's address with `/admin` on the end and enter it there. That works once, for one person.
Any host that runs Node.js 22.13 or newer also works: `npm ci`, then `npm start`. A `Dockerfile` is included.

## Try it on your own computer

Install Node.js from nodejs.org, open a terminal in this folder, then:

    npm ci
    npm start

Open http://localhost:3000 in two browser windows to play yourself.

## Switch on online play in the downloaded game

This is already on. Downloaded games read the server's address from `server.json` each time they start, so if the address ever changes, change it there and commit. In your own copy, also change `REPO` in `desktop/main.js` and `repo` in `public/config.js`.

## Release a new version of the game

Raise `version` in `desktop/package.json`, then open **Actions**, **Release**, **Run workflow**. It builds the game, checks that it plays, and puts it on the Releases page.

## Levels and ranks

Every win earns XP. Level 5 unlocks competitive, which has its own points and eight ranks from Pawn to Rookwrath. The names, points and XP are all in `public/ranks.js`.

Points work like most chess ratings: beating someone stronger is worth more, and equal players gain and lose the same. New players move about 20 points a game, easing to about 8 after 40 games.

## Journey

The first 300 levels are in `public/journey.js`. After that, each player's device makes new ones, so it never ends. With an account, progress is saved on the server and shows on the leaderboard.

## Coaches

Four cartoon coaches teach the tutorial and answer questions. Their looks, voices, lines and answers are in `public/coach.js`. Their voices are recordings in `public/voices`, made with the Qwen3-TTS voice model (Apache 2.0) from written descriptions, so they aren't copies of real people. If you change what a coach says, that line is shown but not spoken until it's recorded again (see `tools/record.py`). Nothing a player types to them is sent anywhere.

## Change things

| What | Where |
|---|---|
| Site name | `public/config.js`, plus the title and description at the top of `public/index.html` |
| Colours | the `:root` block at the top of `public/index.html` |
| The legends | `LEGENDS` in `public/app.js`; how strong each one is: `LEVELS` in `public/engine.js` |
| Lessons and openings | `LESSONS` and `OPEN` in `public/app.js` |
| Puzzle collection | `public/puzzles.js` |
| Endless puzzle maker | `public/gen.js` |
| Challenges | `DAILY` and `GOALS` in `public/app.js` |

Run `npm test` after changing anything.

## Accounts, moderation and fair play

- **Accounts** need a username and password, no email. Each new player gets a recovery code. If they lose it, an admin can issue a new one from the admin panel.
- **The admin panel** is a separate page: your site's address with `/admin` on the end. It shows whether the server is healthy, cheating flags and reports, every player and game, and the logs (errors, sign-ups, wrong passwords, admin actions). From there you can suspend or ban, stop challenges, replace a username, sign someone out, reset their levels, or stop a game. Under **My level** you can set your own level with a slider, for testing. Every action is logged. The filtered words are in `names.js`; the panel's files are in `admin/`.
- **Fair play:** the server checks every move and runs the clocks. After each game between people it compares the moves with the chess engine and looks at timing. An account is flagged for you when at least three, and at least half, of its latest ten games look like an engine's. Nobody is banned automatically, because strong honest play can look like a computer. No site can catch every cheat. The rules are in `fairplay.js`.
- **Accounts are stored** in the database at `DATABASE_URL`. Without one, they go in `data/rookwrath.db` on the same computer.

## What it doesn't have yet

- **Email.** There are no password reset emails or notices to players who are away.
- **Chat.** Left out on purpose: it needs far more moderation.
- **Saved live games.** Games in progress live in the server's memory, so a restart ends them. It runs as one server, not several.
## Credits

Code, pieces, crests, artwork and puzzles were made for this site. Fonts are Barlow and Big Shoulders Display, under the SIL Open Font License (see `public/fonts`). The live connection uses the `ws` package (MIT).
