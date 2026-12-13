// The switch of the Access simulation (scripts/access-sim/edge.ts):
//
//   bun scripts/access-sim/control.ts expire [seconds]   now, or after a delay
//   bun scripts/access-sim/control.ts restore            signed in again
//   bun scripts/access-sim/control.ts state

import { TEAM_ORIGIN } from "./config";

const [command = "state", seconds] = process.argv.slice(2);
const routes: Record<string, { path: string; method: string }> = {
  expire: { path: `/__access-sim/expire?in=${encodeURIComponent(seconds ?? "0")}`, method: "POST" },
  restore: { path: "/__access-sim/restore", method: "POST" },
  state: { path: "/__access-sim/state", method: "GET" },
};
const route = routes[command];
if (!route) {
  console.error(`usage: control.ts expire [seconds] | restore | state`);
  process.exit(2);
}
try {
  const res = await fetch(new URL(route.path, TEAM_ORIGIN), { method: route.method });
  console.log(res.ok ? await res.text() : `${res.status} ${await res.text()}`);
  if (!res.ok) process.exit(1);
} catch {
  console.error(
    `The Access simulation isn't running at ${TEAM_ORIGIN}: start it with mise run access-sim`,
  );
  process.exit(1);
}
