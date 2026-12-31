# Science Bowl Practice (React + Vite + TypeScript)

Science Bowl trainer: bot/practice/room play, per-subject 0-10 ratings with subject-specific placement tests, weakness profile, AI explanations, PDF/text packet scanning for all subjects, and a password screen.

```bash
npm install
npm run set-password -- "your long passphrase"   # optional site password
npm run dev      # local
npm run build    # dist/
```

- **AI:** Gemini (every key tries `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then Groq `openai/gpt-oss-120b`). Recommended: deploy `worker/` (Cloudflare Worker) so the key stays on the server, then set the repo variable `AI_PROXY_URL` (see worker/wrangler.toml). Without a proxy, each user pastes their own key on the Home screen. Never bake a key into the build.
- **Moderator tools** (code word in `src/App.tsx`): enable subjects, scan packets in the background, download `bank.json` and commit it to `public/bank.json` so everyone gets the questions.
- **Password screen** (`src/Gate.tsx`): a client-side check. It keeps casual visitors out but cannot protect anything a determined person can read from the site's code.
- **Deploy:** `.github/workflows/deploy.yml` publishes to GitHub Pages on every push to `main`.

- **Team games:** `worker/room.ts` is a Durable Object (one per room code) that runs seats, captains, clocks, buzz order, scoring and chat. Redeploy the Worker with `npx wrangler deploy` after pulling changes.
- **Question rules (team games):** in the lobby, at the break, or while paused, a captain can propose where questions come from (AI / uploaded packets / both, subjects, source, year/set, round, difficulty range). The other captain accepts, declines, or proposes the same thing. The host's browser picks the questions; if no uploaded question fits, an AI-written one (🤖) is used.
- **Accounts and friends:** `worker/accounts.ts` is a second Durable Object (SQLite storage, nothing extra to create). It stores usernames with PBKDF2-hashed passwords, 30-day sessions, each player's saved ratings/stats, friend requests and room invites. Sign-in needs the Worker (`AI_PROXY_URL`). There is no password recovery. Team games don't verify that a room name belongs to an account.
- **Updating the Worker:** `cd worker && npx wrangler deploy`. The first deploy after this change runs migration `v2` (adds the accounts store). No new secrets are needed.
- **Scanning many packets:** in Moderator tools, pick any number of files or a whole folder and scanning starts immediately in the background (files are opened one at a time, so hundreds are fine). The AI request count adapts to rate limits (set the maximum with "Speed"). Packets already scanned are skipped on the next pick; ones that had problems are retried. Keep the tab open until it finishes, then download `bank.json`.

## v10.2

**Redeploy the Worker (`cd worker && npx wrangler deploy`) as well as the site.** Older sections below that mention Ranked are history: Ranked was removed in this version. Its old tables stay in storage, unused.

- **Sign-in needed for server AI.** `AI_REQUIRE_ACCOUNT` is now on unless set to `"0"`. The proxy only answers the app's own prompts (`worker/prompts.ts`); if you reword a prompt, update that list (`tests/prompts.test.ts` checks it).
- **Password recovery:** Settings > Get a recovery code; then "Forgot your password?" on the sign-in screen.
- **Keys:** `GEMINI_API_KEY`, `_2` … `_6` and `GROQ_API_KEY`, `_2` … `_4`. Usage is under Settings > Rate limits and usage.
- **Ratings in team rooms** are read from the account, not from the browser.
- **Teams, History, Progress:** head-to-head and neg rate / net PPG; full match graphs for saved games, with an option to save bot games; Progress split into tabs.
- **Checks:** `npm run format`, `npm run load-test`; the deploy stops on certain type errors (`scripts/typecheck-gate.mjs`).

## v10.1: Teams and the Ranked tab

**Redeploy the Worker (`npx wrangler deploy` in `worker/`) as well as the site.** New tables are created on first use.

- **Sidebar:** Team is now **Online**; **Teams** replaces the captain dashboard; **Ranked** is its own tab. Assigned practice sets are removed, including the card on Today. Phones get Today, Play, Teams, Ranked, Progress, More.
- **Teams** (`src/teams.tsx`, `src/teamstats.ts`, `worker/teams.ts`): captain and up to four teammates, captain hand-over, chat (pinned note, shared questions, ready checks, report and delete), stats, lineup advisor, coach, saved matches with replay.
- **What gets saved:** a game counts for a team when at least two signed-in members are on the same side and four or more toss-ups are finished. AI matches are listed apart.
- **AI opponent teams:** Moderator tools > AI teams.
- **Ranked** (`src/ranked.tsx`, `worker/ranked.ts`): Overview, Ladder, Head-to-head, History, How it works. Ratings are hidden until a set ends. The set format and rating formula are unchanged. To show topics for questions already in the pool, send them to Ranked again from Moderator tools > Publish.
- **Not included:** the optional team ranked ladder.

## Energy subject
Energy is a sixth subject (like Biology, Chemistry and Earth & Space it is visible to moderators; turn it on under Moderator tools > Subjects). It has its own 0-10 rating, placement test, bot rating, filters and statistics. Packet scans put energy-resources questions (fossil fuels, nuclear, solar, wind, batteries, the grid…) there, and the AI can write Energy questions. The old ⚡ energy flag is gone: every question with a difficulty rating counts toward ratings. Re-scan packets to move older Energy-labelled questions out of Math/Physics.

## Exponents and subscripts
PDFs lose superscripts, so a variable written `x2`, `w2` or `y2` is shown as an exponent (x², w², y²) in every subject except Chemistry. Only a lone lowercase letter followed by a digit 2-9 is changed, so formulas such as H2O or CO2 are not touched. In Chemistry the digit could be a subscript, an ion charge or an exponent, so Moderator tools > Rate question difficulty > **Fix chemistry notation** asks the AI to decide and rewrite it in LaTeX (a rewrite is discarded if it changes anything but the formatting). Fixed text is saved in this browser and included in **Download everything**. Each question keeps its original id, so ratings stay attached.

## Question files
Every readable `.json` question file in `public/` (any subfolder) is loaded automatically. A file may be an array of questions, `{"qs":[...]}` or `{"questions":[...]}`. Unreadable files are listed under Moderator tools and in the Question database. Each question can carry flags: `energy`, `gs` (General Science, reclassified into a normal subject), accepted answers (`ax`, `bx`) and do-not-accept answers (`nx`, `bnx`).

Math, chemistry and physics are written in LaTeX inside `$...$` and drawn with KaTeX (including `\ce{...}` chemistry).

## Miscellaneous questions
General Science questions, and any question that fits none of the subjects (it spans several or tests general scientific knowledge), are **Miscellaneous**. They have no difficulty rating, never appear in practice, bot games, placement tests, rooms or ratings, and can only be seen in the **Question database** (Subject filter > Miscellaneous). In `bank.json` they keep their original subject in `sub` and carry `"misc": true` (and `"gs": true` if the packet called them General Science), with no `d`/`dr`. New packet scans flag them automatically; for questions already in the bank, run **Rate question difficulty** (the AI flags Miscellaneous ones instead of rating them).

## Difficulty ratings
Concept level counts as well as difficulty of execution. In skill-based subjects (math, physics, chemistry/energy calculation) regionals questions top out around difficult single-variable calculus, so a question needing a concept beyond that (multivariable calculus, linear algebra, hyperspheres, Lagrangian mechanics...) is rated above 5 even if simple: easier ones just above 5 (about 5.2-6), harder ones higher. In knowledge-based subjects (biology, earth and space) an advanced concept means an obscure fact, rated by how little-known it is. The wording lives in `RUBRIC` in `src/engine.ts`. Ratings already saved in a browser are not silently changed when the rubric is updated. To apply the current scale to those questions, use **Delete all saved ratings** and then run **Rate the unrated**; this recalculates them with the current rubric.

Moderator tools > Rate question difficulty asks the AI to rate every question on the current 0-10 scale (20 per request, saved as it goes, pauses 1 minute on a Gemini rate limit). Ratings are stored locally by question id; use Download everything to publish them in a `public/*.json` file.

## v41 changes
- **Bot-at-your-rating indicator:** after a toss-up, the blue marker shows where a bot rated like you would have buzzed, and a line states the chance that bot answers it correctly (from its rating versus the question's difficulty; multiple choice never goes below 25%). If the question is well above your rating the marker is where it would have buzzed *if it knew the answer*.
- **Practice setup:** Subjects is a dropdown with check boxes, so several subjects can be practiced at once.
- **Buzz-time scatterplot:** outliers (beyond 1.5 x IQR of the residuals) are drawn as x and left out of the regression line, r and r-squared.

## Bots
A bot never buzzes before the earliest realistic point of a question (after the last number or formula, or after the choices for "which of the following"). The AI marks that point for each question (gray marker); without it a text rule is used. Stronger bots buzz closer to that point; knowledge decides whether they can answer at all.

## Moderator mode, database browsing and practice setup
- **Moderator mode:** entering the code word under Moderator tools turns moderator mode on for the tab session (it ends when the tab is closed). Moderators choose which subjects they use under Moderator tools.
- **Edit database titles:** Moderator tools > "Edit how the question database looks" changes the source, year, set and round shown for a packet, or renames a source on every packet. Edits work at once in this browser; **Download everything** includes them (`meta`) so a published `public/*.json` shows them to everyone.
- **Question database:** "Browse questions" lists individual questions, 5 per page, sorted by difficulty (easiest or hardest first, or packet order) with subject, difficulty, source, year/set and round labels. Filter by source, year, round, subject, type and a difficulty range. The answer and bonus stay folded until opened.
- **Practice setup:** Home > "Practice setup" practices (or plays the bot on) exactly the questions you filter to, in random or packet order.

## End match, statistics, difficulty precision
- **End match:** practice and bot games have an "End match" button. It stops the game and shows a summary (score, correct, negs and each subject's rating change). The match is already saved in History.
- **Statistics:** Home > Statistics shows graphs of the questions you have gathered: questions by subject, the difficulty distribution (overall and split by subject), and mean difficulty by subject. A source picker limits every graph to one source, and a table compares sources. Your own game stats stay under History.
- **Difficulty** is stored and shown to the nearest thousandth (e.g. 3.250). Re-rating asks the AI for three decimals.

## Design
The look follows the Game Hub's "craft tabletop" style: warm paper with a dot grid, tactile buttons, Newsreader serif for headings, JetBrains Mono for small labels, and **Literata** for question text (a serif made for reading on screens, set larger with open line spacing).

- **Light and dark mode:** the sun/moon button in the header flips between them; Settings > Appearance offers Auto (follows the device), Light and Dark.
- **Themes:** Parchment, Slate pine and Kyoto washi each have a light and a dark version. Settings > Appearance > Theme opens the picker, where **Add theme** lets you choose paper, ink and accent colors for light and for dark mode (everything else is worked out from them, with a contrast warning). Added themes are saved in this browser and can be edited or deleted.
- **Settings** is a button in the header (practice, bot, appearance, AI connection). Built-in palettes live in `src/design.css`; added themes are handled in `src/platform.ts` and the picker in `src/settings.tsx`.
- **Moderator tools** use two even columns of matched cards (subjects/publish, scan/rate, public files/clear, titles/notes) under a row of totals.

## v24: math text rebuilt as LaTeX
`public/bank.json` was run through a conservative converter (Math, Physics, Energy and Earth & Space; Chemistry and Biology untouched):
- Bracketed "read as" descriptions (`[x squared plus 1 over y]`) are parsed and the garbled written expression next to them is replaced by `$...$` LaTeX, only when its characters match the description. The bracket stays.
- Choices whose figure was lost but that have a description are rebuilt from the description.
- "the fraction with numerator ... and denominator ..." becomes `\frac{...}{...}`; 2-by-2 matrix descriptions become `pmatrix`.
- Flattened exponents (`x4`, `81x2`, `(x - 3)3`, `6.0 x 1012`) and `√` become `x^{4}` etc. in Math only (Physics digits can be subscripts).
- Left as written when ambiguous (stacked fractions flattened into one line, `x12`, "the quantity x plus four cubed", expressions missing from the source, unclear radical extent).
- Every changed question keeps its id (`k` holds the id of its original text) so saved ratings stay attached, and carries a "Formatting fixed" note for moderators. `topic` is unchanged.

## v25
- Confidence is 0% until the placement test is taken and reaches ~100% after 40-50 rated questions.
- Speed, tiers and "buzzed at" are measured from the earliest realistic buzz point (negative = before it, always Lightning/Fast). "% of the question" counts the choices.
- Pause button in practice and bot matches. Blue marker = where a bot rated like you would have buzzed.
- Placement results sit about 0.15 below true level (PLACE_SHIFT in engine.ts); AI questions show true vs placement difficulty to moderators.
- AI questions are rated against the rubric twice, replaced when off-level, and bonuses are checked/rewritten to stand alone. They live only in the "AI Generated" source.
- Moderators: Edit question after any single-player question (text, choices, answers, accepted/rejected, difficulty, earliest buzz point), then Update in database / Upload to AI Generated.
- Moderator tools: reports are stored on the server; reset a player's subject rating. Needs the updated worker (optional MOD_CODE secret, default code word unchanged).
- Unpause match lives in the top bar. Scatterplot only in Statistics, with r, r^2 and the LaTeX regression.

## v26
- Earliest realistic buzz point for multiple choice: W -> after W is read, X -> after X, Y or Z -> right after Y (before Z). "Identify all of the following ... statements" questions: after everything is read.
- Questions whose choices were only inside the text (no choices list) now load as multiple choice.
- Bot matches prefer questions you have not played (tracked in this browser, seeded from your history); played ones return oldest first.
- Bonus right/wrong moves your rating (never the time taken). Being outbuzzed by a bot that was right costs a small amount, only when someone rated like you should have buzzed first.
- Wrong interrupts vs the bot are labelled "the bot gets 4 points" instead of a neg. Typing time grows with answer length/formulas. Placement: 10 seconds to buzz after the read.
- Reports are saved in the browser first, then sent to the server. Space bar works in editors. Database: "Edit question" (toss-up + bonus). Mod tools grouped into collapsible sections.

## v28
- Toss-ups and bonuses have separate difficulties. `bd` (optional, 0-10) is the bonus difficulty; when missing it equals the toss-up's `d`. Bonus rating changes use `bd`, the bonus card shows it, the editor and database show/edit it, and AI generation, calibration and re-rating now rate each separately.

## v29
- Short-answer questions that list items ("Order the following three ions ...: 1) ...; 2) ...; 3) ...", "Identify all of the following ...") are shown and read like multiple choice, one item per line, but you still buzz in and type the answer. Same for bonuses. The earliest realistic buzz point is after the last item. (Detected at load as `items` / `bitems`; nothing in bank.json changes.)
- Questions whose answer is a letter like "X) ..." but whose choices were only in the text now load as true multiple choice.

## v31
- Moderator tools: reported questions can be edited (full question editor) and then dismissed in place.
- Blue "bot at your rating" marker is now deterministic: shown wherever the question is at or below your rating, and only omitted (with the reason) when it is above it.

## v32
- Questions asking for the coordinates of an intercept reject a bare number (or "x = 3"); an ordered pair is required.

## v33
- Bot matches: an orange marker shows where the bot actually buzzed (legend says "the bot did not buzz in" when it stayed quiet).

## v34
- Scoreboard: a wrong interrupt now counts in the Neg column of whoever made it (you or the bot) and is marked "neg" in that question's log cell; against a bot the other side still gets +4.

## v36
- Moderators can switch subjects on or restrict them for specific usernames (Moderator tools > Players > Subject access for accounts). Stored on the server; applied when that player signs in or reloads. Needs the updated worker.
- Typed-answer time now scales both ways: short answers get less time (a one-character answer about half the base), long answers and formulas more.

## v37
- Explanations (and any other text) now render LaTeX reliably: \(..\), \[..\], \begin{equation}, doubled backslashes, and bare commands like \frac{1}{2} outside dollar signs are all converted; a stray or currency "$" no longer swallows text; \degree / \SI style macros work. Explanation prompts no longer show the AI JSON-style doubled backslashes (src/texnorm.ts).

## v38
- The app now says regionals questions are typically difficulty 3 to 5 and nationals 5.5 to 7.5 (home page, rating tool text, and the level names shown for a rating: 4–4.5 is "Strong regionals", 4.5–5.5 is "Nationals hopeful").

## v42 changes

- **Moderator tools now have tabs** along the top (Overview, Scan & rate, Duplicates, Database, Reports, Players, Publish). Only one section shows at a time, so there is far less scrolling. The Overview tab has the stats and shortcut tiles. The last tab you used is remembered.
- **New: Duplicates tab** (Find and merge duplicates). Scans for nearly identical questions (adjustable threshold, default 85%; numbers, answers, question type and subject must agree). For each group you pick the wording to keep, which copies to merge in, and how the merged rating is worked out (average, median, hardest, easiest, keeper's own, or a custom number). Options to combine accepted answers and fill in a missing bonus. "Not duplicates" and "Skip" are remembered. A bulk option merges every group at or above a chosen similarity.
- **Merge history** lists recent merges with Undo / Undo all.
- Merges are saved in this browser. To make them permanent for everyone, use **Publish → Download everything** and replace the published .json (delete older .json files). Exports now include a `removed` list so older files can't bring merged-away questions back.

## v43 changes: moderator accounts

- The shared code word is gone from the server. Moderator tools now require a **moderator account**; the Worker checks this on every moderator action (reports, subject access, player resets, promoting moderators).
- Moderator accounts show a gold ★ next to their name (header, friends, invites, team rooms and chat) and can do everything a normal account can.
- **First moderator:** create the account on the site, then in `worker/wrangler.toml` set `MOD_USERS = "yourusername"` (comma separated for several) and redeploy the Worker (`npx wrangler deploy`). Those accounts can then promote or remove others in Moderator tools → Players → Moderator accounts.
- Without the Cloudflare server (local-only use) the old code word is still used as a fallback; that is not secure.
- Note: question edits, merges and rating changes still happen in the moderator's browser until they download and publish the .json, which is protected by your GitHub login, not by this app.

## v44 changes: placement test lengths

- Choosing "Take placement test" (or "Retake") now asks for a length: **Express** (5 questions), **Rapid** (10) or **Full** (20). The old adaptive "stop early" rule is gone; the test always runs the chosen length.
- Confidence after placement depends on length and on how informative the answers were: about 20% (Express), 33% (Rapid) and 50% (Full) on average, reaching roughly 38-65% for a Full test, never above 70%. A tighter final estimate (right and wrong answers that bracket your level) earns more; lots of "I don't know"s or lopsided results earn less.
- The stored question count is set so the confidence you see matches, so later practice builds on it the same way as before. The result screen and History show the confidence.
- Code: `placeConf` / `nForConf` / `PLACE_TIERS` in `src/engine.ts`.

## v45 changes

- Online team games: a neg no longer costs the negging team 4 points. The other team simply gets +4 (the neg is still counted in the player's Neg column with 0 points). Overturned negs (answer later ruled correct) are reversed accordingly. This is in `worker/room.ts`, so redeploy the Worker.

## v46 changes

- Online team game: **Captain controls now sit below the chat**. **@pings work**: `@yourname`, `@A-1`, `@A-C` / `@A-Captain`, `@all`, `@everyone` and `@here` highlight the message (gold bar), play a short beep, and add a red badge on the other chat tab. You are never pinged by your own message. **Emoji** button next to the chat box, and `:)`, `:D`, `<3`, `:fire:`, `:brain:`, `:gg:`, `:clap:`, `:lol:`, `:ok:` turn into emoji.
- **Spacebar buzzes** everywhere (practice, vs bot, online) even if a button was clicked last; releasing space no longer "clicks" the focused button.
- A pill above each question says **Toss-up / Bonus · Multiple choice / Short answer** in practice, vs bot and online.
- Client-only change: no Worker redeploy needed.

## v47 changes

- A correct toss-up is now clearly confirmed before the bonus: solo and vs-bot show "✅ Correct! The answer is … +4" and wait about 2 seconds before the bonus starts. In online team games a green banner ("✅ Name got the toss-up right! Answer: …") shows during the pause and stays through the bonus; misses and negs show a red ❌ line. Client-only change.

## v48 changes

- Online team games: the time you get to answer after buzzing now depends on how long the answer is, from 2 seconds up. Typed answers: about 2.5 s for a one-character answer, 3 s for "Au", 7 s for "mitochondria", up to 10 s for a long answer (+2 s for formulas); picking a lettered choice: 2 to 5 s. The same scale applies to the captain's typed bonus answer. The timer is shown on the typing box. Changes are in `worker/room.ts` (`answerSecs`) and `src/team.tsx`, so redeploy the Worker.

## v49 changes

- Online team game: the player table was redesigned. Each team has a colored header (name, bonus points, big team total), players have a seat badge (C = captain, 1-4) and you are highlighted. Client-only change (`src/team.tsx`, `src/design.css`).

## v50 changes (online team games)

Redeploy the Worker (`cd worker && npx wrangler deploy`) — `worker/room.ts` changed a lot.

- **Online play changes your ratings.** When a question is finished (after challenges/replacements), each player's browser updates *their own* ratings: toss-up buzzes (right, wrong, neg, timeouts, speed) and, for captains, the bonus — same formulas as solo play, for rated questions only. Reported questions don't count (and a rating change already applied is reversed on report). Each player's **average rating over their rated subjects** (★) shows next to their name on the scoreboard, seats, chat and recap.
- **Tabs:** *Game* (scoreboard, question, chat, captain controls, toss-up panel and report buttons), *Scoreboard* (full player table, score by period, subject breakdown), *Question log* (every question, rulings, challenges, bonus, report buttons), *Rules & timing* (question rules, timing proposals, game format), and *Match recap* once the game ends.
- **Chat auto-scrolls** to new messages (checkbox to turn it off; remembered).
- **Reporting in online play:** during a bonus the toss-up is shown beside it with a report button; after a question ends you can report toss-up or bonus, and any earlier question from the log. Reports go to the moderator list like solo reports.
- **Captain-agreed timing:** between questions, toss-up → bonus, bonus answer time, buzz window and break length — one captain proposes, the other accepts (or both propose the same).
- **Periods:** halves, thirds, quarters, fifths, sixths (host picks in the lobby, plus minutes per period).
- **Clock:** keeps running between questions unless fewer than 2:00 remain in the period; it stops the moment a challenge is made and restarts when the AI rules (also stopped during replacement searches).
- **Team names:** a captain can rename their own team at any time.
- **Match recap** after the game: final score, period scores, team stats, subject breakdown, top scorer, your rating changes, and "Play again" for the host.
- Fixes: the toss-up answer in the green banner no longer reads "undefined"; misses/negs are logged again so they can be challenged (a v45 comment had swallowed that line); the solo "Report this question" rating reversal no longer throws on an undefined `user`.

## v51 changes

Redeploy **both** the site (git push) and the Worker (`cd worker && npx wrangler deploy`). No new secrets or bindings; the accounts database adds its new column automatically.

- Online rooms: captains can choose **any subject** (the host's browser now uses the whole bank, not just the subjects its account has open), difficulty ranges move in **0.5 steps**, and subject/difficulty selection no longer collapses to math or chemistry.
- **Both captains** must press Ready to start and must both agree to end a break early.
- **Bots** can fill any open seat (🤖 button, host or captain, in the lobby; level 1–10). A bot captain agrees to everything automatically.
- **Hotkeys** (Rules & timing tab): buzz, pause, unpause, challenge (cc), end break, next, ready, W/X/Y/Z, submit bonus, jump to chat. All rebindable.
- Shows **what each player answered** (right or wrong) for toss-ups and bonuses. Negs: an interrupt that is wrong *or empty* is a neg (other team +4, counted in the Neg column).
- Layout: previous toss-up under the question during the bonus; captain controls above chat.
- After each question: difficulty, earliest realistic buzz point, each buzz's tier and lag, and **your rating change** (toss-up, bonus, overall). Also in the question log. Ratings update when the question ends and are corrected if a challenge changes the ruling.
- Online games are saved to **History** and count in **Statistics**. The ★ next to names is the **confidence-weighted** average of all subject ratings.
- **Minimize** an online room (the game stays connected) and return with *Ongoing team match*.
- **Challenges**: clicking Challenge now freezes the gap timer and the game clock until you submit or close it; clearer error messages; the AI review retries and never silently "denies" on a failed reply.
- The clock keeps running while the next question loads (and between questions) until under 2:00 remain in the period.
- A subtle pause before each answer choice (W/X/Y/Z) when questions are read.
- Subtopics must be under 5 words: long ones are shortened automatically, and Moderator tools has **Fix long subtopics** (AI renames them).
- Express/rapid placement: one answer per question, blind letter guesses don't count, confidence is capped by test length, and a retake blends with the earlier result instead of replacing it.
- Moderators: **All accounts** card (active now, deactivate/reactivate, delete).
- Questions whose packet category is a real subject (e.g. "Earth and Space") are no longer treated as Miscellaneous; misc questions show their packet category.

## v53 changes
- Online answer/buzz/bonus/gap timers now count down live and draw a draining bar (like solo vs bot). The displayed time is exactly when the answer box submits; a hidden 0.7–1 s network grace on the server only protects against lag. Before, the seconds were only refreshed about once a second and the box timer started late, so time seemed to run out early.
- Plain numeric math/physics answers get 2 s (digit or two) up to ~3.5 s for long numbers; minimum 2 s everywhere.

## v54 changes
- **Momentum graph** (Scoreboard tab and match recap): running score difference after each question, with dashed lines between halves/thirds/quarters.
- **Clock between questions** depends on the format: halves and thirds stop after each question once under 2:00 remain; quarters stop only in quarters 2 and 4; fifths only in 3 and 5; sixths only in 3 and 6. Everywhere else the clock never stops between questions.

## v55 changes
- Online multiple choice typed in: only the letter, or the choice word for word (capitals/spaces/punctuation ignored), counts. No AI leniency.
- A buzz in the last 0.3 s of the reading is not an interrupt (online and solo): no neg, and choices are picked instead of typed.
- Subjects are drawn from a shuffled bag (online rooms and solo), so selected subjects appear equally often in random order; solo picks from a wider band of difficulties.
- New **Win probability** graph and a redesigned **Momentum** graph (Scoreboard tab and match recap): game-time axis, dashed period lines, hover readout.

## v56 changes
- Online subject selection is now decided by the room server (a shuffled bag of the selected subjects): math only gives only math; chemistry + physics gives exactly alternating halves; no selection means all six equally. The host's browser only searches/generates the subject it is told to, and the server rejects any question outside the selected subjects and asks again.

## v57 changes
- The AI that judges answers and challenges now allows small misspellings or phonetic spellings that clearly mean the true answer in context ("microtubuls", "cubits" for "qubits"), but not partly-right or different answers.

## v57 changes
- The AI that judges answers and challenges now allows small misspellings or phonetic spellings that clearly mean the true answer in context ("microtubuls", "cubits" for "qubits"), but not partly-right or different answers.

## Guest codes
Moderator tools > Players > **Guest codes**. A moderator types the code they want (8–40 characters, no spaces, not case-sensitive; **Random** fills one in), sets the hours (0.25 to 24) and an optional note, and gives the code to someone. The person types it into the same "Access code" box as the main code and gets the app until the hours run out.

- **The clock starts the first time the code is used**, not when it is made. Everyone who uses that code shares the same end time, so make one code per person. A code nobody uses stops working after 30 days.
- The Worker checks the code on every request (AI, accounts, team rooms), so **Revoke** locks the person out on their next action, and an open team-room connection is closed when their time ends. The browser also returns to the access screen at that moment.
- The moderator list shows each code, its hours, status (not used yet / active with time left / ended / revoked) and who made it; ended or revoked codes can be removed. A guest code can't be the same as the main `ACCESS_CODE`.
- Guest codes need the Cloudflare Worker (they are stored in the accounts database; the table is created automatically, no new secrets or migrations). Redeploy both the site and the Worker (`cd worker && npx wrangler deploy`). The code word screen made with `npm run set-password` still works for the main code; guest codes are always checked by the Worker.
- Code: `worker/index.ts` (`checkAccess`), `worker/accounts.ts` (`guestcodes` table, `guest/*` routes), `src/Gate.tsx`, `src/modx.tsx` (`ModGuestCodes`).

## v66 changes: difficulty descriptions follow the new rubric
- `RUBRIC` in `src/engine.ts` is now **Difficulty Rubric Version 18** (1.0-10.0 scale): the conceptual-difficulty-first rule, the Drilled Science Bowl exception, the mental-arithmetic bonus for the 5 s toss-up / 20 s bonus clock, the anti-clustering rule, the two-step method, the score bands, the Math ladder, and all the example anchors. It is used by every AI prompt that rates or writes questions (re-rating, packet scans, generation, independent rater). Old anchors (regionals 3.5-4.0, "nationals bubble" 4.5-5, 2.0-2.5 basic high school) are gone from the prompts.
- **Level names** follow the bands: under 2 Middle school basics, 2-3 Middle school, 3-4 Intro Regents, 4-5 Standard Regents, 5-6 Hard Regents / easy AP, 6-7 AP and early college (median nationals), 7-8 Upper college / niche, 8-9 Very hard nationals, 9+ Hardest nationals / MIT finals. Home page, Moderator tools, editor, duplicate-merge and statistics wording use the 1-10 scale.
- Bot strength presets keep their numbers (3, 5, 8, 10) and are relabelled: Intro Regents, Hard Regents / easy AP, Very hard nationals, Hardest nationals.
- Energy stays a rated subject: it is judged with whichever core-subject scale fits the concept. Miscellaneous (General Science, Computer Science, Engineering, Technology, Science History...) stays unrated.
- **Ratings already in `public/bank.json` were made with the old rubric** and are not changed by this update. To apply the new rubric: Moderator tools > Scan & rate > **Delete all saved ratings**, then **Rate the unrated**, then Publish > **Download everything** and replace the published `.json`.


## What's new in v70

- The collapsible toss-up tab now applies only to the *previous* toss-up window during the bonus; the toss-up being read is always shown.
- Drive folder listing: Google's own error reason is shown, folder links with a `resourcekey` work, and the API key is trimmed of quotes and spaces.

## What's new in v69

- **Fixed:** "expected is not defined" crashed the online scoreboard (v68 only); the score-by-question graph now always shows under the win-probability and momentum graphs.
- Online room: the question text is in a collapsible "Toss-up · Subject" tab; the header has **Return** (was Minimize) with "Get up from your seat to leave the room." to its right, and Leave room appears there once you are standing; format challenges moved from Challenge to **Replace** (also available during the bonus); if the AI rejects a replacement, the other captain has 10 seconds to accept or keep (the clock is stopped); sets and rounds are listed in increasing number order.
- Rules: **per-subject mix (share %) and per-subject difficulty range** (rules editor → "Per-subject mix and difficulty").
- Moderators: **Report log** (shared by all moderators: reports, AI reviews, recoveries, edits, dismissals); one **source folder link** used for everything report-related; reports the AI cannot fix are **automatically recovered from the source PDF** (the right file is found by tournament, year and round) and applied; "Recover from source" and "AI review all" use the same link.
- The Worker needs a redeploy (`cd worker && npx wrangler deploy`); folder search needs `DRIVE_API_KEY` as before.

## What's new in v68

- **Ratings are refit from your history.** Every answer is stored (newest 250 per subject) with its difficulty, result and weight. The rating is the value that best explains the whole history, and answers count more the closer their difficulty is to the rating, so very easy and very hard outliers barely matter. Weights shift as the rating moves, and one answer only nudges the rating. Challenges, replacements and reports take an answer back out of the history exactly.
- **Overall rating** is the cube root of the confidence²-weighted average of the cubed subject ratings; subjects with no rating are skipped. It has its own box on the home screen. Classifications are loose (Beginner … Encyclopedia) and show n/a at 0% confidence.
- Online rooms: Leave room appears only once you have got up from your seat; picking a source narrows the Year/set and Round lists; question choice is always random; the score-by-question graph is twice as wide as the two graphs above it at the same height; a question started with Next while paused now appears; Gemini explains the toss-up and, if it was read, the bonus; a challenge can be prepared for at most 15 seconds; a format challenge or replacement can be made at any point after the toss-up; win probability is capped at 99.9%; the captain submits a short-answer bonus with space.
- Bots: rating minus question difficulty drives whether, how early and how fast a bot buzzes and answers. A bot team that is behind rushes its bonus and may challenge.
- Moderators: automatic AI review can be switched off; the AI skips questions that are missing details instead of inventing them; every unfixed report shows the AI's reason; **AI review all**; **Recover from PDF** reads a Google Drive source PDF (shared with “Anyone with the link”, up to 14 MB) and proposes the original question for you to apply.
- **Recover from PDF also takes a folder** (shared as “Anyone with the link”) holding PDFs in folders or file names that carry the tournament, year and round. The Worker lists the tree once (cached 15 minutes), ranks files by year, round and tournament, lets the AI choose between close matches, and reads only the best one to three files. This needs a Google API key with the Drive API enabled: `cd worker && npx wrangler secret put DRIVE_API_KEY`. A single-file link needs no key.
- If the game is paused in the middle of a question, Next question / Go to bonus is blocked until it is unpaused.
- `worker/wrangler.toml` now lists `SillyBilly` as a moderator and the GitHub Pages origin `https://xuwilliam00-alt.github.io`. Redeploy the Worker (`cd worker && npx wrangler deploy`). When copying v68 over an existing repo, keep your own `wrangler.toml` values.

## What's new in v67
- **AI is now Gemini 3.5 Flash-Lite** (`gemini-3.5-flash-lite`). Redeploy the Worker and set the key: `cd worker && npx wrangler secret put GEMINI_API_KEY` (get one at aistudio.google.com/apikey). `GROQ_API_KEY` is no longer used. In direct (no Worker) mode, paste a Gemini key in Settings.
- **Moderator tools**: Players / Accounts (all + moderator accounts) / Guest codes are separate tabs; nav text has no emojis.
- **Questions a moderator reports are hidden from everyone** until a moderator fixes them and presses "Approve and show again" in Reports. On a moderator's device the AI repairs reported questions in the background (formatting and answer key only; any change of wording is discarded).
- **Bonus difficulty**: the published bank.json had no separate bonus rating, so toss-ups and bonuses showed one number. Moderator tools > Scan & rate > "Rate bonuses" rates each bonus on its own, then download/publish the bank again.
- **Miscellaneous** is recognised from the packet's own category heading (anything other than the six subjects is Miscellaneous).
- **Online rooms**: win probability to 0.1%, win-probability and momentum graphs side by side plus a score-by-question graph, negs in the subject table, speed-aware performance rating weighted by confidence, no repeated questions, a chat warning when few questions remain, smaller Leave button, bots say what they guessed.
- **Replacements** are format challenges the AI rules on (either team, right or wrong); same subject and similar difficulty; the clock returns to where it was when the flawed question began; if the AI refuses, play pauses until the other captain decides.
- **Solo play**: challenge a ruling or a question, skip placement, keep a rating gain when reporting, clear topic history. Placement now starts from your true current rating.

## What's new in v71
- Online bots can have up to two **main subjects** (asked when adding a bot). Per-subject ratings are generated to match the overall rating: mains ≥1.5 above others, all within +2/−4 of the overall, hidden from players. Worker redeploy needed.
- Rating **hexagons** (home, profile, statistics) and a performance hexagon on the online scoreboard (beside stacked win probability/momentum). Hover a vertex for subject and value; labels MTH, BIO, CHM, PHY, NRG, ESS.
- "How the overall rating is built" graphic and performance-per-subject bars in the profile and Statistics (right under Questions by subject, with the scatterplot).
- Bots never buzz on a multiple-choice toss-up until the choices are read (+3 s if the other team already negged).
- Scoreboard "On paper" text removed; all subjects shown by default; guest-code time remaining in the top bar.

## What's new in v72
- Question rules: "Play packets in order" now works like the normal filters (Source / Year / Round + search) to find packets and queue them; subjects, subtopics and difficulty lock. Queued packets are read one after another, each in its own question order. Online game: a new **Performance** tab holds win probability, momentum, the performance table and the performance-by-subject hexagon (title now top-left of its box); the Scoreboard keeps scores, periods, the score-by-question graph and the subject table.
- bank.json: a question can carry its earliest realistic buzz point as `eb` (the opening words of the question, up to the earliest point a strong player could buzz). Without it the app estimates one. See sample-bank.json.
- Bonuses can have their own subtopic: `bt` in bank.json (the toss-up keeps `topic`). Bonus results count toward the `bt` topic in your topic stats; without `bt` nothing changes. Moderator tools > Subtopics (AI) also fills `bt` for bonuses that lack one.
- Moderator Drive recovery: unexpected errors now show their real message instead of just "Server error", and large PDFs use less memory.
- Hexagon hover no longer flickers (each subject owns a fixed wedge).

## What's new in v73
- Gemini errors now show Google's real reason (key not valid, API disabled, quota) both in the Worker and in the app's message ("Google says: …"); the Gemini key is trimmed and unquoted before use.
- Drive API key is now sent in the x-goog-api-key header instead of the URL (works with every key type).

## What's new in v74
- **Groq support (gpt-oss-120b) next to Gemini.** Worker: set `GROQ_API_KEY` (and/or `GEMINI_API_KEY`). `AI_PROVIDER` = `auto` (default: Gemini first, Groq automatically if Gemini fails or is rate-limited; Groq only if there is no Gemini key), `gemini` or `groq`. Reading PDFs (moderator Drive recovery) is Gemini-only. Browser-key mode: paste either a Gemini key or a Groq key (starts with `gsk_`) in Settings.

## Several AI keys

- **With the Worker:** set up to three Gemini keys (`GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`) and two Groq keys (`GROQ_API_KEY`, `GROQ_API_KEY_2`) with `npx wrangler secret put <NAME>`. Each Gemini key can use its own model with `GEMINI_MODEL_2` / `GEMINI_MODEL_3` in `wrangler.toml` (`gemini-3.5-flash-lite` or `gemini-3.1-flash-lite`). Requests rotate between keys, and a rate-limited key rests for a minute. Settings shows which provider and model answered last.
- **Without the Worker:** Settings > AI connection has three Gemini slots (each with a model choice) and two Groq slots, saved only in that browser.

## v94 update: bonus explanations, challenges during a bonus, previous toss-up card
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online bonus explanations: the toss-up and bonus are now written by separate AI requests with retries, the server keeps up to 8000 characters (long explanations were cut at 2500, losing the bonus part), and a bonus that was read but never answered is explained too.
- Preparing a challenge (or replacement request) during a bonus no longer stops the game clock or the countdown to the bonus. If the captain is still writing when the bonus ends, the usual hold applies.
- The "Previous toss-up" card shown during a bonus, and the Seats / AI explanation drop-downs, have a new look.
- The next-question countdown now stands still (instead of ticking down and jumping back) while a challenge is prepared, reviewed or decided, shows how long the captain has left, and resumes with at least 5 seconds.

## v98 changes: strict multiple choice, extendable guest codes
Redeploy the Worker (`cd worker && npx wrangler deploy`) and the site.
- A typed answer to a multiple-choice question counts only if it is the right letter or the right choice's words, in every mode. A small typo is forgiven; synonyms, plurals, numbers and look-alike terms (nitrate/nitrite, mitosis/meiosis) are not.
- Guest codes show hrs and min, and moderators can extend any code that is not revoked (at most 24 hrs left at a time).

## v97 changes: live spectating on far fewer requests
Redeploy the Worker first (`cd worker && npx wrangler deploy`), then the site. Both must be updated: spectating does not work between old and new versions.
- Spectating uses a WebSocket (hibernatable) instead of repeated requests. A solo game sends nothing about the question unless someone is watching.
- Each question is sent once with its reading timing, and the spectator's browser reveals the words. Typing is sent at most 3 times a second.
- Spectators see what the player types after buzzing.
- The browser now remembers the Worker's preflight check, so API calls no longer count twice.
- Friends polling pauses (or slows) while the tab is hidden.
- The watcher eye icon is centred.

## v95 changes: friend ratings in online rooms, placement tests no longer lock a rating
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online rooms save your new ratings to your account right after each question (failed saves retry), and the Friends screen refreshes every 4 seconds, so friends see your subject and overall ratings move as you play.
- Placement answers are marked. Your first 10 real answers in that subject afterwards count extra, even when they are far from the placement result; placement answers fade to a quarter weight and add no "staying power". A right answer never lowers the rating and a miss never raises it. Placement results themselves are unchanged.
- Placement tests taken before v95 are recognised from the match history saved in the browser where you took them; the rating then adjusts with your next answers.
- The expanded Seats panel in online games uses smaller text and buttons.
- Guest codes can start their time **immediately** or **when first used** (the default). This one needs the Worker redeployed.
- Win probability and momentum graphs add a section for each overtime as it starts, sized by its 2:00 length, and overtime play now moves the lines.
- Guest codes are set in hours and minutes (1 minute to 24 hours); the guest's time-left indicator counts down to the millisecond.

## v10
- New sidebar layout and Today screen: rating cards with a confidence meter, main subjects (recommendations only cover these), "By subject" graph as the eighth card.
- Ratings keep three decimals. The overall rating formula is unchanged.
- Match setup: length, opponent level and style, subjects. Recap lists missed questions.
- Reporting a question no longer changes your rating until a moderator upholds the report.
- Typed answers are checked locally when no AI is available. The stored question bank is the default source.
- Team lobby: "Fill open seats with bots".

**Redeploy the Worker** (`cd worker && npx wrangler deploy`) for report upholding to work.

## Also in v10
- **Bots** have their own strong and weak topics, play the score and clock, and never repeat a choice the other side just missed.
- **Training:** Today's set, spaced review of missed questions (1, 3 and 10 days), interrupt drill, math sprint, "why you miss" and a topic map under Progress, best-of-3 series.
- **Behavior changes:** ending a match while holding the buzzer, or after the question was fully read, counts as a miss; moderator tools are also reachable from Settings.
- **Offline practice:** Settings > Download for offline use (`public/sw.js`, network first).
- **Answers:** editor notes and writer tags are removed when questions load; offline grading handles plurals, number words and small typos (`npx tsx tests/answers.test.ts`).
- **Team server:** `worker/` changed, so redeploy it (`cd worker && npx wrangler deploy`).

## v10: room controls, chatty bots, ranked play
- **Ranked play** (Play > Open ranked play): the server picks, reads, times and grades 12 toss-ups. A moderator must first fill the pool (Moderator tools > Publish). Code: `worker/ranked.ts`, `worker/rating.ts`, `src/ranked.tsx`, `tests/ranked.test.ts`.
- **One host**, the person who created the room. All-bot lobbies wait for the host to press Start game. The host can edit bots between games and during play; other human captains approve changes (renaming needs none). Captains can bench their own bot teammates.
- **Toss-ups only** option, end-of-match awards (`src/awards.ts`: three main titles plus up to ten more, one extra per player), bot team chat and main chat, chat pings, more varied bot answers.
- Performance table: overall ratings to 3 decimals, subject ratings to 2, estimates (italic) to 1.
- Video options are remembered and the chosen ones are marked.
- **Redeploy the Worker** (`cd worker && npx wrangler deploy`): `room.ts`, `accounts.ts` and the new ranked files changed.
## Guest codes
Moderator tools > Players > **Guest codes**. A moderator types the code they want (8–40 characters, no spaces, not case-sensitive; **Random** fills one in), sets the hours (0.25 to 24) and an optional note, and gives the code to someone. The person types it into the same "Access code" box as the main code and gets the app until the hours run out.

- **The clock starts the first time the code is used**, not when it is made. Everyone who uses that code shares the same end time, so make one code per person. A code nobody uses stops working after 30 days.
- The Worker checks the code on every request (AI, accounts, team rooms), so **Revoke** locks the person out on their next action, and an open team-room connection is closed when their time ends. The browser also returns to the access screen at that moment.
- The moderator list shows each code, its hours, status (not used yet / active with time left / ended / revoked) and who made it; ended or revoked codes can be removed. A guest code can't be the same as the main `ACCESS_CODE`.
- Guest codes need the Cloudflare Worker (they are stored in the accounts database; the table is created automatically, no new secrets or migrations). Redeploy both the site and the Worker (`cd worker && npx wrangler deploy`). The code word screen made with `npm run set-password` still works for the main code; guest codes are always checked by the Worker.
- Code: `worker/index.ts` (`checkAccess`), `worker/accounts.ts` (`guestcodes` table, `guest/*` routes), `src/Gate.tsx`, `src/modx.tsx` (`ModGuestCodes`).

## v66 changes: difficulty descriptions follow the new rubric
- `RUBRIC` in `src/engine.ts` is now **Difficulty Rubric Version 18** (1.0-10.0 scale): the conceptual-difficulty-first rule, the Drilled Science Bowl exception, the mental-arithmetic bonus for the 5 s toss-up / 20 s bonus clock, the anti-clustering rule, the two-step method, the score bands, the Math ladder, and all the example anchors. It is used by every AI prompt that rates or writes questions (re-rating, packet scans, generation, independent rater). Old anchors (regionals 3.5-4.0, "nationals bubble" 4.5-5, 2.0-2.5 basic high school) are gone from the prompts.
- **Level names** follow the bands: under 2 Middle school basics, 2-3 Middle school, 3-4 Intro Regents, 4-5 Standard Regents, 5-6 Hard Regents / easy AP, 6-7 AP and early college (median nationals), 7-8 Upper college / niche, 8-9 Very hard nationals, 9+ Hardest nationals / MIT finals. Home page, Moderator tools, editor, duplicate-merge and statistics wording use the 1-10 scale.
- Bot strength presets keep their numbers (3, 5, 8, 10) and are relabelled: Intro Regents, Hard Regents / easy AP, Very hard nationals, Hardest nationals.
- Energy stays a rated subject: it is judged with whichever core-subject scale fits the concept. Miscellaneous (General Science, Computer Science, Engineering, Technology, Science History...) stays unrated.
- **Ratings already in `public/bank.json` were made with the old rubric** and are not changed by this update. To apply the new rubric: Moderator tools > Scan & rate > **Delete all saved ratings**, then **Rate the unrated**, then Publish > **Download everything** and replace the published `.json`.


## What's new in v70

- The collapsible toss-up tab now applies only to the *previous* toss-up window during the bonus; the toss-up being read is always shown.
- Drive folder listing: Google's own error reason is shown, folder links with a `resourcekey` work, and the API key is trimmed of quotes and spaces.

## What's new in v69

- **Fixed:** "expected is not defined" crashed the online scoreboard (v68 only); the score-by-question graph now always shows under the win-probability and momentum graphs.
- Online room: the question text is in a collapsible "Toss-up · Subject" tab; the header has **Return** (was Minimize) with "Get up from your seat to leave the room." to its right, and Leave room appears there once you are standing; format challenges moved from Challenge to **Replace** (also available during the bonus); if the AI rejects a replacement, the other captain has 10 seconds to accept or keep (the clock is stopped); sets and rounds are listed in increasing number order.
- Rules: **per-subject mix (share %) and per-subject difficulty range** (rules editor → "Per-subject mix and difficulty").
- Moderators: **Report log** (shared by all moderators: reports, AI reviews, recoveries, edits, dismissals); one **source folder link** used for everything report-related; reports the AI cannot fix are **automatically recovered from the source PDF** (the right file is found by tournament, year and round) and applied; "Recover from source" and "AI review all" use the same link.
- The Worker needs a redeploy (`cd worker && npx wrangler deploy`); folder search needs `DRIVE_API_KEY` as before.

## What's new in v68

- **Ratings are refit from your history.** Every answer is stored (newest 250 per subject) with its difficulty, result and weight. The rating is the value that best explains the whole history, and answers count more the closer their difficulty is to the rating, so very easy and very hard outliers barely matter. Weights shift as the rating moves, and one answer only nudges the rating. Challenges, replacements and reports take an answer back out of the history exactly.
- **Overall rating** is the cube root of the confidence²-weighted average of the cubed subject ratings; subjects with no rating are skipped. It has its own box on the home screen. Classifications are loose (Beginner … Encyclopedia) and show n/a at 0% confidence.
- Online rooms: Leave room appears only once you have got up from your seat; picking a source narrows the Year/set and Round lists; question choice is always random; the score-by-question graph is twice as wide as the two graphs above it at the same height; a question started with Next while paused now appears; Gemini explains the toss-up and, if it was read, the bonus; a challenge can be prepared for at most 15 seconds; a format challenge or replacement can be made at any point after the toss-up; win probability is capped at 99.9%; the captain submits a short-answer bonus with space.
- Bots: rating minus question difficulty drives whether, how early and how fast a bot buzzes and answers. A bot team that is behind rushes its bonus and may challenge.
- Moderators: automatic AI review can be switched off; the AI skips questions that are missing details instead of inventing them; every unfixed report shows the AI's reason; **AI review all**; **Recover from PDF** reads a Google Drive source PDF (shared with “Anyone with the link”, up to 14 MB) and proposes the original question for you to apply.
- **Recover from PDF also takes a folder** (shared as “Anyone with the link”) holding PDFs in folders or file names that carry the tournament, year and round. The Worker lists the tree once (cached 15 minutes), ranks files by year, round and tournament, lets the AI choose between close matches, and reads only the best one to three files. This needs a Google API key with the Drive API enabled: `cd worker && npx wrangler secret put DRIVE_API_KEY`. A single-file link needs no key.
- If the game is paused in the middle of a question, Next question / Go to bonus is blocked until it is unpaused.
- `worker/wrangler.toml` now lists `SillyBilly` as a moderator and the GitHub Pages origin `https://xuwilliam00-alt.github.io`. Redeploy the Worker (`cd worker && npx wrangler deploy`). When copying v68 over an existing repo, keep your own `wrangler.toml` values.

## What's new in v67
- **AI is now Gemini 3.5 Flash-Lite** (`gemini-3.5-flash-lite`). Redeploy the Worker and set the key: `cd worker && npx wrangler secret put GEMINI_API_KEY` (get one at aistudio.google.com/apikey). `GROQ_API_KEY` is no longer used. In direct (no Worker) mode, paste a Gemini key in Settings.
- **Moderator tools**: Players / Accounts (all + moderator accounts) / Guest codes are separate tabs; nav text has no emojis.
- **Questions a moderator reports are hidden from everyone** until a moderator fixes them and presses "Approve and show again" in Reports. On a moderator's device the AI repairs reported questions in the background (formatting and answer key only; any change of wording is discarded).
- **Bonus difficulty**: the published bank.json had no separate bonus rating, so toss-ups and bonuses showed one number. Moderator tools > Scan & rate > "Rate bonuses" rates each bonus on its own, then download/publish the bank again.
- **Miscellaneous** is recognised from the packet's own category heading (anything other than the six subjects is Miscellaneous).
- **Online rooms**: win probability to 0.1%, win-probability and momentum graphs side by side plus a score-by-question graph, negs in the subject table, speed-aware performance rating weighted by confidence, no repeated questions, a chat warning when few questions remain, smaller Leave button, bots say what they guessed.
- **Replacements** are format challenges the AI rules on (either team, right or wrong); same subject and similar difficulty; the clock returns to where it was when the flawed question began; if the AI refuses, play pauses until the other captain decides.
- **Solo play**: challenge a ruling or a question, skip placement, keep a rating gain when reporting, clear topic history. Placement now starts from your true current rating.

## What's new in v71
- Online bots can have up to two **main subjects** (asked when adding a bot). Per-subject ratings are generated to match the overall rating: mains ≥1.5 above others, all within +2/−4 of the overall, hidden from players. Worker redeploy needed.
- Rating **hexagons** (home, profile, statistics) and a performance hexagon on the online scoreboard (beside stacked win probability/momentum). Hover a vertex for subject and value; labels MTH, BIO, CHM, PHY, NRG, ESS.
- "How the overall rating is built" graphic and performance-per-subject bars in the profile and Statistics (right under Questions by subject, with the scatterplot).
- Bots never buzz on a multiple-choice toss-up until the choices are read (+3 s if the other team already negged).
- Scoreboard "On paper" text removed; all subjects shown by default; guest-code time remaining in the top bar.

## What's new in v72
- Question rules: "Play packets in order" now works like the normal filters (Source / Year / Round + search) to find packets and queue them; subjects, subtopics and difficulty lock. Queued packets are read one after another, each in its own question order. Online game: a new **Performance** tab holds win probability, momentum, the performance table and the performance-by-subject hexagon (title now top-left of its box); the Scoreboard keeps scores, periods, the score-by-question graph and the subject table.
- bank.json: a question can carry its earliest realistic buzz point as `eb` (the opening words of the question, up to the earliest point a strong player could buzz). Without it the app estimates one. See sample-bank.json.
- Bonuses can have their own subtopic: `bt` in bank.json (the toss-up keeps `topic`). Bonus results count toward the `bt` topic in your topic stats; without `bt` nothing changes. Moderator tools > Subtopics (AI) also fills `bt` for bonuses that lack one.
- Moderator Drive recovery: unexpected errors now show their real message instead of just "Server error", and large PDFs use less memory.
- Hexagon hover no longer flickers (each subject owns a fixed wedge).

## What's new in v73
- Gemini errors now show Google's real reason (key not valid, API disabled, quota) both in the Worker and in the app's message ("Google says: …"); the Gemini key is trimmed and unquoted before use.
- Drive API key is now sent in the x-goog-api-key header instead of the URL (works with every key type).

## What's new in v74
- **Groq support (gpt-oss-120b) next to Gemini.** Worker: set `GROQ_API_KEY` (and/or `GEMINI_API_KEY`). `AI_PROVIDER` = `auto` (default: Gemini first, Groq automatically if Gemini fails or is rate-limited; Groq only if there is no Gemini key), `gemini` or `groq`. Reading PDFs (moderator Drive recovery) is Gemini-only. Browser-key mode: paste either a Gemini key or a Groq key (starts with `gsk_`) in Settings.

## Several AI keys

- **With the Worker:** set up to three Gemini keys (`GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`) and two Groq keys (`GROQ_API_KEY`, `GROQ_API_KEY_2`) with `npx wrangler secret put <NAME>`. Each Gemini key can use its own model with `GEMINI_MODEL_2` / `GEMINI_MODEL_3` in `wrangler.toml` (`gemini-3.5-flash-lite` or `gemini-3.1-flash-lite`). Requests rotate between keys, and a rate-limited key rests for a minute. Settings shows which provider and model answered last.
- **Without the Worker:** Settings > AI connection has three Gemini slots (each with a model choice) and two Groq slots, saved only in that browser.

## v94 update: bonus explanations, challenges during a bonus, previous toss-up card
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online bonus explanations: the toss-up and bonus are now written by separate AI requests with retries, the server keeps up to 8000 characters (long explanations were cut at 2500, losing the bonus part), and a bonus that was read but never answered is explained too.
- Preparing a challenge (or replacement request) during a bonus no longer stops the game clock or the countdown to the bonus. If the captain is still writing when the bonus ends, the usual hold applies.
- The "Previous toss-up" card shown during a bonus, and the Seats / AI explanation drop-downs, have a new look.
- The next-question countdown now stands still (instead of ticking down and jumping back) while a challenge is prepared, reviewed or decided, shows how long the captain has left, and resumes with at least 5 seconds.

## v98 changes: strict multiple choice, extendable guest codes
Redeploy the Worker (`cd worker && npx wrangler deploy`) and the site.
- A typed answer to a multiple-choice question counts only if it is the right letter or the right choice's words, in every mode. A small typo is forgiven; synonyms, plurals, numbers and look-alike terms (nitrate/nitrite, mitosis/meiosis) are not.
- Guest codes show hrs and min, and moderators can extend any code that is not revoked (at most 24 hrs left at a time).

## v97 changes: live spectating on far fewer requests
Redeploy the Worker first (`cd worker && npx wrangler deploy`), then the site. Both must be updated: spectating does not work between old and new versions.
- Spectating uses a WebSocket (hibernatable) instead of repeated requests. A solo game sends nothing about the question unless someone is watching.
- Each question is sent once with its reading timing, and the spectator's browser reveals the words. Typing is sent at most 3 times a second.
- Spectators see what the player types after buzzing.
- The browser now remembers the Worker's preflight check, so API calls no longer count twice.
- Friends polling pauses (or slows) while the tab is hidden.
- The watcher eye icon is centred.

## v95 changes: friend ratings in online rooms, placement tests no longer lock a rating
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online rooms save your new ratings to your account right after each question (failed saves retry), and the Friends screen refreshes every 4 seconds, so friends see your subject and overall ratings move as you play.
- Placement answers are marked. Your first 10 real answers in that subject afterwards count extra, even when they are far from the placement result; placement answers fade to a quarter weight and add no "staying power". A right answer never lowers the rating and a miss never raises it. Placement results themselves are unchanged.
- Placement tests taken before v95 are recognised from the match history saved in the browser where you took them; the rating then adjusts with your next answers.
- The expanded Seats panel in online games uses smaller text and buttons.
- Guest codes can start their time **immediately** or **when first used** (the default). This one needs the Worker redeployed.
- Win probability and momentum graphs add a section for each overtime as it starts, sized by its 2:00 length, and overtime play now moves the lines.
- Guest codes are set in hours and minutes (1 minute to 24 hours); the guest's time-left indicator counts down to the millisecond.

## v10
- New sidebar layout and Today screen: rating cards with a confidence meter, main subjects (recommendations only cover these), "By subject" graph as the eighth card.
- Ratings keep three decimals. The overall rating formula is unchanged.
- Match setup: length, opponent level and style, subjects. Recap lists missed questions.
- Reporting a question no longer changes your rating until a moderator upholds the report.
- Typed answers are checked locally when no AI is available. The stored question bank is the default source.
- Team lobby: "Fill open seats with bots".

**Redeploy the Worker** (`cd worker && npx wrangler deploy`) for report upholding to work.

## Also in v10
- **Bots** have their own strong and weak topics, play the score and clock, and never repeat a choice the other side just missed.
- **Training:** Today's set, spaced review of missed questions (1, 3 and 10 days), interrupt drill, math sprint, "why you miss" and a topic map under Progress, best-of-3 series.
- **Behavior changes:** ending a match while holding the buzzer, or after the question was fully read, counts as a miss; moderator tools are also reachable from Settings.
- **Offline practice:** Settings > Download for offline use (`public/sw.js`, network first).
- **Answers:** editor notes and writer tags are removed when questions load; offline grading handles plurals, number words and small typos (`npx tsx tests/answers.test.ts`).
- **Team server:** `worker/` changed, so redeploy it (`cd worker && npx wrangler deploy`).

## v10: room controls, chatty bots, ranked play
- **Ranked play** (Play > Open ranked play): the server picks, reads, times and grades 12 toss-ups. A moderator must first fill the pool (Moderator tools > Publish). Code: `worker/ranked.ts`, `worker/rating.ts`, `src/ranked.tsx`, `tests/ranked.test.ts`.
- **One host**, the person who created the room. All-bot lobbies wait for the host to press Start game. The host can edit bots between games and during play; other human captains approve changes (renaming needs none). Captains can bench their own bot teammates.
- **Toss-ups only** option, end-of-match awards (`src/awards.ts`: three main titles plus up to ten more, one extra per player), bot team chat and main chat, chat pings, more varied bot answers.
- Performance table: overall ratings to 3 decimals, subject ratings to 2, estimates (italic) to 1.
- Video options are remembered and the chosen ones are marked.
- **Redeploy the Worker** (`cd worker && npx wrangler deploy`): `room.ts`, `accounts.ts` and the new ranked files changed.
## v10: net points, bots, analysis and the captain dashboard
- **Net points.** A neg is −4 to the player who buzzed (the other team still gets +4). The online scoreboard shows Net pts, P6 and PROJ (`src/pace.ts`): P6 = net points ÷ toss-ups the player was in for × 6; PROJ = net points + points per toss-up × toss-ups left, shown from the third toss-up.
- **Bots** answer bonuses from their own level against the bonus difficulty (they may not know, disagree, or back a teammate), and every pinged bot replies.
- **Analysis** (`src/analysis.ts`, `src/advice.tsx`): figures are worked out in code and shown with a likely cause and a drill, with or without AI. The AI version is told to use only those figures.
- **Captain dashboard** (`src/squad.tsx`, `worker/squad.ts`): make a team, share the code, assign practice sets, see subject coverage and weak topics. Needs sign-in and the Worker. Joining lets the captain see a player's subject ratings and topic counts; set results are reported by the player's browser.
- **Redeploy the Worker as well as the site** (`cd worker && npx wrangler deploy`). The new tables are created automatically.
- Tests: `npx tsx tests/room.test.ts` and `npx tsx tests/squad.test.ts` (Node 22 or newer).

# Science Bowl Practice (React + Vite + TypeScript)

Science Bowl trainer: bot/practice/room play, per-subject 0-10 ratings with subject-specific placement tests, weakness profile, AI explanations, PDF/text packet scanning for all subjects, and a password screen.

```bash
npm install
npm run set-password -- "your long passphrase"   # optional site password
npm run dev      # local
npm run build    # dist/
```

- **AI:** Gemini (every key tries `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`, then Groq `openai/gpt-oss-120b`). Recommended: deploy `worker/` (Cloudflare Worker) so the key stays on the server, then set the repo variable `AI_PROXY_URL` (see worker/wrangler.toml). Without a proxy, each user pastes their own key on the Home screen. Never bake a key into the build.
- **Moderator tools** (code word in `src/App.tsx`): enable subjects, scan packets in the background, download `bank.json` and commit it to `public/bank.json` so everyone gets the questions.
- **Password screen** (`src/Gate.tsx`): a client-side check. It keeps casual visitors out but cannot protect anything a determined person can read from the site's code.
- **Deploy:** `.github/workflows/deploy.yml` publishes to GitHub Pages on every push to `main`.

- **Team games:** `worker/room.ts` is a Durable Object (one per room code) that runs seats, captains, clocks, buzz order, scoring and chat. Redeploy the Worker with `npx wrangler deploy` after pulling changes.
- **Question rules (team games):** in the lobby, at the break, or while paused, a captain can propose where questions come from (AI / uploaded packets / both, subjects, source, year/set, round, difficulty range). The other captain accepts, declines, or proposes the same thing. The host's browser picks the questions; if no uploaded question fits, an AI-written one (🤖) is used.
- **Accounts and friends:** `worker/accounts.ts` is a second Durable Object (SQLite storage, nothing extra to create). It stores usernames with PBKDF2-hashed passwords, 30-day sessions, each player's saved ratings/stats, friend requests and room invites. Sign-in needs the Worker (`AI_PROXY_URL`). There is no password recovery. Team games don't verify that a room name belongs to an account.
- **Updating the Worker:** `cd worker && npx wrangler deploy`. The first deploy after this change runs migration `v2` (adds the accounts store). No new secrets are needed.
- **Scanning many packets:** in Moderator tools, pick any number of files or a whole folder and scanning starts immediately in the background (files are opened one at a time, so hundreds are fine). The AI request count adapts to rate limits (set the maximum with "Speed"). Packets already scanned are skipped on the next pick; ones that had problems are retried. Keep the tab open until it finishes, then download `bank.json`.

## Energy subject
Energy is a sixth subject (like Biology, Chemistry and Earth & Space it is visible to moderators; turn it on under Moderator tools > Subjects). It has its own 0-10 rating, placement test, bot rating, filters and statistics. Packet scans put energy-resources questions (fossil fuels, nuclear, solar, wind, batteries, the grid…) there, and the AI can write Energy questions. The old ⚡ energy flag is gone: every question with a difficulty rating counts toward ratings. Re-scan packets to move older Energy-labelled questions out of Math/Physics.

## Exponents and subscripts
PDFs lose superscripts, so a variable written `x2`, `w2` or `y2` is shown as an exponent (x², w², y²) in every subject except Chemistry. Only a lone lowercase letter followed by a digit 2-9 is changed, so formulas such as H2O or CO2 are not touched. In Chemistry the digit could be a subscript, an ion charge or an exponent, so Moderator tools > Rate question difficulty > **Fix chemistry notation** asks the AI to decide and rewrite it in LaTeX (a rewrite is discarded if it changes anything but the formatting). Fixed text is saved in this browser and included in **Download everything**. Each question keeps its original id, so ratings stay attached.

## Question files
Every readable `.json` question file in `public/` (any subfolder) is loaded automatically. A file may be an array of questions, `{"qs":[...]}` or `{"questions":[...]}`. Unreadable files are listed under Moderator tools and in the Question database. Each question can carry flags: `energy`, `gs` (General Science, reclassified into a normal subject), accepted answers (`ax`, `bx`) and do-not-accept answers (`nx`, `bnx`).

Math, chemistry and physics are written in LaTeX inside `$...$` and drawn with KaTeX (including `\ce{...}` chemistry).

## Miscellaneous questions
General Science questions, and any question that fits none of the subjects (it spans several or tests general scientific knowledge), are **Miscellaneous**. They have no difficulty rating, never appear in practice, bot games, placement tests, rooms or ratings, and can only be seen in the **Question database** (Subject filter > Miscellaneous). In `bank.json` they keep their original subject in `sub` and carry `"misc": true` (and `"gs": true` if the packet called them General Science), with no `d`/`dr`. New packet scans flag them automatically; for questions already in the bank, run **Rate question difficulty** (the AI flags Miscellaneous ones instead of rating them).

## Difficulty ratings
Concept level counts as well as difficulty of execution. In skill-based subjects (math, physics, chemistry/energy calculation) regionals questions top out around difficult single-variable calculus, so a question needing a concept beyond that (multivariable calculus, linear algebra, hyperspheres, Lagrangian mechanics...) is rated above 5 even if simple: easier ones just above 5 (about 5.2-6), harder ones higher. In knowledge-based subjects (biology, earth and space) an advanced concept means an obscure fact, rated by how little-known it is. The wording lives in `RUBRIC` in `src/engine.ts`. Ratings already saved in a browser are not silently changed when the rubric is updated. To apply the current scale to those questions, use **Delete all saved ratings** and then run **Rate the unrated**; this recalculates them with the current rubric.

Moderator tools > Rate question difficulty asks the AI to rate every question on the current 0-10 scale (20 per request, saved as it goes, pauses 1 minute on a Gemini rate limit). Ratings are stored locally by question id; use Download everything to publish them in a `public/*.json` file.

## v41 changes
- **Bot-at-your-rating indicator:** after a toss-up, the blue marker shows where a bot rated like you would have buzzed, and a line states the chance that bot answers it correctly (from its rating versus the question's difficulty; multiple choice never goes below 25%). If the question is well above your rating the marker is where it would have buzzed *if it knew the answer*.
- **Practice setup:** Subjects is a dropdown with check boxes, so several subjects can be practiced at once.
- **Buzz-time scatterplot:** outliers (beyond 1.5 x IQR of the residuals) are drawn as x and left out of the regression line, r and r-squared.

## Bots
A bot never buzzes before the earliest realistic point of a question (after the last number or formula, or after the choices for "which of the following"). The AI marks that point for each question (gray marker); without it a text rule is used. Stronger bots buzz closer to that point; knowledge decides whether they can answer at all.

## Moderator mode, database browsing and practice setup
- **Moderator mode:** entering the code word under Moderator tools turns moderator mode on for the tab session (it ends when the tab is closed). Moderators choose which subjects they use under Moderator tools.
- **Edit database titles:** Moderator tools > "Edit how the question database looks" changes the source, year, set and round shown for a packet, or renames a source on every packet. Edits work at once in this browser; **Download everything** includes them (`meta`) so a published `public/*.json` shows them to everyone.
- **Question database:** "Browse questions" lists individual questions, 5 per page, sorted by difficulty (easiest or hardest first, or packet order) with subject, difficulty, source, year/set and round labels. Filter by source, year, round, subject, type and a difficulty range. The answer and bonus stay folded until opened.
- **Practice setup:** Home > "Practice setup" practices (or plays the bot on) exactly the questions you filter to, in random or packet order.

## End match, statistics, difficulty precision
- **End match:** practice and bot games have an "End match" button. It stops the game and shows a summary (score, correct, negs and each subject's rating change). The match is already saved in History.
- **Statistics:** Home > Statistics shows graphs of the questions you have gathered: questions by subject, the difficulty distribution (overall and split by subject), and mean difficulty by subject. A source picker limits every graph to one source, and a table compares sources. Your own game stats stay under History.
- **Difficulty** is stored and shown to the nearest thousandth (e.g. 3.250). Re-rating asks the AI for three decimals.

## Design
The look follows the Game Hub's "craft tabletop" style: warm paper with a dot grid, tactile buttons, Newsreader serif for headings, JetBrains Mono for small labels, and **Literata** for question text (a serif made for reading on screens, set larger with open line spacing).

- **Light and dark mode:** the sun/moon button in the header flips between them; Settings > Appearance offers Auto (follows the device), Light and Dark.
- **Themes:** Parchment, Slate pine and Kyoto washi each have a light and a dark version. Settings > Appearance > Theme opens the picker, where **Add theme** lets you choose paper, ink and accent colors for light and for dark mode (everything else is worked out from them, with a contrast warning). Added themes are saved in this browser and can be edited or deleted.
- **Settings** is a button in the header (practice, bot, appearance, AI connection). Built-in palettes live in `src/design.css`; added themes are handled in `src/platform.ts` and the picker in `src/settings.tsx`.
- **Moderator tools** use two even columns of matched cards (subjects/publish, scan/rate, public files/clear, titles/notes) under a row of totals.

## v24: math text rebuilt as LaTeX
`public/bank.json` was run through a conservative converter (Math, Physics, Energy and Earth & Space; Chemistry and Biology untouched):
- Bracketed "read as" descriptions (`[x squared plus 1 over y]`) are parsed and the garbled written expression next to them is replaced by `$...$` LaTeX, only when its characters match the description. The bracket stays.
- Choices whose figure was lost but that have a description are rebuilt from the description.
- "the fraction with numerator ... and denominator ..." becomes `\frac{...}{...}`; 2-by-2 matrix descriptions become `pmatrix`.
- Flattened exponents (`x4`, `81x2`, `(x - 3)3`, `6.0 x 1012`) and `√` become `x^{4}` etc. in Math only (Physics digits can be subscripts).
- Left as written when ambiguous (stacked fractions flattened into one line, `x12`, "the quantity x plus four cubed", expressions missing from the source, unclear radical extent).
- Every changed question keeps its id (`k` holds the id of its original text) so saved ratings stay attached, and carries a "Formatting fixed" note for moderators. `topic` is unchanged.

## v25
- Confidence is 0% until the placement test is taken and reaches ~100% after 40-50 rated questions.
- Speed, tiers and "buzzed at" are measured from the earliest realistic buzz point (negative = before it, always Lightning/Fast). "% of the question" counts the choices.
- Pause button in practice and bot matches. Blue marker = where a bot rated like you would have buzzed.
- Placement results sit about 0.15 below true level (PLACE_SHIFT in engine.ts); AI questions show true vs placement difficulty to moderators.
- AI questions are rated against the rubric twice, replaced when off-level, and bonuses are checked/rewritten to stand alone. They live only in the "AI Generated" source.
- Moderators: Edit question after any single-player question (text, choices, answers, accepted/rejected, difficulty, earliest buzz point), then Update in database / Upload to AI Generated.
- Moderator tools: reports are stored on the server; reset a player's subject rating. Needs the updated worker (optional MOD_CODE secret, default code word unchanged).
- Unpause match lives in the top bar. Scatterplot only in Statistics, with r, r^2 and the LaTeX regression.

## v26
- Earliest realistic buzz point for multiple choice: W -> after W is read, X -> after X, Y or Z -> right after Y (before Z). "Identify all of the following ... statements" questions: after everything is read.
- Questions whose choices were only inside the text (no choices list) now load as multiple choice.
- Bot matches prefer questions you have not played (tracked in this browser, seeded from your history); played ones return oldest first.
- Bonus right/wrong moves your rating (never the time taken). Being outbuzzed by a bot that was right costs a small amount, only when someone rated like you should have buzzed first.
- Wrong interrupts vs the bot are labelled "the bot gets 4 points" instead of a neg. Typing time grows with answer length/formulas. Placement: 10 seconds to buzz after the read.
- Reports are saved in the browser first, then sent to the server. Space bar works in editors. Database: "Edit question" (toss-up + bonus). Mod tools grouped into collapsible sections.

## v28
- Toss-ups and bonuses have separate difficulties. `bd` (optional, 0-10) is the bonus difficulty; when missing it equals the toss-up's `d`. Bonus rating changes use `bd`, the bonus card shows it, the editor and database show/edit it, and AI generation, calibration and re-rating now rate each separately.

## v29
- Short-answer questions that list items ("Order the following three ions ...: 1) ...; 2) ...; 3) ...", "Identify all of the following ...") are shown and read like multiple choice, one item per line, but you still buzz in and type the answer. Same for bonuses. The earliest realistic buzz point is after the last item. (Detected at load as `items` / `bitems`; nothing in bank.json changes.)
- Questions whose answer is a letter like "X) ..." but whose choices were only in the text now load as true multiple choice.

## v31
- Moderator tools: reported questions can be edited (full question editor) and then dismissed in place.
- Blue "bot at your rating" marker is now deterministic: shown wherever the question is at or below your rating, and only omitted (with the reason) when it is above it.

## v32
- Questions asking for the coordinates of an intercept reject a bare number (or "x = 3"); an ordered pair is required.

## v33
- Bot matches: an orange marker shows where the bot actually buzzed (legend says "the bot did not buzz in" when it stayed quiet).

## v34
- Scoreboard: a wrong interrupt now counts in the Neg column of whoever made it (you or the bot) and is marked "neg" in that question's log cell; against a bot the other side still gets +4.

## v36
- Moderators can switch subjects on or restrict them for specific usernames (Moderator tools > Players > Subject access for accounts). Stored on the server; applied when that player signs in or reloads. Needs the updated worker.
- Typed-answer time now scales both ways: short answers get less time (a one-character answer about half the base), long answers and formulas more.

## v37
- Explanations (and any other text) now render LaTeX reliably: \(..\), \[..\], \begin{equation}, doubled backslashes, and bare commands like \frac{1}{2} outside dollar signs are all converted; a stray or currency "$" no longer swallows text; \degree / \SI style macros work. Explanation prompts no longer show the AI JSON-style doubled backslashes (src/texnorm.ts).

## v38
- The app now says regionals questions are typically difficulty 3 to 5 and nationals 5.5 to 7.5 (home page, rating tool text, and the level names shown for a rating: 4–4.5 is "Strong regionals", 4.5–5.5 is "Nationals hopeful").

## v42 changes

- **Moderator tools now have tabs** along the top (Overview, Scan & rate, Duplicates, Database, Reports, Players, Publish). Only one section shows at a time, so there is far less scrolling. The Overview tab has the stats and shortcut tiles. The last tab you used is remembered.
- **New: Duplicates tab** (Find and merge duplicates). Scans for nearly identical questions (adjustable threshold, default 85%; numbers, answers, question type and subject must agree). For each group you pick the wording to keep, which copies to merge in, and how the merged rating is worked out (average, median, hardest, easiest, keeper's own, or a custom number). Options to combine accepted answers and fill in a missing bonus. "Not duplicates" and "Skip" are remembered. A bulk option merges every group at or above a chosen similarity.
- **Merge history** lists recent merges with Undo / Undo all.
- Merges are saved in this browser. To make them permanent for everyone, use **Publish → Download everything** and replace the published .json (delete older .json files). Exports now include a `removed` list so older files can't bring merged-away questions back.

## v43 changes: moderator accounts

- The shared code word is gone from the server. Moderator tools now require a **moderator account**; the Worker checks this on every moderator action (reports, subject access, player resets, promoting moderators).
- Moderator accounts show a gold ★ next to their name (header, friends, invites, team rooms and chat) and can do everything a normal account can.
- **First moderator:** create the account on the site, then in `worker/wrangler.toml` set `MOD_USERS = "yourusername"` (comma separated for several) and redeploy the Worker (`npx wrangler deploy`). Those accounts can then promote or remove others in Moderator tools → Players → Moderator accounts.
- Without the Cloudflare server (local-only use) the old code word is still used as a fallback; that is not secure.
- Note: question edits, merges and rating changes still happen in the moderator's browser until they download and publish the .json, which is protected by your GitHub login, not by this app.

## v44 changes: placement test lengths

- Choosing "Take placement test" (or "Retake") now asks for a length: **Express** (5 questions), **Rapid** (10) or **Full** (20). The old adaptive "stop early" rule is gone; the test always runs the chosen length.
- Confidence after placement depends on length and on how informative the answers were: about 20% (Express), 33% (Rapid) and 50% (Full) on average, reaching roughly 38-65% for a Full test, never above 70%. A tighter final estimate (right and wrong answers that bracket your level) earns more; lots of "I don't know"s or lopsided results earn less.
- The stored question count is set so the confidence you see matches, so later practice builds on it the same way as before. The result screen and History show the confidence.
- Code: `placeConf` / `nForConf` / `PLACE_TIERS` in `src/engine.ts`.

## v45 changes

- Online team games: a neg no longer costs the negging team 4 points. The other team simply gets +4 (the neg is still counted in the player's Neg column with 0 points). Overturned negs (answer later ruled correct) are reversed accordingly. This is in `worker/room.ts`, so redeploy the Worker.

## v46 changes

- Online team game: **Captain controls now sit below the chat**. **@pings work**: `@yourname`, `@A-1`, `@A-C` / `@A-Captain`, `@all`, `@everyone` and `@here` highlight the message (gold bar), play a short beep, and add a red badge on the other chat tab. You are never pinged by your own message. **Emoji** button next to the chat box, and `:)`, `:D`, `<3`, `:fire:`, `:brain:`, `:gg:`, `:clap:`, `:lol:`, `:ok:` turn into emoji.
- **Spacebar buzzes** everywhere (practice, vs bot, online) even if a button was clicked last; releasing space no longer "clicks" the focused button.
- A pill above each question says **Toss-up / Bonus · Multiple choice / Short answer** in practice, vs bot and online.
- Client-only change: no Worker redeploy needed.

## v47 changes

- A correct toss-up is now clearly confirmed before the bonus: solo and vs-bot show "✅ Correct! The answer is … +4" and wait about 2 seconds before the bonus starts. In online team games a green banner ("✅ Name got the toss-up right! Answer: …") shows during the pause and stays through the bonus; misses and negs show a red ❌ line. Client-only change.

## v48 changes

- Online team games: the time you get to answer after buzzing now depends on how long the answer is, from 2 seconds up. Typed answers: about 2.5 s for a one-character answer, 3 s for "Au", 7 s for "mitochondria", up to 10 s for a long answer (+2 s for formulas); picking a lettered choice: 2 to 5 s. The same scale applies to the captain's typed bonus answer. The timer is shown on the typing box. Changes are in `worker/room.ts` (`answerSecs`) and `src/team.tsx`, so redeploy the Worker.

## v49 changes

- Online team game: the player table was redesigned. Each team has a colored header (name, bonus points, big team total), players have a seat badge (C = captain, 1-4) and you are highlighted. Client-only change (`src/team.tsx`, `src/design.css`).

## v50 changes (online team games)

Redeploy the Worker (`cd worker && npx wrangler deploy`) — `worker/room.ts` changed a lot.

- **Online play changes your ratings.** When a question is finished (after challenges/replacements), each player's browser updates *their own* ratings: toss-up buzzes (right, wrong, neg, timeouts, speed) and, for captains, the bonus — same formulas as solo play, for rated questions only. Reported questions don't count (and a rating change already applied is reversed on report). Each player's **average rating over their rated subjects** (★) shows next to their name on the scoreboard, seats, chat and recap.
- **Tabs:** *Game* (scoreboard, question, chat, captain controls, toss-up panel and report buttons), *Scoreboard* (full player table, score by period, subject breakdown), *Question log* (every question, rulings, challenges, bonus, report buttons), *Rules & timing* (question rules, timing proposals, game format), and *Match recap* once the game ends.
- **Chat auto-scrolls** to new messages (checkbox to turn it off; remembered).
- **Reporting in online play:** during a bonus the toss-up is shown beside it with a report button; after a question ends you can report toss-up or bonus, and any earlier question from the log. Reports go to the moderator list like solo reports.
- **Captain-agreed timing:** between questions, toss-up → bonus, bonus answer time, buzz window and break length — one captain proposes, the other accepts (or both propose the same).
- **Periods:** halves, thirds, quarters, fifths, sixths (host picks in the lobby, plus minutes per period).
- **Clock:** keeps running between questions unless fewer than 2:00 remain in the period; it stops the moment a challenge is made and restarts when the AI rules (also stopped during replacement searches).
- **Team names:** a captain can rename their own team at any time.
- **Match recap** after the game: final score, period scores, team stats, subject breakdown, top scorer, your rating changes, and "Play again" for the host.
- Fixes: the toss-up answer in the green banner no longer reads "undefined"; misses/negs are logged again so they can be challenged (a v45 comment had swallowed that line); the solo "Report this question" rating reversal no longer throws on an undefined `user`.

## v51 changes

Redeploy **both** the site (git push) and the Worker (`cd worker && npx wrangler deploy`). No new secrets or bindings; the accounts database adds its new column automatically.

- Online rooms: captains can choose **any subject** (the host's browser now uses the whole bank, not just the subjects its account has open), difficulty ranges move in **0.5 steps**, and subject/difficulty selection no longer collapses to math or chemistry.
- **Both captains** must press Ready to start and must both agree to end a break early.
- **Bots** can fill any open seat (🤖 button, host or captain, in the lobby; level 1–10). A bot captain agrees to everything automatically.
- **Hotkeys** (Rules & timing tab): buzz, pause, unpause, challenge (cc), end break, next, ready, W/X/Y/Z, submit bonus, jump to chat. All rebindable.
- Shows **what each player answered** (right or wrong) for toss-ups and bonuses. Negs: an interrupt that is wrong *or empty* is a neg (other team +4, counted in the Neg column).
- Layout: previous toss-up under the question during the bonus; captain controls above chat.
- After each question: difficulty, earliest realistic buzz point, each buzz's tier and lag, and **your rating change** (toss-up, bonus, overall). Also in the question log. Ratings update when the question ends and are corrected if a challenge changes the ruling.
- Online games are saved to **History** and count in **Statistics**. The ★ next to names is the **confidence-weighted** average of all subject ratings.
- **Minimize** an online room (the game stays connected) and return with *Ongoing team match*.
- **Challenges**: clicking Challenge now freezes the gap timer and the game clock until you submit or close it; clearer error messages; the AI review retries and never silently "denies" on a failed reply.
- The clock keeps running while the next question loads (and between questions) until under 2:00 remain in the period.
- A subtle pause before each answer choice (W/X/Y/Z) when questions are read.
- Subtopics must be under 5 words: long ones are shortened automatically, and Moderator tools has **Fix long subtopics** (AI renames them).
- Express/rapid placement: one answer per question, blind letter guesses don't count, confidence is capped by test length, and a retake blends with the earlier result instead of replacing it.
- Moderators: **All accounts** card (active now, deactivate/reactivate, delete).
- Questions whose packet category is a real subject (e.g. "Earth and Space") are no longer treated as Miscellaneous; misc questions show their packet category.

## v53 changes
- Online answer/buzz/bonus/gap timers now count down live and draw a draining bar (like solo vs bot). The displayed time is exactly when the answer box submits; a hidden 0.7–1 s network grace on the server only protects against lag. Before, the seconds were only refreshed about once a second and the box timer started late, so time seemed to run out early.
- Plain numeric math/physics answers get 2 s (digit or two) up to ~3.5 s for long numbers; minimum 2 s everywhere.

## v54 changes
- **Momentum graph** (Scoreboard tab and match recap): running score difference after each question, with dashed lines between halves/thirds/quarters.
- **Clock between questions** depends on the format: halves and thirds stop after each question once under 2:00 remain; quarters stop only in quarters 2 and 4; fifths only in 3 and 5; sixths only in 3 and 6. Everywhere else the clock never stops between questions.

## v55 changes
- Online multiple choice typed in: only the letter, or the choice word for word (capitals/spaces/punctuation ignored), counts. No AI leniency.
- A buzz in the last 0.3 s of the reading is not an interrupt (online and solo): no neg, and choices are picked instead of typed.
- Subjects are drawn from a shuffled bag (online rooms and solo), so selected subjects appear equally often in random order; solo picks from a wider band of difficulties.
- New **Win probability** graph and a redesigned **Momentum** graph (Scoreboard tab and match recap): game-time axis, dashed period lines, hover readout.

## v56 changes
- Online subject selection is now decided by the room server (a shuffled bag of the selected subjects): math only gives only math; chemistry + physics gives exactly alternating halves; no selection means all six equally. The host's browser only searches/generates the subject it is told to, and the server rejects any question outside the selected subjects and asks again.

## v57 changes
- The AI that judges answers and challenges now allows small misspellings or phonetic spellings that clearly mean the true answer in context ("microtubuls", "cubits" for "qubits"), but not partly-right or different answers.

## v57 changes
- The AI that judges answers and challenges now allows small misspellings or phonetic spellings that clearly mean the true answer in context ("microtubuls", "cubits" for "qubits"), but not partly-right or different answers.

## Guest codes
Moderator tools > Players > **Guest codes**. A moderator types the code they want (8–40 characters, no spaces, not case-sensitive; **Random** fills one in), sets the hours (0.25 to 24) and an optional note, and gives the code to someone. The person types it into the same "Access code" box as the main code and gets the app until the hours run out.

- **The clock starts the first time the code is used**, not when it is made. Everyone who uses that code shares the same end time, so make one code per person. A code nobody uses stops working after 30 days.
- The Worker checks the code on every request (AI, accounts, team rooms), so **Revoke** locks the person out on their next action, and an open team-room connection is closed when their time ends. The browser also returns to the access screen at that moment.
- The moderator list shows each code, its hours, status (not used yet / active with time left / ended / revoked) and who made it; ended or revoked codes can be removed. A guest code can't be the same as the main `ACCESS_CODE`.
- Guest codes need the Cloudflare Worker (they are stored in the accounts database; the table is created automatically, no new secrets or migrations). Redeploy both the site and the Worker (`cd worker && npx wrangler deploy`). The code word screen made with `npm run set-password` still works for the main code; guest codes are always checked by the Worker.
- Code: `worker/index.ts` (`checkAccess`), `worker/accounts.ts` (`guestcodes` table, `guest/*` routes), `src/Gate.tsx`, `src/modx.tsx` (`ModGuestCodes`).

## v66 changes: difficulty descriptions follow the new rubric
- `RUBRIC` in `src/engine.ts` is now **Difficulty Rubric Version 18** (1.0-10.0 scale): the conceptual-difficulty-first rule, the Drilled Science Bowl exception, the mental-arithmetic bonus for the 5 s toss-up / 20 s bonus clock, the anti-clustering rule, the two-step method, the score bands, the Math ladder, and all the example anchors. It is used by every AI prompt that rates or writes questions (re-rating, packet scans, generation, independent rater). Old anchors (regionals 3.5-4.0, "nationals bubble" 4.5-5, 2.0-2.5 basic high school) are gone from the prompts.
- **Level names** follow the bands: under 2 Middle school basics, 2-3 Middle school, 3-4 Intro Regents, 4-5 Standard Regents, 5-6 Hard Regents / easy AP, 6-7 AP and early college (median nationals), 7-8 Upper college / niche, 8-9 Very hard nationals, 9+ Hardest nationals / MIT finals. Home page, Moderator tools, editor, duplicate-merge and statistics wording use the 1-10 scale.
- Bot strength presets keep their numbers (3, 5, 8, 10) and are relabelled: Intro Regents, Hard Regents / easy AP, Very hard nationals, Hardest nationals.
- Energy stays a rated subject: it is judged with whichever core-subject scale fits the concept. Miscellaneous (General Science, Computer Science, Engineering, Technology, Science History...) stays unrated.
- **Ratings already in `public/bank.json` were made with the old rubric** and are not changed by this update. To apply the new rubric: Moderator tools > Scan & rate > **Delete all saved ratings**, then **Rate the unrated**, then Publish > **Download everything** and replace the published `.json`.


## What's new in v70

- The collapsible toss-up tab now applies only to the *previous* toss-up window during the bonus; the toss-up being read is always shown.
- Drive folder listing: Google's own error reason is shown, folder links with a `resourcekey` work, and the API key is trimmed of quotes and spaces.

## What's new in v69

- **Fixed:** "expected is not defined" crashed the online scoreboard (v68 only); the score-by-question graph now always shows under the win-probability and momentum graphs.
- Online room: the question text is in a collapsible "Toss-up · Subject" tab; the header has **Return** (was Minimize) with "Get up from your seat to leave the room." to its right, and Leave room appears there once you are standing; format challenges moved from Challenge to **Replace** (also available during the bonus); if the AI rejects a replacement, the other captain has 10 seconds to accept or keep (the clock is stopped); sets and rounds are listed in increasing number order.
- Rules: **per-subject mix (share %) and per-subject difficulty range** (rules editor → "Per-subject mix and difficulty").
- Moderators: **Report log** (shared by all moderators: reports, AI reviews, recoveries, edits, dismissals); one **source folder link** used for everything report-related; reports the AI cannot fix are **automatically recovered from the source PDF** (the right file is found by tournament, year and round) and applied; "Recover from source" and "AI review all" use the same link.
- The Worker needs a redeploy (`cd worker && npx wrangler deploy`); folder search needs `DRIVE_API_KEY` as before.

## What's new in v68

- **Ratings are refit from your history.** Every answer is stored (newest 250 per subject) with its difficulty, result and weight. The rating is the value that best explains the whole history, and answers count more the closer their difficulty is to the rating, so very easy and very hard outliers barely matter. Weights shift as the rating moves, and one answer only nudges the rating. Challenges, replacements and reports take an answer back out of the history exactly.
- **Overall rating** is the cube root of the confidence²-weighted average of the cubed subject ratings; subjects with no rating are skipped. It has its own box on the home screen. Classifications are loose (Beginner … Encyclopedia) and show n/a at 0% confidence.
- Online rooms: Leave room appears only once you have got up from your seat; picking a source narrows the Year/set and Round lists; question choice is always random; the score-by-question graph is twice as wide as the two graphs above it at the same height; a question started with Next while paused now appears; Gemini explains the toss-up and, if it was read, the bonus; a challenge can be prepared for at most 15 seconds; a format challenge or replacement can be made at any point after the toss-up; win probability is capped at 99.9%; the captain submits a short-answer bonus with space.
- Bots: rating minus question difficulty drives whether, how early and how fast a bot buzzes and answers. A bot team that is behind rushes its bonus and may challenge.
- Moderators: automatic AI review can be switched off; the AI skips questions that are missing details instead of inventing them; every unfixed report shows the AI's reason; **AI review all**; **Recover from PDF** reads a Google Drive source PDF (shared with “Anyone with the link”, up to 14 MB) and proposes the original question for you to apply.
- **Recover from PDF also takes a folder** (shared as “Anyone with the link”) holding PDFs in folders or file names that carry the tournament, year and round. The Worker lists the tree once (cached 15 minutes), ranks files by year, round and tournament, lets the AI choose between close matches, and reads only the best one to three files. This needs a Google API key with the Drive API enabled: `cd worker && npx wrangler secret put DRIVE_API_KEY`. A single-file link needs no key.
- If the game is paused in the middle of a question, Next question / Go to bonus is blocked until it is unpaused.
- `worker/wrangler.toml` now lists `SillyBilly` as a moderator and the GitHub Pages origin `https://xuwilliam00-alt.github.io`. Redeploy the Worker (`cd worker && npx wrangler deploy`). When copying v68 over an existing repo, keep your own `wrangler.toml` values.

## What's new in v67
- **AI is now Gemini 3.5 Flash-Lite** (`gemini-3.5-flash-lite`). Redeploy the Worker and set the key: `cd worker && npx wrangler secret put GEMINI_API_KEY` (get one at aistudio.google.com/apikey). `GROQ_API_KEY` is no longer used. In direct (no Worker) mode, paste a Gemini key in Settings.
- **Moderator tools**: Players / Accounts (all + moderator accounts) / Guest codes are separate tabs; nav text has no emojis.
- **Questions a moderator reports are hidden from everyone** until a moderator fixes them and presses "Approve and show again" in Reports. On a moderator's device the AI repairs reported questions in the background (formatting and answer key only; any change of wording is discarded).
- **Bonus difficulty**: the published bank.json had no separate bonus rating, so toss-ups and bonuses showed one number. Moderator tools > Scan & rate > "Rate bonuses" rates each bonus on its own, then download/publish the bank again.
- **Miscellaneous** is recognised from the packet's own category heading (anything other than the six subjects is Miscellaneous).
- **Online rooms**: win probability to 0.1%, win-probability and momentum graphs side by side plus a score-by-question graph, negs in the subject table, speed-aware performance rating weighted by confidence, no repeated questions, a chat warning when few questions remain, smaller Leave button, bots say what they guessed.
- **Replacements** are format challenges the AI rules on (either team, right or wrong); same subject and similar difficulty; the clock returns to where it was when the flawed question began; if the AI refuses, play pauses until the other captain decides.
- **Solo play**: challenge a ruling or a question, skip placement, keep a rating gain when reporting, clear topic history. Placement now starts from your true current rating.

## What's new in v71
- Online bots can have up to two **main subjects** (asked when adding a bot). Per-subject ratings are generated to match the overall rating: mains ≥1.5 above others, all within +2/−4 of the overall, hidden from players. Worker redeploy needed.
- Rating **hexagons** (home, profile, statistics) and a performance hexagon on the online scoreboard (beside stacked win probability/momentum). Hover a vertex for subject and value; labels MTH, BIO, CHM, PHY, NRG, ESS.
- "How the overall rating is built" graphic and performance-per-subject bars in the profile and Statistics (right under Questions by subject, with the scatterplot).
- Bots never buzz on a multiple-choice toss-up until the choices are read (+3 s if the other team already negged).
- Scoreboard "On paper" text removed; all subjects shown by default; guest-code time remaining in the top bar.

## What's new in v72
- Question rules: "Play packets in order" now works like the normal filters (Source / Year / Round + search) to find packets and queue them; subjects, subtopics and difficulty lock. Queued packets are read one after another, each in its own question order. Online game: a new **Performance** tab holds win probability, momentum, the performance table and the performance-by-subject hexagon (title now top-left of its box); the Scoreboard keeps scores, periods, the score-by-question graph and the subject table.
- bank.json: a question can carry its earliest realistic buzz point as `eb` (the opening words of the question, up to the earliest point a strong player could buzz). Without it the app estimates one. See sample-bank.json.
- Bonuses can have their own subtopic: `bt` in bank.json (the toss-up keeps `topic`). Bonus results count toward the `bt` topic in your topic stats; without `bt` nothing changes. Moderator tools > Subtopics (AI) also fills `bt` for bonuses that lack one.
- Moderator Drive recovery: unexpected errors now show their real message instead of just "Server error", and large PDFs use less memory.
- Hexagon hover no longer flickers (each subject owns a fixed wedge).

## What's new in v73
- Gemini errors now show Google's real reason (key not valid, API disabled, quota) both in the Worker and in the app's message ("Google says: …"); the Gemini key is trimmed and unquoted before use.
- Drive API key is now sent in the x-goog-api-key header instead of the URL (works with every key type).

## What's new in v74
- **Groq support (gpt-oss-120b) next to Gemini.** Worker: set `GROQ_API_KEY` (and/or `GEMINI_API_KEY`). `AI_PROVIDER` = `auto` (default: Gemini first, Groq automatically if Gemini fails or is rate-limited; Groq only if there is no Gemini key), `gemini` or `groq`. Reading PDFs (moderator Drive recovery) is Gemini-only. Browser-key mode: paste either a Gemini key or a Groq key (starts with `gsk_`) in Settings.

## Several AI keys

- **With the Worker:** set up to three Gemini keys (`GEMINI_API_KEY`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3`) and two Groq keys (`GROQ_API_KEY`, `GROQ_API_KEY_2`) with `npx wrangler secret put <NAME>`. Each Gemini key can use its own model with `GEMINI_MODEL_2` / `GEMINI_MODEL_3` in `wrangler.toml` (`gemini-3.5-flash-lite` or `gemini-3.1-flash-lite`). Requests rotate between keys, and a rate-limited key rests for a minute. Settings shows which provider and model answered last.
- **Without the Worker:** Settings > AI connection has three Gemini slots (each with a model choice) and two Groq slots, saved only in that browser.

## v94 update: bonus explanations, challenges during a bonus, previous toss-up card
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online bonus explanations: the toss-up and bonus are now written by separate AI requests with retries, the server keeps up to 8000 characters (long explanations were cut at 2500, losing the bonus part), and a bonus that was read but never answered is explained too.
- Preparing a challenge (or replacement request) during a bonus no longer stops the game clock or the countdown to the bonus. If the captain is still writing when the bonus ends, the usual hold applies.
- The "Previous toss-up" card shown during a bonus, and the Seats / AI explanation drop-downs, have a new look.
- The next-question countdown now stands still (instead of ticking down and jumping back) while a challenge is prepared, reviewed or decided, shows how long the captain has left, and resumes with at least 5 seconds.

## v98 changes: strict multiple choice, extendable guest codes
Redeploy the Worker (`cd worker && npx wrangler deploy`) and the site.
- A typed answer to a multiple-choice question counts only if it is the right letter or the right choice's words, in every mode. A small typo is forgiven; synonyms, plurals, numbers and look-alike terms (nitrate/nitrite, mitosis/meiosis) are not.
- Guest codes show hrs and min, and moderators can extend any code that is not revoked (at most 24 hrs left at a time).

## v97 changes: live spectating on far fewer requests
Redeploy the Worker first (`cd worker && npx wrangler deploy`), then the site. Both must be updated: spectating does not work between old and new versions.
- Spectating uses a WebSocket (hibernatable) instead of repeated requests. A solo game sends nothing about the question unless someone is watching.
- Each question is sent once with its reading timing, and the spectator's browser reveals the words. Typing is sent at most 3 times a second.
- Spectators see what the player types after buzzing.
- The browser now remembers the Worker's preflight check, so API calls no longer count twice.
- Friends polling pauses (or slows) while the tab is hidden.
- The watcher eye icon is centred.

## v95 changes: friend ratings in online rooms, placement tests no longer lock a rating
Redeploy the site and the Worker (`cd worker && npx wrangler deploy`).
- Online rooms save your new ratings to your account right after each question (failed saves retry), and the Friends screen refreshes every 4 seconds, so friends see your subject and overall ratings move as you play.
- Placement answers are marked. Your first 10 real answers in that subject afterwards count extra, even when they are far from the placement result; placement answers fade to a quarter weight and add no "staying power". A right answer never lowers the rating and a miss never raises it. Placement results themselves are unchanged.
- Placement tests taken before v95 are recognised from the match history saved in the browser where you took them; the rating then adjusts with your next answers.
- The expanded Seats panel in online games uses smaller text and buttons.
- Guest codes can start their time **immediately** or **when first used** (the default). This one needs the Worker redeployed.
- Win probability and momentum graphs add a section for each overtime as it starts, sized by its 2:00 length, and overtime play now moves the lines.
- Guest codes are set in hours and minutes (1 minute to 24 hours); the guest's time-left indicator counts down to the millisecond.

## v10
- New sidebar layout and Today screen: rating cards with a confidence meter, main subjects (recommendations only cover these), "By subject" graph as the eighth card.
- Ratings keep three decimals. The overall rating formula is unchanged.
- Match setup: length, opponent level and style, subjects. Recap lists missed questions.
- Reporting a question no longer changes your rating until a moderator upholds the report.
- Typed answers are checked locally when no AI is available. The stored question bank is the default source.
- Team lobby: "Fill open seats with bots".

**Redeploy the Worker** (`cd worker && npx wrangler deploy`) for report upholding to work.

## Also in v10
- **Bots** have their own strong and weak topics, play the score and clock, and never repeat a choice the other side just missed.
- **Training:** Today's set, spaced review of missed questions (1, 3 and 10 days), interrupt drill, math sprint, "why you miss" and a topic map under Progress, best-of-3 series.
- **Behavior changes:** ending a match while holding the buzzer, or after the question was fully read, counts as a miss; moderator tools are also reachable from Settings.
- **Offline practice:** Settings > Download for offline use (`public/sw.js`, network first).
- **Answers:** editor notes and writer tags are removed when questions load; offline grading handles plurals, number words and small typos (`npx tsx tests/answers.test.ts`).
- **Team server:** `worker/` changed, so redeploy it (`cd worker && npx wrangler deploy`).

## v10: room controls, chatty bots, ranked play
- **Ranked play** (Play > Open ranked play): the server picks, reads, times and grades 12 toss-ups. A moderator must first fill the pool (Moderator tools > Publish). Code: `worker/ranked.ts`, `worker/rating.ts`, `src/ranked.tsx`, `tests/ranked.test.ts`.
- **One host**, the person who created the room. All-bot lobbies wait for the host to press Start game. The host can edit bots between games and during play; other human captains approve changes (renaming needs none). Captains can bench their own bot teammates.
- **Toss-ups only** option, end-of-match awards (`src/awards.ts`: three main titles plus up to ten more, one extra per player), bot team chat and main chat, chat pings, more varied bot answers.
- Performance table: overall ratings to 3 decimals, subject ratings to 2, estimates (italic) to 1.
- Video options are remembered and the chosen ones are marked.
- **Redeploy the Worker** (`cd worker && npx wrangler deploy`): `room.ts`, `accounts.ts` and the new ranked files changed.



## v10, second pass: the rest of the audit, and usage limits

**Moderator tools**
- **Usage & limits:** AI calls per key (today, last minute, tokens), Groq's remaining quota from its reply headers, and the Cloudflare free-plan allowances. Gemini does not send its limits: type them in from AI Studio. Live Cloudflare figures need the Worker secrets `CF_API_TOKEN` (permission "Account Analytics: Read") and `CF_ACCOUNT_ID`.
- **Calibration & measures:** difficulty suggested from real answers, predicted against observed accuracy, and measures of success.
- **Explanations:** flagged shared explanations. **Accounts:** reset a player's password.

**Questions and grading**
- The build removes exact repeats from the published question files (39,436 records become 25,041; the files in `public/` are not changed), writes them compactly and versions them for caching. Unreadable questions are held back and listed for editing.
- AI-written questions are solved a second time without the key; disputed ones are dropped. (Placement tests' rare AI fill-in questions are not covered.)
- Explanations are checked by the server's AI, stored once and shared. Two flags hide one.
- An answer the AI could not be reached to grade says "graded offline". On an unrated question the player can mark it correct.

**Play**
- Rated head-to-head best-of-three (Play > Ranked).
- Goals card (day streak, weekly target, milestones), calculation speed by topic, suggested team roles.
- Friends and leaderboard rebuilt. History now counts bonus points, so it matches the end-of-match summary. Trend lines need 20 buzzes. The database shows 25 per page.

**Accounts and limits**
- Daily AI limit per account or address: `AI_DAILY_LIMIT` (default 400, `0` for none). `AI_REQUIRE_ACCOUNT="1"` requires sign-in.
- Players change their password in Settings. The built-in moderator code word is gone. With no password and no server there is no password screen.

**Deploying:** redeploy both the Worker (`cd worker && npx wrangler deploy`) and the site. The deploy workflow runs all the tests; its type check reports but does not block.
