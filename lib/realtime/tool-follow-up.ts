// When to ask the OpenAI Realtime API to speak again after tool calls.
//
// The API never does it by itself, for our function tool or for MCP tools: once
// the response has ended and every call it made has finished, the client must
// send `response.create`, or the results are never spoken. Those two happen in
// either order, and a new response (the user spoke meanwhile) can be running
// when the last call finishes; then the follow-up waits for that one to end.
//
// Each method that can complete the wait returns true when the caller should
// send `response.create` now.

export class ToolFollowUp {
  private pending = new Set<string>();
  private owed = false;
  private responding = false;

  responseStarted(): void {
    this.responding = true;
  }

  /** Safe to repeat for one call: MCP announces a call in more than one event. */
  callStarted(id: string): void {
    this.pending.add(id);
    this.owed = true;
  }

  callFinished(id: string): boolean {
    return this.pending.delete(id) && this.settle();
  }

  /** A cancelled response means the user cut in: drop its calls and stay quiet. */
  responseEnded(cancelled: boolean): boolean {
    this.responding = false;
    if (cancelled) this.reset();
    return this.settle();
  }

  reset(): void {
    this.pending.clear();
    this.owed = false;
    this.responding = false;
  }

  private settle(): boolean {
    if (!this.owed || this.responding || this.pending.size) return false;
    this.owed = false;
    return true;
  }
}
