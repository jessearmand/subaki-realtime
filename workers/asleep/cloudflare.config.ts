import { bindings, defineConfig, triggers } from "cf/config";

// The Worker in front of tsubaki.kikaigo.dev. It passes every request on to the
// tunnel and serves page.html when no cloudflared is connected.
// Deploy: mise run asleep-deploy
export default defineConfig({
  worker: {
    name: "tsubaki-asleep",
    compatibilityDate: "2026-12-01",
    entrypoint: "index.ts",
    triggers: [triggers.fetch({ pattern: "tsubaki.kikaigo.dev/*", zone: "kikaigo.dev" })],
    // An Access service token, so /_awake can reach the app when kikaigo.dev asks.
    env: {
      ACCESS_CLIENT_ID: bindings.secret(),
      ACCESS_CLIENT_SECRET: bindings.secret(),
    },
    // Reachable only through the route, behind Cloudflare Access, or another Worker's binding.
    workersDev: false,
    previewUrls: false,
  },
});
