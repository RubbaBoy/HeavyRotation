import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { cloudflare } from "@cloudflare/vite-plugin";

// The local Workers runtime (workerd) gets the environment of this process.
// workerd does not start if OTEL_EXPORTER_OTLP_PROTOCOL is "grpc". It accepts only http/protobuf or http/json.
// Remove the variable from this process only.
if (process.env.OTEL_EXPORTER_OTLP_PROTOCOL === 'grpc') {
  delete process.env.OTEL_EXPORTER_OTLP_PROTOCOL
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cloudflare()],
  // `tailscale serve` can give the dev server an https address on the tailnet (see README.md).
  // Vite refuses unknown host names. The ".ts.net" entry accepts the Tailscale MagicDNS names.
  server: {
    allowedHosts: ['.ts.net'],
  },
})
