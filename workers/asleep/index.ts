import { type AccessToken, handle } from "./gate";
// cf (through Wrangler) bundles .html as text; Bun's types call it an HTMLBundle.
import page from "./page.html";

export default {
  fetch(request: Request, env: AccessToken, ctx: { passThroughOnException(): void }) {
    // A bug here must not take the app down with it.
    ctx.passThroughOnException();
    return handle(request, page as unknown as string, env);
  },
};
