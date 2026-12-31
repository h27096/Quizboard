# QuizBoard

A browser-based, original category quiz game maker and shared-screen host console.

## Start

Open `index.html` directly or serve the root folder via GitHub Pages. No server, account, or installation is required for local play.

- Create or edit a game with six categories and five clues each.
- Optional second round, fixed-value bonus clues, and a final challenge.
- Save games to this browser, or export/import JSON to move them between devices.
- Host up to six players. Open a clue, enable buzzers, and press keys 1–6 (or use the on-screen buttons). Judge the answer to update points. Reveal the answer and return to the board.
- Use fullscreen for a shared display.

QuizBoard v0.1 uses local storage. Wireless phone buzzers and cloud storage are planned for a later release. Points are fictional game scores only.

## GitHub Pages

In repository Settings → Pages, choose Deploy from a branch, select `main` and `/ (root)`, then Save.

## v0.2 — Phone buzzers

1. Open the project's Supabase dashboard, choose SQL Editor → New query.
2. Copy the entire contents of `supabase.sql` and run it once.
3. Refresh the deployed QuizBoard website. Select any game, click Play, and choose **Create phone room**.
4. Players visit `buzzer.html` (or scan the lobby QR code), enter the six-digit code and a nickname, and join.
5. Start the game from the lobby. The host enables buzzers on each clue. The first valid request received by the database wins. Keyboard requests use the same database lock.

The public connection URL and publishable key are in `connection.js`. Host and player tokens are separate and private. The public Realtime table exposes anonymous room state only. Rooms expire after four hours. Use nicknames rather than personal information. A polling fallback is available if WebSockets cannot connect; latency and fairness vary by network. The prototype is for private group play, not large public events. Game creation and scores remain local.

The phone system requires the SQL migration before it can work.

## v0.3 — Dual-screen audience display

- Click **Audience display** in the host's top navigation. Allow the pop-up if your browser blocks it.
- Configure the Mac's external monitor or AirPlay TV as an extended display (not a mirrored desktop) and drag the QuizBoard audience window onto it. Fullscreen the audience window with its ⛶ button or F.
- Leave the original QuizBoard window on the MacBook as the host console. The audience sees the board, current clue, buzzer winner, player scores, join room, and results, but never the answer or host controls.
- The host-only answer appears as soon as a clue opens when the audience window is open. Host and audience windows synchronize directly in the same browser, so no additional Supabase SQL is required.

## v0.4 — Disney collection

Ten unofficial ready-to-play Disney trivia sets, each with six categories, 30 original clue-and-answer pairs and one final challenge. Templates support both local and phone-based play, the separate audience display, JSON export, and customization. Choose **Disney sets** from the homepage. Customizing saves a separate editable copy rather than changing the built-in set.

## v0.5 — Expanded Disney collection

The library now contains 20 Disney sets (600 board clues and 20 final challenges). Everything Disney is the single mixed-topic set; nine additional specialist sets cover princesses, Frozen, Star Wars, Marvel, Disney Channel, live-action films, attractions, Disney history, and music trivia. Music clues reference titles and creators only, with no lyrics or playback.

## v0.6 — Phone final answers

Run `supabase-final-answers.sql` once in Supabase SQL Editor **after** the original `supabase.sql`. The migration preserves existing room tables and adds private response storage and three token-validated RPC functions.

In a phone room, opening the final challenge changes each phone into a text submission form. Players can submit one answer. Before the reveal the host sees only submission indicators; **Reveal solution & grade** atomically closes submission and returns the private responses to the host. Manually mark each response correct (+500) or incorrect (0), then finish. The audience display never receives the responses or solution. Local no-phone games keep the existing paper-answer flow.
