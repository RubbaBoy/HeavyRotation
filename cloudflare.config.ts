import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// This Worker needs the Workers Paid plan: it uses Workflows with more than 10 ms of CPU time in each step.
export default defineConfig({
  worker: {
    name: "heavy-rotation",
    compatibilityDate: "2026-12-17",
    entrypoint,
    // The production address. SITE_HOST in worker/share/options.ts must be the same, because the share images show it.
    // The Hevy OAuth app must list its callback URL. The yarr.is zone must be in the same Cloudflare account.
    // With a custom domain, the workers.dev URL is off.
    domains: ["heavyrotation.yarr.is"],
    // Run the Worker near the APIs that it calls (Hevy, Last.fm, D1), not near the user.
    placement: { mode: "smart" },
    // Caps for each invocation. Real use is much lower: one sync step parses a maximum of 1,000 tracks.
    limits: { cpuMs: 5_000, subrequests: 1_000 },
    observability: {
      enabled: true,
      // The Last.fm API key is a query parameter. This keeps it out of the logs and the traces.
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 1 },
      issues: { enabled: true },
    },
    assets: {
      // Send client-side routes to index.html. Send /api/* to the Worker.
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    // The code gets these classes through `exports` from "cloudflare:workers". They need no bindings.
    exports: {
      default: exports.worker(),
      // The sync of one user (see worker/sync-workflow.ts). Instances above the limit wait in line.
      // The input of a run holds an encrypted Hevy access token. Thus, Cloudflare keeps a run for 1 day only.
      SyncWorkflow: exports.workflow({
        name: "heavy-rotation-sync",
        concurrency: { limit: 8 },
        defaultRetention: { successRetention: "1 day", errorRetention: "1 day" },
      }),
      // Late scrobbles and cleanup (see worker/maintenance-workflow.ts). It starts at minute 17 of each hour.
      MaintenanceWorkflow: exports.workflow({
        name: "heavy-rotation-maintenance",
        schedules: "17 * * * *",
        defaultRetention: { successRetention: "1 day", errorRetention: "3 days" },
      }),
      // The global rate limit for the calls to Hevy and Last.fm (see worker/upstream-gate.ts).
      UpstreamGate: exports.durableObject({ storage: "sqlite" }),
    },
    // Secrets. For local development, put them in .dev.vars (see .dev.vars.example).
    // For deployment, use `cf deploy --secrets-file <file>`.
    env: {
      // The Hevy OAuth app (https://developers.hevy.com/apps). Scope: read-workout.
      HEVY_CLIENT_ID: bindings.secret(),
      HEVY_CLIENT_SECRET: bindings.secret(),
      // A random string that encrypts the session cookies and the Hevy token of a sync run.
      // To make one, use `openssl rand -base64 32`.
      SESSION_SECRET: bindings.secret(),
      // The Last.fm API key (https://www.last.fm/api/account/create).
      LASTFM_API_KEY: bindings.secret(),

      // The cache of workouts and scrobbles. `cf deploy` makes the database if it does not exist.
      // The Worker makes the tables (see worker/db.ts).
      DB: bindings.d1({ name: "heavy-rotation" }),

      // Abuse limits (see worker/limits.ts). Each namespace ID must be unique in the Cloudflare account.
      // Each Cloudflare location counts separately, and the counts are approximate.
      // The IP limit for routes that call an upstream API without a verified identity.
      RL_ANON: bindings.rateLimit({ namespace: "2701", simple: { limit: 20, period: 60 } }),
      // The limit for each Hevy user on the API routes.
      RL_USER: bindings.rateLimit({ namespace: "2702", simple: { limit: 40, period: 60 } }),
    },
  },
});
