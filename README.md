# Heavy Rotation

Heavy Rotation shows the music that you listened to during your Hevy workouts, in the style of Spotify Wrapped. Use it at https://heavyrotation.yarr.is.

Heavy Rotation is unofficial. It has no affiliation with Hevy, Last.fm, or Spotify.

<p align="center">
  <img src="docs/screenshots/deck-genres.png" width="190" alt="The genres card: a stack of plates, with one plate for each of the top 5 genres">
  &nbsp;
  <img src="docs/screenshots/deck-trend.png" width="190" alt="The trend card: the genres of each month of the year">
  &nbsp;
  <img src="docs/screenshots/deck-pr.png" width="190" alt="The PR card: a 225 lb bench press with the song of that workout">
  &nbsp;
  <img src="docs/screenshots/deck-workout-type.png" width="190" alt="The workout type card: the top artists of the Push workouts">
</p>

## Features

- A review of the music of your workouts in one year: top songs, artists, and genres, and how your genres change during the year.
- The top artists of each workout type, for example your leg day.
- PR cards: your heaviest lifts of the year, with the music of those workouts.
- Images to share, as a story or a square, in different color palettes.
- Images of the music of one workout. You can save them, or add them to the workout in Hevy.

## What you need

- A Hevy account, free or Pro.
- A Last.fm account that scrobbles the music that you listen to.

## Use the app

1. Open https://heavyrotation.yarr.is.
2. Select **Connect with Hevy**, and sign in on hevy.com.
3. Enter your Last.fm username.
4. Select **Load my 2026**. The sync continues if you close the page.
5. Swipe through the cards.
6. On the last card, select **Share my year**.
7. Pick a card, a size, and the colors. Then select **Share image** or **Save image**.

<p align="center">
  <img src="docs/screenshots/share-sheet.png" width="240" alt="The share screen, with a preview of the image and the list of cards">
</p>

## Make images of one workout

1. On the home screen, select **My last workout**.
2. Pick a workout.
3. Set **Optimize for** to **Feed** or **Sharing**. **Feed** is for the Hevy feed. **Sharing** is for the share screen of Hevy.
4. Select **Save** or **Add to Hevy** on an image. To save all images, select **Save all images**.

<p align="center">
  <img src="docs/screenshots/workout-picker.png" width="240" alt="The workout screen: the list of workouts, the colors, and the Optimize for control">
  &nbsp;
  <img src="docs/screenshots/workout-images.png" width="240" alt="The images of one workout: the artist lineup and the setlist">
</p>

Hevy keeps a maximum of 3 images and videos for one workout.

## Good to know

- Only music during a workout counts. A song counts if its Last.fm scrobble is between the start and the end of a workout.
- Last.fm can receive a scrobble late. The app adds late scrobbles during the 48 hours after a workout.
- When many people use the app, the sync shows a wait or your position in a queue. The sync continues automatically.
- To get new workouts, select **Sync again** on the last card.
- **Disconnect** on the last card deletes your cached workouts from the app.

## Run a copy

This section is for a person who runs the app on their computer.

### Requirements

- Node `^22.23` or `>=24.22`. The `cf` CLI needs this version. `nvm use` reads the version from `.nvmrc`.
- A Hevy OAuth app. Create it at https://developers.hevy.com/apps. You must have Hevy Pro to create it.
  - Scope: `modify-workout`. The app reads the workouts and adds images to a workout.
  - Redirect URIs: `http://localhost:5173/api/hevy/callback` and `https://heavyrotation.yarr.is/api/hevy/callback`. Hevy requires an exact match.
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

To do a type check, run `npm run check`. To find lint errors, run `npm run lint`.

### Open the dev server from another device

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

### Deploy

To deploy the app and to monitor it in production, see [OPERATIONS.md](OPERATIONS.md).

## More documentation

- [PRODUCT.md](PRODUCT.md): the product requirements.
- [DESIGN.md](DESIGN.md): the visual design.
- [ARCHITECTURE.md](ARCHITECTURE.md): how the app works, and the API.
- [OPERATIONS.md](OPERATIONS.md): how to deploy the app, and how to find problems in the Cloudflare dashboard.

> [!NOTE]
> Heavy Rotation was developed using generative AI. Architecture, UX, etc. were decided by myself.
