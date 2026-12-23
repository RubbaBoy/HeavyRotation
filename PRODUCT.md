# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: a React and Vite SPA. A Cloudflare Worker serves the SPA through the Cloudflare Vite plugin. The same Worker does Hevy OAuth, calls the Hevy, Last.fm, and Deezer APIs, and renders the share images.

The Worker runs on the Workers Paid plan. A Cloudflare Workflow does the sync on the server, so the user can close the page during a sync. A Durable Object controls the rate of all calls to Hevy, Last.fm, and Deezer.

The core experience is a layered deck of cards that the user moves with gestures. React has the most complete gesture and animation libraries for this, for example Motion. Satori on Workers renders the share images on the server from templates. Cloudflare D1 caches the workouts, the scrobbles, and the computed Wrapped results.

## Users

The users are Hevy users who listen to music when they train and who scrobble to Last.fm. They use the app at the end of the year. They want a personal review of their workout music, and an image to share. They also use the app after a workout, to get images of the music of that workout for their Hevy post.

Heavy Rotation is public and unofficial. Each user must have:

- A Hevy account (free or Pro), connected through Hevy OAuth.
- A Last.fm account with a scrobble history.

## Product Purpose

Hevy records workouts. Last.fm records listening. Neither service knows the music that a user listened to during training. Heavy Rotation joins the two data sets:

1. It gets the workouts of the user for one calendar year.
2. It finds each Last.fm scrobble that has a timestamp in the start–end window of a workout.
3. It shows the result as a story of cards that the user swipes, in the style of Spotify Wrapped. The cards show top songs, artists, genres, trends, and how the music relates to the training. For example, the PR cards show the heaviest sets and the sets with the most set volume (weight × reps) of the year, and the music of each PR workout. The user taps a PR to show it as the main PR of the card.
4. It ends with images that the user can share.

This document calls the result a "Wrapped".

Heavy Rotation also makes images of one workout. The user picks a workout of the year, most often the last workout, and gets 3 to 5 square images of the music of that workout. The user saves the images, or adds an image to the workout in Hevy. The app asks the user to confirm each image before it posts the image. Hevy keeps a maximum of 3 images and videos for one workout. The app shows which images the workout has from the app, and it does not offer the button for a full workout. The user can remove an image in Hevy, so the app asks Hevy for the number of images when the user selects the workout or comes back to the app. For this, the app gets only the most recent workouts, so the user does not need a full Wrapped.

Success: a user goes from the landing page to a complete Wrapped with little effort, enjoys the cards, and shares at least one image.

## Positioning

Heavy Rotation is the only Wrapped for gym time. It reports only the music *during workouts*, not all listening. It connects the music to real training data from Hevy: sessions, duration, volume, and exercises. Spotify Wrapped cannot see workouts. Hevy cannot see music.

## Operating Context

- Most users use a phone and a mobile browser. They often open the app from a social link, or after they see a share from another person.
- Setup:
  1. The user taps **Connect with Hevy**, signs in on hevy.com, and comes back to the app.
  2. The user enters a **Last.fm username**.
  3. The user starts the fetch. The fetch runs on the server and continues if the user closes the page. First, the app does a Last.fm check:
     - If the Last.fm account has no scrobbles in the year, the app tells the user and stops.
     - If the most recent workouts have no scrobbles, the app tells the user. The user can continue or stop.
- Users post the output to Instagram and TikTok stories, feed posts, X, and group chats.
- Use is seasonal. Most use occurs in December and January, at the time of Spotify Wrapped.

## Capabilities and Constraints

- **Hevy:** the public API (`api.hevyapp.com`). Each workout has a start time, an end time, exercises, and sets.
  - **OAuth:** an OAuth app at developers.hevy.com/apps, with a client ID, a client secret, and the `modify-workout` scope. This scope lets the app read the workouts and add an image to a workout. The app uses OAuth only.
    - Users of an *approved* integration do not need Hevy Pro.
    - Before Hevy approves the app, the app works for 10 accounts only. Hevy approval is necessary before launch.
    - An access token is valid for 1 hour. Each refresh token is single-use.
  - **Rate limit:** 1,000 requests in 5 minutes for each IP address. All users share this limit, because all calls come from the Worker. One request gets a maximum of 10 workouts. Thus, cached results are important at peak use.
  - **Developer terms:**
    - Before a user connects, tell the user the purpose and the permissions.
    - Publish a privacy notice.
    - Ask only for the necessary scopes.
    - Keep secrets out of client code and out of logs.
    - Do not imply that Hevy endorses the app.
- **Music:** the listening history comes from Last.fm only. The recent-tracks history has pages, and each scrobble has a timestamp. "Now playing" entries have no timestamp, so the app ignores them. Last.fm does not supply genres directly. The app gives one genre to each artist from the Last.fm top tags of the artist. It uses the method and the genre list of the beets `lastgenre` plugin with its default settings. For example, Knocked Loose is "Metalcore" and MARiMARi is "J-Pop".
  - **Album art:** the app uses the Last.fm album art. When Last.fm has no album art for a scrobble, the app gets the album art from the public Deezer API. It searches the album first. It searches the track if the scrobble has no album name, or if the album search finds nothing.
- **Matching:** a scrobble counts for a workout if its timestamp is in the start–end window of the workout. A window is a maximum of 4 hours long.
- **Time window:** one calendar year.
- **Data handling:** the Worker uses Hevy credentials to get data. It does not keep credentials beyond one sync run.
  - The OAuth access token and the refresh token are in an encrypted, HttpOnly session cookie. The session ends 30 days after sign-in.
  - The Worker gives each sync run only the access token, encrypted and bound to that run. The token is valid for 1 hour.
  - Cloudflare keeps the state of a sync run, with the encrypted token, for a maximum of 1 day. When a user disconnects Hevy, the Worker deletes the sync runs of that user.
  - D1 holds no credentials. The refresh token is only in the cookie.
  - D1 keeps the start time of each sync run with the Hevy user ID for a maximum of 2 days, for the daily limit of sync runs. These rows stay when a user disconnects Hevy.
  - The Last.fm username is in an HttpOnly cookie.
  - Cloudflare D1 caches only the necessary data. For each workout, it keeps the ID, the title, the times, and the exercises with the type, weight, and reps of each set. For each of the 5 exercises with the most sets, it keeps the best weight and the best set volume before the year. For each scrobble, it keeps the time, the artist, the track, the album, and the URL of the album art. For each artist, it keeps the Last.fm top tags, for all users. For each album or track without Last.fm album art, it keeps the result of the Deezer search, for all users. It also caches the computed Wrapped. Thus, a share link can open the Wrapped again.
  - The Worker gets the scrobbles for time ranges that can contain more than one workout. It stores only the scrobbles in workout windows. It discards all other scrobbles.
  - When a user disconnects Hevy, the Worker deletes the cached workouts of that user.
  - Each hour, the Worker gets the scrobbles again for recent workouts, because Last.fm can receive scrobbles late.
- **Rate limits:** one global gate limits the calls to Hevy, Last.fm, and Deezer for all users. The Worker also limits the requests of each user and of each IP address. When a limit stops the sync, the UI shows a waiting state and the sync continues automatically. When many users sync at the same time, the UI shows the position of the user in a queue.
- **Share images:** 9:16 story (1080×1920) and 1:1 square.
- **Workout images:** 1:1 square only, because the user adds them to a Hevy workout. The cards are the genres of the workout, the artist lineup, the setlist, the album art grid, and the most repeated song. The album art grid shows only the albums that have art, and only if the workout has one or more. The last card shows only if a song has 2 or more plays. The user picks what the images are optimized for. "Feed" is the default: the images show the title, the date, the duration, and the username of the workout. "Sharing" is for the share screen of Hevy: Hevy writes the duration, the volume, and the records on the image there, so the images do not show this data and keep that space clear. The images do not connect a song to an exercise, because Hevy does not record the time of a set.
  - **Fonts:** the images use the Archivo fonts, which have Latin characters only. For other characters, for example Greek, Japanese, and symbols, the Worker gets a Noto font from Google Fonts. The request to Google Fonts holds only those characters, not the full text.
- **Experience:** a layered deck of cards that the user swipes, with animated transitions. The experience must be smooth and clean on mobile.
- **Not decided:**
  - The cache retention period.
  - If share links are public by default.
  - The matching tolerance (padding before and after a workout).
  - Proof of Last.fm account ownership (Last.fm web authentication). Without it, a user can enter any public Last.fm username.

## Brand Commitments

- The product name is **Heavy Rotation**. In radio, "heavy rotation" means the songs that play most often. The name also refers to heavy lifting.
- Heavy Rotation is unofficial. It has no affiliation with Hevy, Last.fm, or Spotify.
- The name sounds like "Hevy". Thus, show clearly that the app is unofficial near each "Connect with Hevy" action.
- Docs and UI can use third-party names to describe things, for example "connect your Hevy account". Do not use their logos or brand identities as the identity of this product.
- "Wrapped" refers to the format only. The product name does not include "Wrapped".
- Reference formats: the story pacing of Spotify Wrapped, mixed with the workout share cards of Hevy.

## Evidence on Hand

None. The repo has no real user data, testimonials, usage numbers, logos, or brand assets. Do not make up statistics, quotes, or sample Wrapped numbers and show them as real. Clearly label all placeholder data as sample data.

## Product Principles

1. **Gym time only.** Each insight is about the music during workouts. That limit is the product.
2. **Trust before data.** Users give the app access to their Hevy account. Tell them exactly what the app gets. Use the data only to compute the Wrapped. Do not keep credentials beyond one sync run.
3. **Built to be shared.** The story leads to images that people want to post. Each card must be a possible screenshot.
4. **Honest about fit.** Show the requirements at the start: a Hevy account, and a Last.fm account with a scrobble history. Users who are not eligible must find out before they start, not after they connect.
