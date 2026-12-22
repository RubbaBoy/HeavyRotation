# Heavy Rotation

Heavy Rotation is a web app on Cloudflare Workers. A user connects a Hevy account and a Last.fm account. The app then shows a review of the music that the user listened to during workouts, in the style of Spotify Wrapped. The review shows top songs, artists, genres, and trends.

Heavy Rotation is unofficial. It has no affiliation with Hevy, Last.fm, or Spotify.

For the product requirements, see [PRODUCT.md](PRODUCT.md).

## UI

The UI is a stack of layered cards. The user swipes through the cards. Animations give the cards visual appeal. The UI must be smooth and clean. At the end, the app shows images that the user can share on social media. The images mix the style of Spotify Wrapped and the workout cards of Hevy.

At this time, `src/App.tsx` is a placeholder. It shows the connection flow for the two accounts, the sync, a table of the cached workouts and tracks, and the top 5 genres, artists, and songs of the year.

### Client routes

The URL holds the shown view (`src/route.ts`). Thus, a page load and the Back button of the browser show the same view again.

| Path | View |
|---|---|
| `/` | The home screen, the connection steps, and the sync screen |
| `/<year>` | The first card of the deck, for example `/2026` |
| `/<year>/<card>` | One card of the deck, for example `/2026/genres`, `/2026/workout-push-day`, or `/2026/end` |
| `/<year>/share` | The share sheet, on the last card of the deck |
| `/workouts/<date>` | The workout screen with the workout of that local date, for example `/workouts/2026-12-20` |

- The next workouts on the same date get a number, for example `/workouts/2026-12-20-2`.
- An unknown card gives the first card. An unknown date gives the most recent workout with music.
- A different view adds a history entry. A different card or a different workout changes the current entry.
- The Worker serves `index.html` for each of these paths (`notFoundHandling` in `cloudflare.config.ts`).

## Development

The stack is a React and Vite SPA. A Cloudflare Worker (`worker/`, with Hono) serves the SPA through the Cloudflare Vite plugin. The configuration is in `cloudflare.config.ts`. The project uses the [`cf` CLI](https://developers.cloudflare.com/cf/), not Wrangler.

The Worker uses these Cloudflare features:

- Workflows: the sync run (`worker/sync-workflow.ts`) and the hourly maintenance run (`worker/maintenance-workflow.ts`).
- A Durable Object: the global rate gate for Hevy, Last.fm, and Deezer (`worker/upstream-gate.ts`).
- D1: the cache (`worker/db.ts`).
- Rate limiting bindings, Smart Placement, and Workers Logs and Traces.

### Requirements

- Node `^22.23` or `>=24.22`. The `cf` CLI needs this version. `nvm use` reads the version from `.nvmrc`.
- A Hevy OAuth app. Create it at https://developers.hevy.com/apps. You must have Hevy Pro to create it.
  - Scope: `modify-workout`. The app reads the workouts and adds images to a workout.
  - Redirect URIs: `http://localhost:5173/api/hevy/callback` and `https://heavyrotation.yarr.is/api/hevy/callback`. Hevy requires an exact match.
  - Before Hevy approves the app, the app works for 10 Hevy accounts only.
- A Last.fm API key. Get it at https://www.last.fm/api/account/create.
- The Workers Paid plan for the deployed Worker. The Workflow steps, the CPU limit, and the subrequest limit need it. Local development works without it.

### Run the app locally

1. Install the dependencies:
   ```sh
   npm install
   ```
2. Copy `.dev.vars.example` to `.dev.vars`.
3. In `.dev.vars`, set `HEVY_CLIENT_ID`, `HEVY_CLIENT_SECRET`, `SESSION_SECRET`, and `LASTFM_API_KEY`.
4. Start the dev server:
   ```sh
   npm run dev
   ```
5. Open http://localhost:5173.

#### Open the dev server from another device

`tailscale serve` gives the dev server an https address on your tailnet. Other devices on the tailnet can then open it.

1. Let your user change the Tailscale settings without root. Do this one time:
   ```sh
   sudo tailscale set --operator=$USER
   ```
2. Give the dev server an https address. The setting stays after a restart:
   ```sh
   tailscale serve --bg --https=443 http://127.0.0.1:5173
   ```
   The command shows the address, for example `https://<machine>.<tailnet>.ts.net`.
3. In the Hevy OAuth app, add the redirect URI `https://<machine>.<tailnet>.ts.net/api/hevy/callback`.
4. Start the dev server with `npm run dev`.
5. On the other device, open `https://<machine>.<tailnet>.ts.net`.

To remove the https address, run `tailscale serve --https=443 off`.

The proxy sends the original protocol in the `X-Forwarded-Proto` header. In development only, the Worker uses this header for the redirect URI, the cookie names, and the same-origin check. A production build does not read the header.

To generate the Worker types (`.cloudflare/types`) and do a type check, run `npm run check`.

### Deploy

1. Sign in:
   ```sh
   npx cf auth login
   ```
2. Put the production secrets in `.prod.vars`. Use the same keys as in `.dev.vars`.
3. Deploy the Worker and upload the secrets:
   ```sh
   npx cf deploy --secrets-file .prod.vars
   ```

The Worker serves https://heavyrotation.yarr.is (`domains` in `cloudflare.config.ts`). The `yarr.is` zone must be in the same Cloudflare account. The first deploy makes the DNS record and the certificate.

### Hevy authentication

The app uses Hevy OAuth only.

- The "Connect with Hevy" button opens `/api/hevy/login`. The Worker sends the user to hevy.com. Hevy sends the user back to `/api/hevy/callback`. The callback sends the user to `/`.
- The Worker exchanges the authorization code on the server. It keeps the access token and the refresh token in an encrypted (AES-GCM), HttpOnly cookie.
- The Worker refreshes the access token when the token is less than 60 seconds from expiry. The session ends 30 days after sign-in.
- If the callback fails, the Worker sends the user to `/?hevy_error=access_denied`, `state_mismatch`, or `oauth_error`.
- The sync run gets only the access token, never the refresh token. For more information, see [Security](#security).

On https, the cookie names have the `__Host-` prefix. On http (local development), the names do not have the prefix.

### Cache (D1)

The `DB` binding is a D1 database. It caches workouts with their exercises and sets, exercise bests, and scrobbles. It never holds credentials.

- The Worker makes the tables when it first uses the database (`worker/db.ts`). You do not need to apply migrations.
- For local development, the Cloudflare Vite plugin supplies a local database. No setup is necessary.
- `cf deploy` makes the remote database if it does not exist.

### Sync

The sync runs on the server as a Workflow (`SyncWorkflow`). The user can close the page during a sync. The sync continues.

1. `POST /api/sync` starts a run. Each user has a maximum of one active run. The `sync_runs` table in D1 records each run.
2. The run gets the workout events from Hevy, one page in each step. It stores the exercises and sets of each workout. The first sync starts at 2026-01-01. Each subsequent sync starts at the end of the last complete sync. If a cached workout has no exercises, the sync starts at 2026-01-01 again.
3. The run finds the 5 exercises with the most working sets in the year. For each exercise without saved bests, it gets the Hevy exercise history before 2026, one exercise in each step. It saves the heaviest weight and the highest set volume (`exercise_bests`).
4. The run gets the number of 2026 scrobbles, and samples the 3 most recent workouts.
5. If the sample has no music, the run waits up to 1 hour for the decision of the user (`POST /api/sync/continue`).
6. The run gets the scrobbles of the workouts in rounds. It puts workouts that are near in time into one Last.fm request (`worker/scrobble-plan.ts`). It stores only the scrobbles in workout windows.
7. After each round, the run uses the scrobble density that it saw to plan smaller ranges where necessary.
8. The run does two phases at the same time, because they use different rate gates:
   - The genres phase gets the Last.fm top tags of each artist in the scrobbles that has no tags (see [Genres](#genres)).
   - The art phase gets the Deezer album art for the scrobbles that have no Last.fm album art (see [Album art](#album-art)).

More information:

- If the Hevy access token expires during the run, the run stops the Hevy phase. It then gets the scrobbles of the cached workouts and sets `hevyIncomplete`.
- A run stops with the code `too_many_calls` after 2,000 Last.fm calls for scrobbles.
- The genres phase stops after 1,000 `artist.getTopTags` calls. An error in the genres phase does not stop the run. The next sync gets the missing tags.
- The art phase stops after 500 Deezer calls. An error in the art phase does not stop the run. The next sync gets the missing album art.
- The UI shows the two phases as one step. The progress is the sum of the artists and the Deezer searches. The UI does not show the Deezer waits.
- `GET /api/sync/events` sends the progress as server-sent events. Each event is a `SyncSnapshot` (`worker/types.ts`). `worker/sync-events.ts` makes the snapshots from the Workflow events.
- The Worker sends only snapshots to the browser, never the raw Workflow events.
- Cloudflare starts a maximum of 8 sync runs at the same time. The other runs wait in a queue, and the UI shows the position of the user in the queue.

The `MaintenanceWorkflow` runs at 17 minutes after each hour:

- It gets the scrobbles again for workouts that ended 1 to 48 hours ago, if the last fetch was less than 1 hour after the workout ended. This adds scrobbles that Last.fm received late.
- It gets the top tags of a maximum of 40 artists that have no tags.
- It does a maximum of 40 Deezer searches for scrobbles that have no Last.fm album art and no Deezer search result. The tags and the searches run at the same time.
- At 03:00 UTC, it deletes scrobbles that no workout uses, and artist tags and failed Deezer searches that no scrobble uses. It also deletes Last.fm profiles and sync runs that are older than 30 days.
- At 03:00 UTC, it also marks active runs that are older than 6 hours as `failed`.

### Sync for the workout images

A run with the `recent` scope gets the data for the workout images (`POST /api/sync` with `{ "scope": "recent" }`).

- It gets one Hevy page of workouts (`GET /v1/workouts`, a maximum of 10 workouts). Page 1 has the most recent workouts.
- It does not change the start time of the next year sync.
- It does not get the exercise bests, and it does not ask the fit question.
- It gets the scrobbles, the tags, and the album art as a year run does.

### Genres

Each artist has one genre. The Worker uses the method of the beets `lastgenre` plugin with its default settings (`worker/genres/`):

1. The Worker gets the top tags of the artist (`artist.getTopTags`). It keeps the tags with a weight of 10 or more.
2. It changes each tag to its standard spelling with the beets aliases (`aliases.ts`).
3. The genre is the first tag that is in the beets genre list (`genres.txt`). The Worker writes it in title case.

- The `artist_tags` table keeps the tags of each artist for 90 days. All users share the tags.
- The Worker makes the genre from the tags when it reads the data. Thus, a new `genres.txt` applies without new Last.fm calls.
- The beets MIT license applies to `genres.txt` and `aliases.ts`. See `worker/genres/NOTICE.md`.

### Album art

Last.fm has no album art for some scrobbles. For these scrobbles, the Worker uses the album art from the public Deezer API (`worker/deezer.ts`). The Deezer API needs no key.

1. If the scrobble has an album name, the Worker searches Deezer albums with the artist name and the album name (`search/album`).
2. If the scrobble has no album name, or the album search finds no match, the Worker searches Deezer tracks with the artist name and the track name (`search/track`).
3. The Worker compares the names of each result with the names of the scrobble. The comparison ignores case, accents, punctuation, and edition suffixes such as "(Deluxe Edition)". A track also matches on its short title, without a version such as "(Remix)".
4. The Worker keeps the 1000×1000 cover of the first result that matches. For a track, this is the cover of its album. The URL must be on the Deezer image host.

- The `deezer_art` table keeps the result of each search for all users. Thus, no user does the same search again.
- A found cover does not expire, because the Deezer image URLs do not change. The daily cleanup does not delete found covers.
- A failed search gets a new try after 30 days, because Deezer adds new releases.
- The order of the album art is: Last.fm, then the Deezer album search, then the Deezer track search.

### Analytics

`worker/analytics/` holds the calculations of the Wrapped. The functions are pure: they use the cached workouts from `readWorkouts`, not D1.

- A play is one scrobble during a workout. A scrobble in two workouts with overlapping windows counts one time.
- The top lists use the number of plays. Last.fm does not give the length of a track.
- With the same number of plays, the entry with the most recent play is first.
- The genre list does not count plays of artists that have no genre.
- A workout type is all workouts with the same title. The comparison ignores case and spaces at the start and the end.
- The list of workout types (`by-workout.ts`) shows the type with the most workouts first.
- The genre trend (`trends.ts`) counts the plays of each genre in each week or month. Weeks start on Monday. All buckets use UTC.
- The PRs (`records.ts`) also use the cached exercises and the bests before the year (`readExerciseData`). The rules are:
  - Only the 5 exercises with the most working sets in the year can have PRs. Warm-up sets do not count.
  - A heaviest PR is a working set with more weight than all earlier sets of the exercise. A set volume PR is a working set with more weight × reps than all earlier sets.
  - The first bar to beat is the best set before the year. An exercise with no sets before the year starts with its first set of the year.
  - A PR counts only if its workout has music. Each list has the largest gain of each exercise, the largest gain first, and a maximum of 3 PRs.
  - The song of a PR is the artist with the most plays in the workout, and the song of that artist with the most plays.
  - Hevy does not record the time of each set. Thus, a tie goes to the song that was playing at the estimated time of the exercise. A tie occurs, for example, when each artist plays one time.
  - The estimated time is the middle of the sets of the exercise. Each set of the workout gets the same part of the workout window (`exerciseTime`).
  - If the play of the song has no album art, the PR uses the album art of another play of the same song.

### Share images

The Worker renders the share images (`worker/share/`). Satori lays out each template as SVG, and resvg changes the SVG to a PNG. Both run as WebAssembly in the Worker (`@cf-wasm/satori` and `@cf-wasm/resvg`).

- There are seven cards: `year`, `genres`, `song`, `artist`, `workout`, `record`, and `records`. Each card has a `story` layout (1080×1920) and a `square` layout (1080×1080).
- The `record` card shows one PR: the lift, the album art of its song, the value with the gain, and the song. A set volume PR also shows its set, for example "Set 130 lb × 12". The `records` card shows the list of PRs of one kind. The images show the weights in lb.
- The dates on the PR cards use the time zone of the browser (the `tz` query).
- Each image shows "HEAVY ROTATION {year}" and the Hevy username at the top, and the address of the app (`SITE_HOST` in `worker/share/options.ts`) at the bottom.
- Instagram and TikTok draw their controls over the top and the bottom of a story. Thus, the story layout keeps its content 260px away from those edges.
- The palettes are in `worker/share/palettes.ts`. Each palette sets the ground, the text, and the five plate colors. The app shows the same list as swatches.
- The song card and the record card get the album art of the song (from Last.fm or Deezer) and put it in the hub. If the art does not load in 4 seconds, the hub shows the play count.
- Satori cannot use variable fonts. Thus, `worker/share/fonts/` holds static Archivo fonts as `.bin` files, which the Worker bundles as binary data.
- Satori does not put text on a curve or make text smaller to fit. Thus, `worker/share/metrics.ts` holds the width of each character. The templates use it to fit the headings and to put each rim letter on the circle.

To make the fonts and `metrics.ts` again after a change to `public/fonts`, run `scripts/share-fonts.py`. The script gives the steps at the top of the file.

### Workout images

The workout images show the music of one workout. The user picks a cached workout of the year. The user can save each image, or add it to the workout in Hevy.

- Each image is a square PNG (1080 × 1080). `worker/analytics/session.ts` calculates the data, and `worker/share/session-templates.ts` has the layouts.
- The cards are:
  - `session`: a plate stack with one plate for each genre, the top genre, the top artist, and the number of songs and artists. The `feed` layout adds the minutes and the number of sets.
  - `lineup`: the artists as a poster. An artist with the most plays, and 2 or more plays, is the headliner.
  - `setlist`: the songs in play order, with a maximum of 16 rows.
  - `covers`: a wall of the album art, with a maximum of 12 covers. A song without album art has no cover. A workout has this card only if a song has album art.
  - `repeat`: the song with the most plays. A workout has this card only if a song has 2 or more plays.
- Each image has one of two layouts (`SESSION_LAYOUTS` in `worker/share/options.ts`). The user picks the layout with the "Optimize for" control, and the browser keeps the choice.
  - `feed` (the default) is for the Hevy feed. The top line has "HEAVY ROTATION", the workout title, and the date. The bottom line has the address of the app (`SITE_HOST`) and the Hevy username. The cards also show the duration of the workout, and the setlist has a heading.
  - `share` is for the share screen of Hevy. On that screen, Hevy writes the duration, the volume, and the records on the top of the image, and puts its logo and the username in the bottom corners. Thus this layout does not show the workout title, the date, the duration, or the username. The top 200px of the image is empty, and the content starts below it. The address of the app is a small line at the bottom left, below the logo of Hevy, so a long username does not cover it.
- The images use only data of the full workout. Hevy does not record the time of a set, so no image connects a song to an exercise.
- The images use the palettes of the share images.
- The Archivo fonts have Latin characters only. For other characters, the Worker gets a Noto font from Google Fonts (`worker/share/fallback-fonts.ts`). The share images use the same fonts.

### Rate limits

The `UpstreamGate` Durable Object (`worker/upstream-gate.ts`) controls all calls to Hevy, Last.fm, and Deezer, for all users and all locations:

| API | Rate | Burst |
| --- | --- | --- |
| Hevy | 3 calls a second | 10 calls |
| Last.fm | 4 calls a second | 8 calls |
| Deezer | 5 calls a second | 10 calls |

- If the next free slot is less than 10 seconds away, the caller waits for it. Otherwise, the sync step sleeps until the slot.
- If an API sends a rate limit response, the gate stops all calls to that API. The pause is 60 seconds for Hevy, and 30 seconds for Last.fm and Deezer. The pause doubles for each subsequent rate limit response, to a maximum of 300 seconds.
- The Workflow tries a step again after a temporary error of an API: a 5xx status, Last.fm error 8, 11, or 16, a timeout, or a network error. It tries 3 more times, with a delay of 5 seconds that doubles each time.
- The UI shows each wait as a countdown.

The rate limiting bindings (`cloudflare.config.ts`, `worker/limits.ts`) limit the API routes:

| Binding | Key | Limit |
| --- | --- | --- |
| `RL_ANON` | IP address | 20 requests a minute, on routes that call an upstream API without a verified identity |
| `RL_USER` | Hevy user ID | 40 requests a minute, on the sync and data routes |

- Each Cloudflare location counts separately, and the counts are approximate.
- A rate limit response has the status 429, a `Retry-After` header, and `retryAfter` and `scope` in the error body.
- A temporary error of an upstream API on an API route gives the status 503 and the code `upstream_unavailable`, with `Retry-After`.
- The `withWait` function in `src/api.ts` waits for `retryAfter` after `rate_limited` or `upstream_unavailable`, then sends the request again.

### Security

- Each request that is not a GET must come from the same origin. Request bodies have a maximum size of 1 KB.
- API responses have `Cache-Control: no-store` and the Hono secure headers. An image response has `private, max-age=300`, so only the browser of the user keeps it. `public/_headers` sets the CSP and other headers for the SPA.
- All SQL uses prepared statements. The cache stores only data that the Worker got from Hevy or Last.fm.
- D1 holds no credentials. The refresh token is only in the encrypted cookie.
- The Worker gives each sync run the Hevy access token, encrypted with AES-GCM and bound to the run ID. Before a run starts, the Worker refreshes the token if less than 45 minutes remain. The token expires 1 hour after the refresh.
- Cloudflare keeps the state of a sync run, with the encrypted token, for 1 day. When the user disconnects Hevy, the Worker deletes the runs of the user.
- Workers Logs and Traces remove the query strings of URLs (`redactQueryString`). The Last.fm API key is a query parameter.
- The Worker never logs tokens, cookies, or response bodies of Hevy or Last.fm.

### API (Worker, `/api/*`)

| Route | Description |
| --- | --- |
| `GET /api/hevy/login` | Starts OAuth. Sets a state cookie, then sends the user to Hevy. |
| `GET /api/hevy/callback` | The OAuth redirect URI. |
| `POST /api/hevy/logout` | Deletes the sync runs, the cached data of the user, and the session cookie. |
| `GET /api/hevy/me` | Returns `{ username, profilePic }`, or 401 `not_connected`. |
| `POST /api/lastfm/connect` | Body `{ username }`. Checks the Last.fm user, then sets the `lastfm_user` cookie. Returns `{ username }`. |
| `GET /api/lastfm/me` | Returns `{ username }` from the cookie, or 401 `not_connected`. |
| `POST /api/lastfm/logout` | Deletes the `lastfm_user` cookie. |
| `GET /api/sync` | Returns `{ run, yearReady }`. `run` is the last sync run of the user, or `null`. A run has a `scope` (`year` or `recent`). A queued run has `position`, the number of runs before it in the queue. `yearReady` is true if the cache has all workouts of the year. |
| `POST /api/sync` | Body `{ scope, older }`, both optional. `scope` is `year` (default) or `recent`. With `recent`, `older: true` gets the Hevy page of workouts after the cached workouts. Starts a sync run and returns `{ run, yearReady }`. If the user has an active run, or a run of the same scope that ended less than 2 minutes ago, it returns that run. |
| `GET /api/sync/events` | Server-sent events. Each event is a `SyncSnapshot` of the last run of the user. The stream ends when the run ends. |
| `POST /api/sync/continue` | Body `{ continue }`. Gives the decision of the user when the sample has no music. |
| `POST /api/sync/cancel` | Stops the active run of the user. |
| `GET /api/workouts` | Returns the cached workouts of the user, with the tracks of each workout. |
| `GET /api/stats` | Returns the totals and the top 5 genres, artists, and songs of the cached workouts (`StatsResponse`). |
| `GET /api/stats/workouts` | Returns the top 5 artists of each workout type, with the most frequent type first (`WorkoutArtistsResponse`). |
| `GET /api/stats/prs` | Returns up to 3 heaviest PRs and up to 3 volume PRs, with the song of each PR (`PersonalRecordsResponse`). Weights are in kg. |
| `GET /api/trends/genres` | Query `bucket` (`week` or `month`, default `month`), `top` (1 to 10, default 5), and `genres` (1 to 10 names, separated by commas). Returns the plays of each genre in each bucket (`GenreTrendResponse`). |
| `GET /api/sessions` | Returns the cached workouts of the year for the workout images, from newest to oldest (`SessionsResponse`). Each workout has `cards`, the images that it has. `hevyMedia` is the number of images and videos of the workout in Hevy, or `null`. `hevySent` has the cards that the app added to the workout in Hevy. `canLoadOlder` is true if Hevy can have older workouts of the year. |
| `GET /api/sessions/:id` | Returns the music of one workout as text, for the descriptions of its images (`SessionDetail`). |
| `GET /api/sessions/:id/hevy` | Gets the number of images and videos of the workout from Hevy (`GET /v1/workouts/{workoutId}`), and saves it in the cache. Returns `{ media, maxMedia, sent }` (`SessionHevyStateResponse`). `sent` has the cards that the app added. If the workout has no images in Hevy, the Worker deletes the cards of the workout from `hevy_images`. The client calls this route for a workout that has images, when the user selects it and when the user comes back to the page. |
| `POST /api/sessions/:id/:card/hevy` | Renders the image of the GET route with the same parameters, and adds it to the workout in Hevy (`POST /v1/workouts/{workoutId}/images`). Returns 201 and `{ media, maxMedia }`: the number of images and videos of the workout, and the maximum (3). The Worker saves this number and the card in the cache (`hevy_images`). Returns 409 if the workout is full, and 403 if the Hevy token does not have the `modify-workout` scope. The client must not send the request again after a 502 response, because Hevy can have the image. |
| `GET /api/sessions/:id/:card` | `id` is a Hevy workout ID. `card` is `session`, `lineup`, `setlist`, `repeat`, or `covers`. Query `palette` (a palette ID, default `concrete`), `layout` (`feed` or `share`, default `feed`), and `tz` (an IANA time zone for the date of the `feed` layout, default `UTC`). Returns a square PNG (1080 × 1080). Returns 404 if the workout has no data for the card. |
| `GET /api/share/:card` | `card` is `year`, `genres`, `song`, `artist`, `workout`, `record`, or `records`. Query `format` (`story` or `square`, default `story`), `palette` (a palette ID, default `concrete`), and for `workout` the `workout` index in `/api/stats/workouts` (default 0). For `record` and `records`: `kind` (`heaviest` or `volume`, default `heaviest`) and `tz` (an IANA time zone, default `UTC`). For `record`: `pr`, the index in the list (0 to 2, default 0). Returns a PNG. Returns 404 if the card has no data. |

Each error response has the body `{ error: { code, message } }`. The shared types are in `worker/types.ts`. The browser client is in `src/api.ts`.

## License

Heavy Rotation uses the MIT license. See [LICENSE](LICENSE). The genre data from beets also uses the MIT license. See `worker/genres/NOTICE.md`.
