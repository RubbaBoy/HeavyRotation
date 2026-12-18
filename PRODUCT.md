# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: a React and Vite SPA. A Cloudflare Worker serves the SPA through the Cloudflare Vite plugin. The same Worker does Hevy OAuth, calls the Hevy and Last.fm APIs, and renders the share images.

The core experience is a layered deck of cards that the user moves with gestures. React has the most complete gesture and animation libraries for this, for example Motion. Satori on Workers renders the share images on the server from JSX templates. Cached Wrapped results go into Cloudflare storage (KV or D1).

## Users

The users are Hevy users who listen to music when they train and who scrobble to Last.fm. They use the app at the end of the year. They want a personal review of their workout music, and an image to share.

Heavy Rotation is public and unofficial. Each user must have:

- A Hevy account (free or Pro), connected through Hevy OAuth.
- A Last.fm account with a scrobble history.

## Product Purpose

Hevy records workouts. Last.fm records listening. Neither service knows the music that a user listened to during training. Heavy Rotation joins the two data sets:

1. It gets the workouts of the user for one calendar year.
2. It finds each Last.fm scrobble that has a timestamp in the start–end window of a workout.
3. It shows the result as a story of cards that the user swipes, in the style of Spotify Wrapped. The cards show top songs, artists, genres, trends, and how the music relates to the training.
4. It ends with images that the user can share.

This document calls the result a "Wrapped".

Success: a user goes from the landing page to a complete Wrapped with little effort, enjoys the cards, and shares at least one image.

## Positioning

Heavy Rotation is the only Wrapped for gym time. It reports only the music *during workouts*, not all listening. It connects the music to real training data from Hevy: sessions, duration, volume, and exercises. Spotify Wrapped cannot see workouts. Hevy cannot see music.

## Operating Context

- Most users use a phone and a mobile browser. They often open the app from a social link, or after they see a share from another person.
- Setup:
  1. The user taps **Connect with Hevy**, signs in on hevy.com, and comes back to the app.
  2. The user enters a **Last.fm username**.
  - A Hevy Pro user can paste a personal API key instead of the OAuth sign-in. This is the fallback method.
- Users post the output to Instagram and TikTok stories, feed posts, X, and group chats.
- Use is seasonal. Most use occurs in December and January, at the time of Spotify Wrapped.

## Capabilities and Constraints

- **Hevy:** the public API (`api.hevyapp.com`). Each workout has a start time, an end time, exercises, and sets.
  - **OAuth (primary):** an OAuth app at developers.hevy.com/apps, with a client ID, a client secret, and the `read-workout` scope.
    - Users of an *approved* integration do not need Hevy Pro.
    - Before Hevy approves the app, the app works for 10 accounts only. Hevy approval is necessary before launch.
    - An access token is valid for 1 hour. Each refresh token is single-use.
  - **Personal API key (fallback):** the client sends it in the `api-key` header. Only Hevy Pro users have one.
  - **Rate limit:** 1,000 requests in 5 minutes for each IP address. All users share this limit, because all calls come from the Worker. One request gets a maximum of 10 workouts. Thus, cached results are important at peak use.
  - **Developer terms:**
    - Before a user connects, tell the user the purpose and the permissions.
    - Publish a privacy notice.
    - Ask only for the necessary scopes.
    - Keep secrets out of client code and out of logs.
    - Do not imply that Hevy endorses the app.
- **Music:** Last.fm only. The recent-tracks history has pages, and each scrobble has a timestamp. "Now playing" entries have no timestamp, so the app ignores them. Last.fm does not supply genres directly. The app gets genres from artist and track tags. This method needs validation.
- **Matching:** a scrobble counts for a workout if its timestamp is in the start–end window of the workout.
- **Time window:** one calendar year.
- **Data handling:** the Worker uses Hevy credentials to get data. It does not keep them in server storage.
  - The OAuth access token is only in an encrypted, HttpOnly session cookie. The cookie expires after 1 hour.
  - The Worker discards the refresh token.
  - The frontend sends a fallback API key with each request. The Worker does not keep the key.
  - The Worker caches the computed Wrapped (the results, not the credentials). Thus, a share link can open the Wrapped again.
- **Share images:** 9:16 story (1080×1920) and 1:1 square.
- **Experience:** a layered deck of cards that the user swipes, with animated transitions. The experience must be smooth and clean on mobile.
- **Not decided:**
  - The cache retention period.
  - If share links are public by default.
  - The matching tolerance (padding before and after a workout).
  - The genre taxonomy.
  - KV or D1 for storage.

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
2. **Trust before data.** Users give the app access to their Hevy account. Tell them exactly what the app gets. Use the data only to compute the Wrapped. Do not keep credentials.
3. **Built to be shared.** The story leads to images that people want to post. Each card must be a possible screenshot.
4. **Honest about fit.** Show the requirements at the start: a Hevy account, and a Last.fm account with a scrobble history. Users who are not eligible must find out before they start, not after they connect.
