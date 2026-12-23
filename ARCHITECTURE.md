# Architecture

This document tells how Heavy Rotation works.

- For local setup, see [README.md](README.md).
- For the product requirements, see [PRODUCT.md](PRODUCT.md).
- For deployment, the logs, and the Cloudflare dashboard, see [OPERATIONS.md](OPERATIONS.md).

## Contents

1. [Overview](#overview)
2. [Client routes](#client-routes)
3. [Hevy authentication](#hevy-authentication)
4. [Cache](#cache)
5. [Sync](#sync)
6. [Maintenance](#maintenance)
7. [Genres](#genres)
8. [Album art](#album-art)
9. [Analytics](#analytics)
10. [Share images](#share-images)
11. [Workout images](#workout-images)
12. [Rate limits](#rate-limits)
13. [Security](#security)
14. [API](#api)

## Overview

Heavy Rotation joins two data sets. Hevy has the workouts. Last.fm has the listening history. The app finds the songs that played during each workout.

```mermaid
flowchart LR
  Browser[Browser: React SPA] --> Worker[Worker: Hono API]
  Worker --> D1[(D1 cache)]
  Worker --> Sync[Sync Workflow]
  Maint[Maintenance Workflow] --> Gate
  Maint --> D1
  Sync --> D1
  Sync --> Gate[Upstream gate]
  Worker --> Gate
  Gate --> Hevy
  Gate --> Lastfm[Last.fm]
  Gate --> Deezer
```

1. The user connects Hevy and gives a Last.fm username.
2. A sync run gets the workouts and the scrobbles, and saves them in the cache.
3. The Worker calculates the Wrapped from the cache.
4. The Worker renders the images that the user shares.

| Part | Technology | Code |
| --- | --- | --- |
| Frontend | React and Vite SPA | `src/` |
| API | Cloudflare Worker with Hono | `worker/index.ts` |
| Sync run | Cloudflare Workflow | `worker/sync-workflow.ts` |
| Hourly maintenance | Cloudflare Workflow | `worker/maintenance-workflow.ts` |
| Rate gate for Hevy, Last.fm, and Deezer | Durable Object | `worker/upstream-gate.ts` |
| Cache | D1 | `worker/db.ts` |
| Configuration | `cf` CLI | `cloudflare.config.ts` |

The Worker serves the SPA through the Cloudflare Vite plugin. The project uses the [`cf` CLI](https://developers.cloudflare.com/cf/), not Wrangler. The Worker also uses rate limiting bindings, Smart Placement, and Workers Logs and Traces.

## Client routes

The URL holds the shown view (`src/route.ts`). Thus, a page load and the Back button of the browser show the same view again.

| Path | View | Example |
| --- | --- | --- |
| `/` | The home screen, the connection steps, and the sync screen | |
| `/<year>` | The first card of the deck | `/2026` |
| `/<year>/<card>` | One card of the deck | `/2026/genres`, `/2026/workout-push-day`, `/2026/end` |
| `/<year>/share` | The share sheet, on the last card of the deck | |
| `/workouts/<date>` | The workout screen with the workout of that local date | `/workouts/2026-12-20` |

- The next workouts on the same date get a number, for example `/workouts/2026-12-20-2`.
- An unknown card gives the first card.
- An unknown date gives the most recent workout with music.
- A different view adds a history entry.
- A different card or a different workout changes the current entry.
- The Worker serves `index.html` for each of these paths (`notFoundHandling` in `cloudflare.config.ts`).

## Hevy authentication

The app uses Hevy OAuth only.

1. The "Connect with Hevy" button opens `/api/hevy/login`.
2. The Worker sends the user to hevy.com.
3. Hevy sends the user back to `/api/hevy/callback`.
4. The Worker exchanges the authorization code for tokens on the server.
5. The callback sends the user to `/`.

If the callback fails, the Worker sends the user to `/?hevy_error=<code>`. The code is `access_denied`, `state_mismatch`, `oauth_error`, or `busy`.

The OAuth state:

- `/api/hevy/login` puts the state in an encrypted (AES-GCM) cookie that expires after 10 minutes.
- The callback accepts only a state cookie that the Worker made. Thus, a client cannot start a token request without `/api/hevy/login`.

The session:

- The access token and the refresh token are in an encrypted (AES-GCM), HttpOnly cookie.
- The Worker refreshes the access token when the token is less than 60 seconds from expiry.
- The session ends 30 days after sign-in.
- A sync run gets only the access token, never the refresh token (see [Security](#security)).

The cookie names:

- On https, the cookie names have the `__Host-` prefix.
- On http (local development), the names do not have the prefix.

A dev server can be behind `tailscale serve` (see [README.md](README.md)). The proxy sends the original protocol in the `X-Forwarded-Proto` header. In development only, the Worker uses this header for the redirect URI, the cookie names, and the same-origin check. A production build does not read the header.

## Cache

The `DB` binding is a D1 database. It never holds credentials.

| Table | Content |
| --- | --- |
| `workouts` | The workouts of a user, with their exercises and sets |
| `scrobbles` | The scrobbles in workout windows |
| `scrobble_windows` | The time window of each workout, and the time of its last scrobble fetch |
| `sync_state` | The start time of the next year sync of a user |
| `lastfm_profiles` | The number of scrobbles of a Last.fm user in the year |
| `exercise_bests` | The best sets of an exercise before the year |
| `artist_tags` | The Last.fm top tags of each artist, for all users |
| `deezer_art` | The results of the Deezer searches, for all users |
| `hevy_images` | The images that the app added to a workout in Hevy |
| `sync_runs` | One row for each sync run |
| `sync_starts` | The start time of each sync run of a user in the last day, for the daily limit |

- The Worker makes the tables when it first uses the database (`worker/db.ts`). You do not need to apply migrations.
- For local development, the Cloudflare Vite plugin supplies a local database. No setup is necessary.
- `cf deploy` makes the remote database if it does not exist.

## Sync

The sync runs on the server as a Workflow (`SyncWorkflow`). The user can close the page during a sync. The sync continues.

`POST /api/sync` starts a run. Each user has a maximum of one active run. The `sync_runs` table records each run.

Each run uses the shared limits of Hevy, Last.fm, and Deezer. Thus, a user has these limits:

- A user can start a maximum of 60 runs in 24 hours. Then `POST /api/sync` returns 429 and the code `sync_limit`.
- The `sync_starts` table counts the runs. Its rows stay when the user disconnects Hevy.
- The cache keeps the scrobbles of one Last.fm user for each Hevy user. A run deletes the windows of the user that are for a different Last.fm user.

### The phases of a year run

| Phase | Work |
| --- | --- |
| 1. Workouts | The run gets the workout events from Hevy, one page in each step. It stores the exercises and sets of each workout. |
| 2. Bests | The run finds the 5 exercises with the most working sets in the year. For each exercise without saved bests, it gets the Hevy exercise history before 2026. |
| 3. Check | The run gets the number of 2026 scrobbles, and samples the 3 most recent workouts. |
| 4. Music | The run gets the scrobbles of the workouts in rounds. |
| 5. Genres and art | The run gets the artist tags and the album art. The two parts run at the same time, because they use different rate gates. |

Phase 1, workouts:

- The first sync starts at 2026-01-01.
- Each subsequent sync starts at the end of the last complete sync.
- If a cached workout has no exercises, the sync starts at 2026-01-01 again.
- If the Hevy access token expires, the run stops this phase. It then gets the scrobbles of the cached workouts and sets `hevyIncomplete`.

Phase 2, bests:

- The run gets one exercise in each step.
- It saves the heaviest weight and the highest set volume (`exercise_bests`).

Phase 3, check:

- If the sample has no music, the run waits up to 1 hour for the decision of the user (`POST /api/sync/continue`).

Phase 4, music:

- The run puts workouts that are near in time into one Last.fm request (`worker/scrobble-plan.ts`).
- It stores only the scrobbles in workout windows.
- After each round, the run uses the scrobble density that it saw to plan smaller ranges where necessary.
- The run stops with the code `too_many_calls` after 2,000 Last.fm calls for scrobbles.

Phase 5, genres and art:

- The genres part gets the Last.fm top tags of each artist that has no tags (see [Genres](#genres)). It stops after 1,000 `artist.getTopTags` calls.
- The art part gets the Deezer album art for the scrobbles that have no Last.fm album art (see [Album art](#album-art)). It stops after 500 Deezer calls.
- An error in one part does not stop the run. The next sync gets the missing data.

### A run for the workout images

A run with the `recent` scope gets the data for the workout images (`POST /api/sync` with `{ "scope": "recent" }`).

- It gets one Hevy page of workouts (`GET /v1/workouts`, a maximum of 10 workouts). Page 1 has the most recent workouts.
- It does not change the start time of the next year sync.
- It does not get the exercise bests, and it does not ask the fit question.
- It gets the scrobbles, the tags, and the album art as a year run does.

### Progress

- `GET /api/sync/events` sends the progress as server-sent events. Each event is a `SyncSnapshot` (`worker/types.ts`).
- `worker/sync-events.ts` makes the snapshots from the Workflow events. The Worker never sends the raw Workflow events to the browser.
- The UI shows the genres part and the art part as one step. The progress is the sum of the artists and the Deezer searches. The UI does not show the Deezer waits.
- Cloudflare starts a maximum of 8 sync runs at the same time. The other runs wait in a queue, and the UI shows the position of the user in the queue.

## Maintenance

The `MaintenanceWorkflow` runs at 17 minutes after each hour.

| When | Work | Limit |
| --- | --- | --- |
| Each hour | It gets the scrobbles again for workouts that ended 1 to 48 hours ago. This adds scrobbles that Last.fm received late. | Only if the last fetch was less than 1 hour after the workout ended |
| Each hour | It gets the top tags of artists that have no tags. | 40 artists |
| Each hour | It searches Deezer for scrobbles that have no Last.fm album art and no Deezer search result. | 40 searches |
| 03:00 UTC | It deletes scrobbles that no workout uses. | |
| 03:00 UTC | It deletes artist tags and failed Deezer searches that no scrobble uses. | |
| 03:00 UTC | It deletes Last.fm profiles and sync runs that are older than 30 days. | |
| 03:00 UTC | It deletes the `sync_starts` rows that are older than 1 day. | |
| 03:00 UTC | It marks active runs that are older than 6 hours as `failed`. | |

The tags and the searches run at the same time.

## Genres

Each artist has one genre. The Worker uses the method of the beets `lastgenre` plugin with its default settings (`worker/genres/`):

1. The Worker gets the top tags of the artist (`artist.getTopTags`). It keeps the tags with a weight of 10 or more.
2. It changes each tag to its standard spelling with the beets aliases (`aliases.ts`).
3. The genre is the first tag that is in the beets genre list (`genres.txt`). The Worker writes it in title case.

More information:

- The `artist_tags` table keeps the tags of each artist for 90 days. All users share the tags.
- The Worker makes the genre from the tags when it reads the data. Thus, a new `genres.txt` applies without new Last.fm calls.
- The beets MIT license applies to `genres.txt` and `aliases.ts`. See `worker/genres/NOTICE.md`.

## Album art

Last.fm has no album art for some scrobbles. For these scrobbles, the Worker uses the album art from the public Deezer API (`worker/deezer.ts`). The Deezer API needs no key.

The order of the album art is: Last.fm, then the Deezer album search, then the Deezer track search.

1. If the scrobble has an album name, the Worker searches Deezer albums with the artist name and the album name (`search/album`).
2. If the scrobble has no album name, or the album search finds no match, the Worker searches Deezer tracks with the artist name and the track name (`search/track`).
3. The Worker compares the names of each result with the names of the scrobble.
4. The Worker keeps the 1000×1000 cover of the first result that matches. For a track, this is the cover of its album. The URL must be on the Deezer image host.

The comparison of names:

- It ignores case, accents, punctuation, and edition suffixes such as "(Deluxe Edition)".
- A track also matches on its short title, without a version such as "(Remix)".

The `deezer_art` table keeps the result of each search for all users. Thus, no user does the same search again.

| Result | Kept for |
| --- | --- |
| A found cover | Always. The Deezer image URLs do not change, and the daily cleanup does not delete found covers. |
| A failed search | 30 days. Then the Worker searches again, because Deezer adds new releases. |

## Analytics

`worker/analytics/` holds the calculations of the Wrapped. The functions are pure: they use the cached workouts from `readWorkouts`, not D1.

### Plays and top lists

- A play is one scrobble during a workout.
- A scrobble in two workouts with overlapping windows counts one time.
- The top lists use the number of plays. Last.fm does not give the length of a track.
- With the same number of plays, the entry with the most recent play is first.
- The genre list does not count plays of artists that have no genre.

### Workout types and trends

- A workout type is all workouts with the same title. The comparison ignores case and spaces at the start and the end.
- The list of workout types (`by-workout.ts`) shows the type with the most workouts first.
- The genre trend (`trends.ts`) counts the plays of each genre in each week or month.
- Weeks start on Monday. All buckets use UTC.

### PRs

The PRs (`records.ts`) also use the cached exercises and the bests before the year (`readExerciseData`).

| Term | Meaning |
| --- | --- |
| Heaviest PR | A working set with more weight than all earlier sets of the exercise |
| Set volume PR | A working set with more weight × reps than all earlier sets of the exercise |

Which sets count:

- Only the 5 exercises with the most working sets in the year can have PRs.
- Warm-up sets do not count.
- The first bar to beat is the best set before the year.
- An exercise with no sets before the year starts with its first set of the year.
- A PR counts only if its workout has music.

Each list has the largest gain of each exercise, the largest gain first, and a maximum of 3 PRs.

The song of a PR:

- The song is from the artist with the most plays in the workout. It is the song of that artist with the most plays.
- Hevy does not record the time of each set. Thus, a tie goes to the song that was playing at the estimated time of the exercise.
- A tie occurs, for example, when each artist plays one time.
- The estimated time is the middle of the sets of the exercise. Each set of the workout gets the same part of the workout window (`exerciseTime`).
- If the play of the song has no album art, the PR uses the album art of another play of the same song.

## Share images

The Worker renders the share images (`worker/share/`).

1. Satori lays out each template as SVG.
2. resvg changes the SVG to a PNG.

Both run as WebAssembly in the Worker (`@cf-wasm/satori` and `@cf-wasm/resvg`).

### Cards and layouts

There are seven cards: `year`, `genres`, `song`, `artist`, `workout`, `record`, and `records`.

| Layout | Size |
| --- | --- |
| `story` | 1080×1920 |
| `square` | 1080×1080 |

- Each image shows "HEAVY ROTATION {year}" and the Hevy username at the top.
- Each image shows the address of the app (`SITE_HOST` in `worker/share/options.ts`) at the bottom.
- Instagram and TikTok draw their controls over the top and the bottom of a story. Thus, the story layout keeps its content 260px away from those edges.

### PR cards

- The `record` card shows one PR: the lift, the album art of its song, the value with the gain, and the song.
- A set volume PR also shows its set, for example "Set 130 lb × 12".
- The `records` card shows the list of PRs of one kind.
- The images show the weights in lb.
- The dates use the time zone of the browser (the `tz` query).

### Palettes and album art

- The palettes are in `worker/share/palettes.ts`. Each palette sets the ground, the text, and the five plate colors. The app shows the same list as swatches.
- The song card and the record card get the album art of the song (from Last.fm or Deezer) and put it in the hub.
- If the art does not load in 4 seconds, the hub shows the play count.

### Fonts

- Satori cannot use variable fonts. Thus, `worker/share/fonts/` holds static Archivo fonts as `.bin` files, which the Worker bundles as binary data.
- Satori does not put text on a curve or make text smaller to fit. Thus, `worker/share/metrics.ts` holds the width of each character.
- The templates use `metrics.ts` to fit the headings and to put each rim letter on the circle.
- The Archivo fonts have Latin characters only. For other characters, the Worker gets a Noto font from Google Fonts (`worker/share/fallback-fonts.ts`).

To make the fonts and `metrics.ts` again after a change to `public/fonts`, run `scripts/share-fonts.py`. The script gives the steps at the top of the file.

## Workout images

The workout images show the music of one workout. The user picks a cached workout of the year. The user can save each image, or add it to the workout in Hevy.

- Each image is a square PNG (1080 × 1080).
- `worker/analytics/session.ts` calculates the data, and `worker/share/session-templates.ts` has the layouts.
- The images use the palettes and the fonts of the share images.
- The images use only data of the full workout. Hevy does not record the time of a set, so no image connects a song to an exercise.

### Cards

| Card | Content | Condition |
| --- | --- | --- |
| `session` | A plate stack with one plate for each genre, the top genre, the top artist, and the number of songs and artists. The `feed` layout adds the minutes and the number of sets. | |
| `lineup` | The artists as a poster. An artist with the most plays, and 2 or more plays, is the headliner. | |
| `setlist` | The songs in play order, with a maximum of 16 rows. | |
| `covers` | A wall of the album art, with a maximum of 12 covers. A song without album art has no cover. | A song has album art |
| `repeat` | The song with the most plays. | A song has 2 or more plays |

### Layouts

The user picks the layout with the "Optimize for" control, and the browser keeps the choice. The layouts are in `SESSION_LAYOUTS` in `worker/share/options.ts`.

The `feed` layout is the default. It is for the Hevy feed:

- The top line has "HEAVY ROTATION", the workout title, and the date.
- The bottom line has the address of the app (`SITE_HOST`) and the Hevy username.
- The cards also show the duration of the workout, and the setlist has a heading.

The `share` layout is for the share screen of Hevy. On that screen, Hevy writes the duration, the volume, and the records on the top of the image. Hevy also puts its logo and the username in the bottom corners. Thus:

- The layout does not show the workout title, the date, the duration, or the username.
- The top 200px of the image is empty, and the content starts below it.
- The address of the app is a small line at the bottom left, below the logo of Hevy. Thus, a long username does not cover it.

## Rate limits

### Calls to Hevy, Last.fm, and Deezer

The `UpstreamGate` Durable Object (`worker/upstream-gate.ts`) controls all calls to the three APIs, for all users and all locations.

| API | Rate | Burst | First pause after a rate limit response |
| --- | --- | --- | --- |
| Hevy | 3 calls a second | 10 calls | 60 seconds |
| Last.fm | 4 calls a second | 8 calls | 30 seconds |
| Deezer | 5 calls a second | 10 calls | 30 seconds |

- If the next free slot is less than 10 seconds away, the caller waits for it. Otherwise, the sync step sleeps until the slot.
- If an API sends a rate limit response, the gate stops all calls to that API for the pause.
- The pause doubles for each subsequent rate limit response, to a maximum of 300 seconds.
- The UI shows each wait as a countdown.

The Workflow tries a step again after a temporary error of an API:

- A temporary error is a 5xx status, Last.fm error 8, 11, or 16, a timeout, or a network error.
- The Workflow tries 3 more times, with a delay of 5 seconds that doubles each time.

### Requests to the API routes

The rate limiting bindings (`cloudflare.config.ts`, `worker/limits.ts`) limit the API routes.

| Binding | Key | Limit | Routes |
| --- | --- | --- | --- |
| `RL_ANON` | IP address | 20 requests a minute | Routes that call an upstream API without a verified identity: `/api/hevy/login`, `/api/hevy/callback`, and `/api/lastfm/connect` |
| `RL_USER` | Hevy user ID | 40 requests a minute | All routes that use the Hevy session |

- A refresh of the Hevy access token also counts against `RL_USER`, before the Worker calls Hevy.
- Each Cloudflare location counts separately, and the counts are approximate.
- A rate limit response has the status 429, a `Retry-After` header, and `retryAfter` and `scope` in the error body.
- A temporary error of an upstream API on an API route gives the status 503 and the code `upstream_unavailable`, with `Retry-After`.
- The `withWait` function in `src/api.ts` waits for `retryAfter` after `rate_limited` or `upstream_unavailable`, then sends the request again.

## Security

Requests and responses:

- Each request that is not a GET must come from the same origin.
- Request bodies have a maximum size of 1 KB.
- API responses have `Cache-Control: no-store` and the Hono secure headers.
- An image response has `private, max-age=300`, so only the browser of the user keeps it.
- `public/_headers` sets the CSP and other headers for the SPA. The CSP permits remote images only from the image hosts of Last.fm and Deezer.
- Error messages do not hold the message text of an upstream API.

Album art in the images:

- The Worker reads album art only from the image hosts of Last.fm and Deezer, over HTTPS.
- The Worker does not follow a redirect, and it does not read a file that is larger than 2 MB.

Data:

- All SQL uses prepared statements.
- The cache stores only data that the Worker got from Hevy or Last.fm.
- D1 holds no credentials. The refresh token is only in the encrypted cookie.

Tokens in a sync run:

- The Worker gives each sync run the Hevy access token, encrypted with AES-GCM and bound to the run ID.
- Before a run starts, the Worker refreshes the token if less than 45 minutes remain. The token expires 1 hour after the refresh.
- Cloudflare keeps the state of a sync run, with the encrypted token, for 1 day.
- When the user disconnects Hevy, the Worker deletes the runs of the user.

For the rules about the data in the logs, see [OPERATIONS.md](OPERATIONS.md#privacy-rules).

## API

All routes are below `/api`. The shared types are in `worker/types.ts`. The browser client is in `src/api.ts`.

Each error response has the body `{ error: { code, message } }`.

### Accounts

| Route | Description |
| --- | --- |
| `GET /api/hevy/login` | Starts OAuth. Sets a state cookie, then sends the user to Hevy. |
| `GET /api/hevy/callback` | The OAuth redirect URI. |
| `POST /api/hevy/logout` | Deletes the sync runs, the cached data of the user, and the session cookie. The `sync_starts` rows stay for a maximum of 2 days. |
| `GET /api/hevy/me` | Returns `{ username, profilePic }`, or 401 `not_connected`. |
| `POST /api/lastfm/connect` | Body `{ username }`. Checks the Last.fm user, then sets the `lastfm_user` cookie. Returns `{ username }`. |
| `GET /api/lastfm/me` | Returns `{ username }` from the cookie, or 401 `not_connected`. |
| `POST /api/lastfm/logout` | Deletes the `lastfm_user` cookie. |

### Sync

| Route | Description |
| --- | --- |
| `GET /api/sync` | Returns `{ run, yearReady }`. |
| `POST /api/sync` | Starts a sync run and returns `{ run, yearReady }`. |
| `GET /api/sync/events` | Server-sent events. Each event is a `SyncSnapshot` of the last run of the user. The stream ends when the run ends. |
| `POST /api/sync/continue` | Body `{ continue }`. Gives the decision of the user when the sample has no music. |
| `POST /api/sync/cancel` | Stops the active run of the user. |

The response `{ run, yearReady }`:

- `run` is the last sync run of the user, or `null`.
- A run has a `scope` (`year` or `recent`).
- A queued run has `position`, the number of runs before it in the queue.
- `yearReady` is true if the cache has all workouts of the year.

The body of `POST /api/sync` is `{ scope, older }`. The two fields are optional:

- `scope` is `year` (default) or `recent`.
- With `recent`, `older: true` gets the Hevy page of workouts after the cached workouts.
- If the user has an active run, the route returns that run.
- If a run of the same scope ended less than 2 minutes ago, the route returns that run.
- If the user started 60 runs in the last 24 hours, the route returns 429 and the code `sync_limit`.

### Data of the Wrapped

| Route | Returns | Type |
| --- | --- | --- |
| `GET /api/workouts` | The cached workouts of the user, with the tracks of each workout | |
| `GET /api/stats` | The totals and the top 5 genres, artists, and songs of the cached workouts | `StatsResponse` |
| `GET /api/stats/workouts` | The top 5 artists of each workout type, with the most frequent type first | `WorkoutArtistsResponse` |
| `GET /api/stats/prs` | Up to 3 heaviest PRs and up to 3 volume PRs, with the song of each PR. Weights are in kg. | `PersonalRecordsResponse` |
| `GET /api/trends/genres` | The plays of each genre in each bucket | `GenreTrendResponse` |

The query of `GET /api/trends/genres`:

| Parameter | Values | Default |
| --- | --- | --- |
| `bucket` | `week` or `month` | `month` |
| `top` | 1 to 10 | 5 |
| `genres` | 1 to 10 names, separated by commas | |

### Share images

`GET /api/share/:card` returns a PNG. It returns 404 if the card has no data.

`card` is `year`, `genres`, `song`, `artist`, `workout`, `record`, or `records`.

| Parameter | For the cards | Values | Default |
| --- | --- | --- | --- |
| `format` | All | `story` or `square` | `story` |
| `palette` | All | A palette ID | `concrete` |
| `workout` | `workout` | The index in `/api/stats/workouts` | 0 |
| `kind` | `record`, `records` | `heaviest` or `volume` | `heaviest` |
| `tz` | `record`, `records` | An IANA time zone | `UTC` |
| `pr` | `record` | The index in the list, 0 to 2 | 0 |

### Workout images

| Route | Description |
| --- | --- |
| `GET /api/sessions` | Returns the cached workouts of the year for the workout images, from newest to oldest (`SessionsResponse`). |
| `GET /api/sessions/:id` | Returns the music of one workout as text, for the descriptions of its images (`SessionDetail`). |
| `GET /api/sessions/:id/:card` | Returns a square PNG (1080 × 1080) of one card of one workout. |
| `GET /api/sessions/:id/hevy` | Gets the number of images and videos of the workout from Hevy, and saves it in the cache. |
| `POST /api/sessions/:id/:card/hevy` | Renders the image of the GET route with the same parameters, and adds it to the workout in Hevy. |

`id` is a Hevy workout ID. `card` is `session`, `lineup`, `setlist`, `repeat`, or `covers`.

The fields of `GET /api/sessions`:

- Each workout has `cards`, the images that it has.
- `hevyMedia` is the number of images and videos of the workout in Hevy, or `null`.
- `hevySent` has the cards that the app added to the workout in Hevy.
- `canLoadOlder` is true if Hevy can have older workouts of the year.

The query of `GET /api/sessions/:id/:card`:

| Parameter | Values | Default |
| --- | --- | --- |
| `palette` | A palette ID | `concrete` |
| `layout` | `feed` or `share` | `feed` |
| `tz` | An IANA time zone for the date of the `feed` layout | `UTC` |

The route returns 404 if the workout has no data for the card.

`GET /api/sessions/:id/hevy`:

- It calls `GET /v1/workouts/{workoutId}` in Hevy.
- It returns `{ media, maxMedia, sent }` (`SessionHevyStateResponse`). `sent` has the cards that the app added.
- If the workout has no images in Hevy, the Worker deletes the cards of the workout from `hevy_images`.
- The client calls this route for a workout that has images, when the user selects it and when the user comes back to the page.

`POST /api/sessions/:id/:card/hevy`:

- It calls `POST /v1/workouts/{workoutId}/images` in Hevy.
- It returns 201 and `{ media, maxMedia }`: the number of images and videos of the workout, and the maximum (3).
- The Worker saves this number and the card in the cache (`hevy_images`).
- It returns 409 if the workout is full.
- It returns 403 if the Hevy token does not have the `modify-workout` scope.

Caution: the client must not send this request again after a 502 response, because Hevy can have the image.
