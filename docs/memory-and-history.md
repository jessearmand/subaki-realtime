# Memory and conversation history

Both work on two rows, [ELEVENLABS](providers/elevenlabs.md) and
[OPENAI LIVE](providers/openai-live.md), and both are optional.

## Long-term memory (mem0)

ElevenLabs and OPENAI LIVE calls remember the visitor across sessions, through
[mem0](https://docs.mem0.ai). Memory is shared by all seven personas: they are
aspects of one spirit, so any of them may recall what you told another. The
persona and language of each call are kept as mem0 metadata. A standalone persona
(ZARA) keeps a memory of its own.

On ELEVENLABS:

1. **Recall.** When you press CALL, `POST /api/memory/recall` lists your recent
   memories in parallel with connecting. Once the call is up they go to the agent
   as a contextual update (`lib/memory/framing.ts`, EN and JA), so the greeting
   is not personalised but every later turn is. Recall times out after 5 s and
   never blocks a call.
2. **Ingest.** On hangup the browser posts the conversation id to
   `POST /api/memory/ingest`. The server waits for ElevenLabs to finish the
   conversation, checks that it belongs to you, and sends its spoken turns to
   mem0, which extracts the facts asynchronously.

On OPENAI LIVE the server does both itself: it recalls before it creates the
session, and ingests the transcript it recorded when the call ends.

Your identity is an opaque `tsubaki-<uuid>` kept on your account
(`lib/auth/account.ts`), so it follows your login, not the browser. It is
passed to ElevenLabs as the session `userId` and to mem0 as `user_id`; the
server always takes it from the account, never from a request. The secret is
`MEM0_API_KEY` in **fnox**; without it the routes return 503 and calls run
without memory. Memory is the `memory.recall` tool in Settings; turning it off
skips recall and ingest.

## Conversation history

The **CONVERSATIONS** section lists your stored ElevenLabs and OPENAI LIVE calls
(see [OPENAI LIVE](providers/openai-live.md)), newest first, with a title, and
reads one back. ElevenLabs writes its own titles; an OPENAI LIVE call lists under
your first line until one has been generated.

**CONTINUE** switches to the transport that stored the call, with that call's
persona and language. On the next CALL the end of the old transcript goes to the agent as context, so it picks up the thread
after its usual greeting. ElevenLabs has no native resume, and the other
transports can't read ElevenLabs calls yet. The routes
(`POST /api/conversations`, `POST /api/conversations/[id]`) use
`ELEVENLABS_API_KEY` and `ARCHIL_API_KEY` (either one lists its own calls) and
only return calls that are yours.

## Copying stored calls to S3

OPENAI LIVE calls are stored on an Archil disk. To keep a copy of
them in an S3 bucket of your own, run:

```sh
mise run mirror-archil -- <bucket> --dry-run   # show what would be uploaded
mise run mirror-archil -- <bucket>
```

It reads the disk through Archil and uploads what is missing or changed, under
the same keys. It never deletes from the bucket, and a rerun with nothing new
uploads nothing. Objects are compared by content, so any bucket encryption
works; where the ETag can't prove a match (SSE-KMS, multipart uploads) the
object is read back and hashed. The bucket must exist, and the AWS CLI profile
(`realtime-persona`, or `ARCHIL_MIRROR_PROFILE`) needs only `s3:ListBucket` on
it and `s3:GetObject` / `s3:PutObject` on its objects. The copy is a snapshot:
the app still reads and writes Archil.
