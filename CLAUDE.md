# CLAUDE.md

## Project

Heavy Rotation is a web app. It shows the music that a user listened to during Hevy workouts, in the style of Spotify Wrapped. For the product requirements, see [PRODUCT.md](PRODUCT.md). For setup, see [README.md](README.md). For the architecture and the API, see [ARCHITECTURE.md](ARCHITECTURE.md). For deployment and the logs, see [OPERATIONS.md](OPERATIONS.md).

- The frontend is a React and Vite SPA in `src/`.
- The Worker is a Hono app in `worker/`. It serves the SPA and the `/api/*` routes.
- The Cloudflare configuration is in `cloudflare.config.ts`.

## Environment

- Use Node 24 (see `.nvmrc`). The system Node (22.22) cannot load `cloudflare.config.ts`.
- Use the `cf` CLI. Do not add a Wrangler configuration file.
- `vite.config.ts` removes `OTEL_EXPORTER_OTLP_PROTOCOL=grpc` from the process environment, because workerd does not start with it. Keep this code.
- Before you finish a change, run `npm run check` and `npm run lint`.

## Writing rules for docs and comments

These rules apply to all internal docs and all code comments:

- `README.md`, `PRODUCT.md`, `CLAUDE.md`, and all other Markdown docs in the repo.
- Comments in source code, configuration files, and example files (for example `.dev.vars.example`).

These rules do not apply to UI text that users see.

### Use ASD-STE100 (Simplified Technical English)

- Write procedural sentences with 20 words or fewer. Write descriptive sentences with 25 words or fewer.
- Write one instruction in each sentence. Use the imperative for instructions, for example "Run `npm run check`."
- Use the active voice. Use the present tense for descriptions.
- Use simple, common words. Use each word with one meaning only.
- Use one term for one thing. For example, always use "Worker" for the Cloudflare Worker.
- Keep "a", "an", and "the" in sentences. Do not write in a telegraphic style.
- Do not use contractions. Write "does not", not "doesn't".
- Write technical names (code identifiers, API names, product names) exactly as they are.
- Put sequential steps in numbered lists. Put other groups of items in bulleted lists.
- Write paragraphs with 6 sentences or fewer.
- Put a warning or a caution before the step that it applies to.

### Describe only current or intended behavior

- Docs and comments tell what the code does now, or what the product must do.
- Do not write history. Do not use words such as "previously", "no longer", "was changed to", or "replaced".
- Do not write about alternatives that the project did not use. Do not write about removed features.
- Do not write comments that only explain a change. Put that information in the commit message.
- When you change behavior, update the related docs and comments in the same change.
- Put open product decisions only in the "Not decided" list in `PRODUCT.md`.
