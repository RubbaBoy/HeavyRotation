import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "heavy-rotation",
    compatibilityDate: "2026-12-17",
    entrypoint,
    observability: {
      enabled: true,
    },
    assets: {
      // Send client-side routes to index.html. Send /api/* to the Worker.
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    // Secrets. For local development, put them in .dev.vars (see .dev.vars.example).
    // For deployment, use `cf deploy --secrets-file <file>`.
    env: {
      // The Hevy OAuth app (https://developers.hevy.com/apps). Scope: read-workout.
      HEVY_CLIENT_ID: bindings.secret(),
      HEVY_CLIENT_SECRET: bindings.secret(),
      // A random string that encrypts the session cookies. To make one, use `openssl rand -base64 32`.
      SESSION_SECRET: bindings.secret(),
      // The Last.fm API key (https://www.last.fm/api/account/create).
      LASTFM_API_KEY: bindings.secret(),
    },
  },
});
