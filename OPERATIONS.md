# Operations

This document tells how to deploy Heavy Rotation and how to monitor it in production. For local setup, see [README.md](README.md). For how the app works, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Deploy

Requirements:

- The requirements for local development (see [README.md](README.md#requirements)).
- The Workers Paid plan. The Workflow steps, the CPU limit, and the subrequest limit need it.
- A domain whose zone is in the same Cloudflare account.

For a copy of the app, do these steps one time before the first deploy:

1. In `cloudflare.config.ts`, set `domains` to your domain.
2. In `worker/share/options.ts`, set `SITE_HOST` to the same domain. The share images show it.
3. In the Hevy OAuth app, add the redirect URI `https://<your domain>/api/hevy/callback`.

To deploy:

1. Sign in:
   ```sh
   npx cf auth login
   ```
2. Put the production secrets in `.prod.vars`. Use the same keys as in `.dev.vars`.
3. Deploy the Worker and upload the secrets:
   ```sh
   npx cf deploy --secrets-file .prod.vars
   ```

The first deploy makes the DNS record, the certificate, and the D1 database.

## Before launch

- Get the approval of Hevy for the OAuth app. Before the approval, the app works for 10 Hevy accounts only.
- Publish a privacy notice. The Hevy developer terms require it. Include the diagnostic data (see [Privacy rules](#privacy-rules)).

## Monitor

This section tells how to find slow syncs and errors in the Cloudflare dashboard. It lists the data that the Worker records, and the rules for that data.

### Data that Cloudflare records

`cloudflare.config.ts` turns on Workers Logs, Traces, and Issues for all requests. This data needs no code in the Worker:

- For each invocation: the path, the status, the wall time, and the CPU time.
- For each trace: one span for each call to Hevy, Last.fm, Deezer, and D1.
- For each exception: one issue that groups the same failures.

### Log events

The Worker adds log events with `logEvent` in `worker/telemetry.ts`. Each event is one object with an `event` name and flat fields.

| Event | When | Fields |
| --- | --- | --- |
| `sync_run` | A sync run ends as done, stopped, or failed. The `finish` step writes it. | See [The fields of `sync_run`](#the-fields-of-sync_run). |
| `sync_cancel` | The user cancels a run. A cancelled run writes no `sync_run` event. | `user`, `scope`, `afterMs` |
| `api_error` | An API route returns an error. The codes `not_connected` and `session_expired` write no event. | `method`, `route`, `status`, `code`, `scope`, `user` |
| `upstream_error` | A call to Hevy, Last.fm, or Deezer fails. | `api`, `kind`, `status`, `lastfmError`, `deezerError` |
| `upstream_cooldown` | An upstream API sends a rate limit, and its gate starts a cooldown. | `api`, `cooldownS` |
| `hevy_oauth_failed` | The Hevy token exchange fails. | `code` |
| `hevy_refresh_failed` | The Hevy token refresh fails. | `code` |
| `sync_start_failed` | Cloudflare does not start a sync run. | `scope` |
| `sync_runs_delete_failed` | Cloudflare does not delete the sync runs of a user. | None |

- `route` is the route pattern, for example `/api/sessions/:id`. It holds no workout ID.
- `kind` is `timeout`, `network`, `http`, or `api_error`.
- These events have the level `error`: a `sync_run` of a failed run, an `api_error` with a status of 500 or more, and the four events with `failed` in the name.
- The other `api_error` events, `upstream_error`, and `upstream_cooldown` have the level `warn`.
- A successful API request writes no event.

### The fields of `sync_run`

| Group | Field | Description |
| --- | --- | --- |
| Identity | `user` | The user key (see [Privacy rules](#privacy-rules)). |
| | `scope` | `year` or `recent`. |
| | `firstSync` | True if the run asks Hevy for all workouts of the year. |
| Result | `status` | `done`, `stopped`, or `failed`. |
| | `errorCode` | The error code of a failed run. |
| | `fit` | The result of the Last.fm check. |
| | `hevyIncomplete` | True if the Hevy token expired during the run. |
| | `genresStopped`, `artStopped` | True if the phase stopped before its end. |
| Times (ms) | `totalMs` | From the creation of the run to its end. |
| | `queueMs` | The wait for a place in the concurrency limit. |
| | `fitWaitMs` | The wait for the answer to the fit question. |
| | `workoutsMs` | The Hevy phase. |
| | `checkMs` | The Last.fm check, without `fitWaitMs`. |
| | `musicMs` | The scrobbles phase. |
| | `extrasMs` | The genres phase and the art phase. |
| Gate waits | `hevyWaitMs`, `lastfmWaitMs`, `deezerWaitMs` | The sum of the sleeps for each upstream gate. |
| | `gateWaits` | The number of sleeps. |
| Size | `hevyPages` | The number of Hevy pages. |
| | `workoutsToFetch` | The workouts without scrobbles in the first plan. |
| | `lastfmCalls`, `tagCalls`, `artCalls` | The number of calls for scrobbles, artist tags, and album art. |

- The phase times include the sleeps for the gates.
- Steps that run at the same time can sleep at the same time. Thus, a sum of sleeps can be more than the phase time.
- A phase that did not start has no time.

### Trace spans

The image routes add three spans to their traces:

| Span | Work |
| --- | --- |
| `share.satori` | Satori lays out the template as SVG. |
| `share.resvg` | resvg changes the SVG to a PNG. |
| `share.art` | The Worker gets one album art image. |

### Privacy rules

- An event holds only numbers, status codes, error codes, and the user key.
- The user key is 12 hexadecimal characters of an HMAC of the Hevy user ID, with `SESSION_SECRET` as the key. The same user always has the same key.
- The Worker never logs tokens, cookies, usernames, workout titles, track names, or response bodies of Hevy, Last.fm, or Deezer.
- An event never holds a run ID, because a run ID contains the Hevy user ID.
- Workers Logs and Traces remove the query strings of URLs (`redactQueryString`). The Last.fm API key is a query parameter.
- Workers Logs keeps the events for 7 days.

### See the data in the Cloudflare dashboard

1. Go to **Workers & Pages**.
2. Select `heavy-rotation`.
3. Select **Observability**.
4. Filter the events, for example `event = "sync_run"`.
5. Add a visualization from the table below.
6. To see the events of one user, add `user = "<user key>"` to the filter.
7. Save the query.

| Question | Filter | Visualization |
| --- | --- | --- |
| How long does a user wait? | `event = "sync_run"` | P50, P90, and P99 of `totalMs`, grouped by `scope` or `firstSync` |
| Which phase is slow? | `event = "sync_run"` | The average of `queueMs`, `workoutsMs`, `checkMs`, `musicMs`, and `extrasMs` |
| What is the cost of the upstream rate limits? | `event = "sync_run"` | The sum of `lastfmWaitMs` and `hevyWaitMs` |
| How many runs fail, and why? | `event = "sync_run"` | The count, grouped by `status` and `errorCode` |
| When do users stop a sync? | `event = "sync_cancel"` | P50 of `afterMs` |
| Which routes fail? | `event = "api_error"` | The count, grouped by `route` and `code` |
| Which upstream API fails? | `event = "upstream_error"` | The count, grouped by `api` and `kind` |

### Other pages of the dashboard

- The **Traces** tab shows a waterfall for each request and each Workflow step.
- **Workflows** > `heavy-rotation-sync` shows each run with its steps, retries, sleeps, and errors.
- **Issues** groups the exceptions of the Worker.
- The **Metrics** tab shows the CPU time, the cold starts, and the errors of each version.

### Add an event

1. Call `logEvent` with an event name and flat fields.
2. Obey the [Privacy rules](#privacy-rules).
3. Add the event to the table in this document.

Caution: a Workflow runs its code again after each sleep. Take each value of `sync_run` from a step output, not from `Date.now()` outside a step.
