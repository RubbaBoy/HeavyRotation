# Heavy Rotation

Heavy Rotation is a web app on Cloudflare Workers. A user connects a Hevy account and a Last.fm account. The app then shows a review of the music that the user listened to during workouts, in the style of Spotify Wrapped. The review shows top songs, artists, genres, and trends.

Heavy Rotation is unofficial. It has no affiliation with Hevy, Last.fm, or Spotify.

For the product requirements, see [PRODUCT.md](PRODUCT.md).

## UI

The UI is a stack of layered cards. The user swipes through the cards. Animations give the cards visual appeal. The UI must be smooth and clean. At the end, the app shows images that the user can share on social media. The images mix the style of Spotify Wrapped and the workout cards of Hevy.

At this time, `src/App.tsx` is a placeholder. It shows only the connection flow for the two accounts.

## Development

The stack is a React and Vite SPA. A Cloudflare Worker (`worker/`, with Hono) serves the SPA through the Cloudflare Vite plugin. The configuration is in `cloudflare.config.ts`. The project uses the [`cf` CLI](https://developers.cloudflare.com/cf/), not Wrangler.

### Requirements

- Node `^22.23` or `>=24.22`. The `cf` CLI needs this version. `nvm use` reads the version from `.nvmrc`.
- A Hevy OAuth app. Create it at https://developers.hevy.com/apps. You must have Hevy Pro to create it.
  - Scope: `read-workout`.
  - Redirect URIs: `http://localhost:5173/api/hevy/callback` and `https://<your-domain>/api/hevy/callback`. Hevy requires an exact match.
  - Before Hevy approves the app, the app works for 10 Hevy accounts only.
- A Last.fm API key. Get it at https://www.last.fm/api/account/create.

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

### Hevy authentication

1. **OAuth (primary method)**
   - The "Connect with Hevy" button opens `/api/hevy/login`. The Worker sends the user to hevy.com. Hevy sends the user back to `/api/hevy/callback`. The callback sends the user to `/`.
   - The Worker exchanges the authorization code on the server. It keeps only the access token, in an encrypted (AES-GCM), HttpOnly cookie. The token is valid for 1 hour.
   - The Worker discards the refresh token. It keeps no credentials in server storage.
   - If the callback fails, the Worker sends the user to `/?hevy_error=access_denied`, `state_mismatch`, or `oauth_error`.
2. **Personal API key (fallback method, Hevy Pro only)**
   - The frontend sends the key in the `X-Hevy-Api-Key` header with each request. It keeps the key in `sessionStorage`.
   - The server does not keep the key.

### API (Worker, `/api/*`)

| Route | Description |
| --- | --- |
| `GET /api/hevy/login` | Starts OAuth. Sets a state cookie, then sends the user to Hevy. |
| `GET /api/hevy/callback` | The OAuth redirect URI. |
| `POST /api/hevy/logout` | Deletes the session cookie. |
| `GET /api/hevy/me` | Uses the session cookie or the `X-Hevy-Api-Key` header. Returns `{ username, profilePic, authMethod }`, or 401 `not_connected`. |
| `GET /api/lastfm/user/:username` | Returns a summary of a public Last.fm profile. |

Each error response has the body `{ error: { code, message } }`. The shared types are in `worker/types.ts`. The browser client is in `src/api.ts`.
