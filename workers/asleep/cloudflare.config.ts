import { defineConfig, triggers } from "cf/config";

// The Worker in front of tsubaki.kikaigo.dev. It passes every request on to the
// tunnel and serves page.html when no cloudflared is connected.
// Deploy: mise run asleep-deploy
export default defineConfig({
  worker: {
    name: "tsubaki-asleep",
    compatibilityDate: "2026-12-01",
    entrypoint: "index.ts",
    triggers: [triggers.fetch({ pattern: "tsubaki.kikaigo.dev/*", zone: "kikaigo.dev" })],
    // Reachable only through the route, so always behind Cloudflare Access.
    workersDev: false,
    previewUrls: false,
  },
});
