// Vite replaces `import.meta.env.DEV` in the Worker code: true for `npm run dev`, false for a build.
interface ImportMetaEnv {
  readonly DEV: boolean;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
