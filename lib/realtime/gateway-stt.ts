// Streaming transcription through the Vercel AI Gateway: PCM16 in, partial and
// final transcripts out. The browser talks to the gateway directly with a
// single-use token, so unlike Mistral's this needs no proxy of ours. The model
// decides where a turn ends and sends a final transcript there.

import type { Lang } from "@/lib/lang";
import type { GatewaySttModel } from "./gateway-cascade-config";
import {
  gatewayErrorMessage,
  gatewayProtocols,
  gatewayTranscriptionUrl,
  parseGatewayEvent,
  transcriptionStart,
} from "./gateway-protocol";
import { mintGatewayToken } from "./gateway-token";
import { float32ToPcm16Bytes } from "./xai-audio";

/** Speech kept while the socket opens: 5 s of 100 ms chunks. */
const MAX_WAITING_CHUNKS = 50;

export interface TranscriberEvents {
  onPartial: (text: string) => void;
  onFinal: (text: string) => void;
  /** The connection is gone. `message` is the gateway's reason, if it gave one. */
  onClose: (message?: string) => void;
}

export class GatewayTranscriber {
  private ws: WebSocket | null = null;
  private waiting: Uint8Array[] = [];
  private closed = false;
  private errorMessage?: string;

  /** Rejects if no token can be had; a failed socket reports through `onClose`. */
  async open(model: GatewaySttModel, lang: Lang, events: TranscriberEvents): Promise<void> {
    const token = await mintGatewayToken(model.id);
    if (this.closed) return;
    const ws = new WebSocket(
      gatewayTranscriptionUrl(model.id),
      gatewayProtocols("transcription", token),
    );
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify(transcriptionStart(model, lang)));
      for (const chunk of this.waiting) ws.send(chunk as Uint8Array<ArrayBuffer>);
      this.waiting = [];
    };
    ws.onmessage = ({ data }) => {
      const event = this.closed ? null : parseGatewayEvent(data);
      if (event?.type === "transcript-partial") events.onPartial(event.text ?? "");
      else if (event?.type === "transcript-final") events.onFinal(event.text ?? "");
      else if (event?.type === "error") this.errorMessage = gatewayErrorMessage(event);
    };
    // A failed socket always closes too, so `onclose` alone reports it.
    ws.onclose = () => {
      if (!this.closed) events.onClose(this.errorMessage);
    };
  }

  send(chunk: Float32Array): void {
    if (this.closed) return;
    const bytes = float32ToPcm16Bytes(chunk);
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(bytes as Uint8Array<ArrayBuffer>);
      return;
    }
    this.waiting.push(bytes);
    if (this.waiting.length > MAX_WAITING_CHUNKS) this.waiting.shift();
  }

  close(): void {
    this.closed = true;
    this.ws?.close();
  }
}
