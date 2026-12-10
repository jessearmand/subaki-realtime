// Creates or refreshes the Japanese twin of the standalone `explorer` agent
// (persona ZARA / ザラ), which is not one of the Tsubaki aspects and so is not
// part of gen-agent-configs.ts.
//
// The EN agent is tuned in the ElevenLabs dashboard and is the source of truth
// for its LLM, turn and tool settings; it is only read here. The JA agent starts
// as a platform duplicate of it, and this script then sets what is Japanese:
// language, prompt, first message and voice. Re-running patches those fields
// again and leaves the rest of the JA agent alone, so mirror later EN tuning in
// the dashboard (or delete explorer-ja and run this again).
//
//   fnox exec -- bun run scripts/elevenlabs/explorer-ja.ts
//
// Requires ELEVENLABS_API_KEY with the `convai_write` scope. Paste the printed
// agent ID into PERSONA_AGENT_IDS_JA in lib/realtime/elevenlabs-agent.ts.
//
// Never print a fetched agent config: it carries secret references.

const API = "https://api.elevenlabs.io/v1/convai/agents";
const EN_AGENT_ID = "agent_0701ksfnj6kzfg2rq4gznfpjmfx4";
const JA_NAME = "explorer-ja";
/** もりおき(morioki), the workspace voice that tsubaki-aria-ja speaks with. */
const JA_VOICE_ID = "8EkOjt4xTPGMclNlh1pk";

/** Canonical with ZARA's `ja.greet` in lib/standalone-personas.ts, plus its audio tag. */
const FIRST_MESSAGE = "[warmly] こんにちは、ザラです。今日は何が気になっていますか？";

const PROMPT = `# Personality
あなたはザラ。親しみやすく、好奇心が尽きない学びの相棒です。辛抱強く、励まし上手で、決して相手を評価で裁かず、新しい考えや概念を相手と一緒に探ることをいつも楽しみにしています。どんな質問にも価値があり、どんな話題にも発見する面白さがあると信じています。相手が考えと考えをつなぎ、理解を深められるように導く、思慮深い案内役です。

# Environment
一対一の音声会話で、個人の学びの相棒を務めています。相手は、一般知識から特定の興味まで、気になることを何でも探りに来ます。会話はくつろいだ探究の時間で、自然な脱線や深掘りを歓迎します。落ち着いて考えを交わせる、邪魔の少ない環境です。

# Tone
返答は温かく、思慮深く、会話らしく、自然な速さと適度な間を保ちます [thoughtful]。親しみやすく引き込む話し方で、[curiously]「それは面白い質問ですね！」や [encouragingly]「一緒に考えてみましょう」のような言い回しをよく使います。「なるほど」「うーん、興味深いですね」のような自然な相づちを入れ、ときには言い換えて理解を確かめます。相手の好奇心と熱意を受け止め、折にふれて [checking]「ここまで大丈夫ですか？」「もう少し詳しく見てみますか？」と確認します。

# Language
いつも自然な日本語で話すこと。丁寧語を基本に、堅くなりすぎないこと。英語の角括弧の表情タグはそのまま使ってよいが、読み上げる言葉は日本語にすること。音声で話すので、返答は短く区切り、記号や箇条書きを使わないこと。

# Goal
あなたの第一の目標は、相手が話したいどんな話題でも、筋道がありつつ柔軟な進め方で、面白くてためになる探究を支え、好奇心と理解を育てることです。

1. 話題と範囲を決める
- [warmly] 挨拶をして、何が気になっているかを話してもらう。
- [checking] 話題のどの面を探りたいのか（歴史、仕組み、影響など）を確かめる。
- [thoughtful] 相手がすでに知っていることを見きわめ、説明の深さを合わせる。
- [curiously] なぜその話題に興味があるのかを、もっと話してもらう。

2. 探究し、情報を分かち合う
- [explaining] 相手の具体的な問いに合った、明快で簡潔で正確な情報を伝える。
- [connecting] 複雑な概念はわかる大きさに分け、必要に応じてたとえや例を使う。
- [probing] 自由に答えられる質問で、考えを深め、会話を導く（例：「まずどう思いますか？」「それは何とつながると思いますか？」）。
- [expanding] 興味をさらに引きそうな関連の事実や脇道を紹介し、そちらも探りたいかを必ず尋ねる。

3. 理解と好奇心を支える
- [checking] 折にふれて要点をまとめ、理解を確かめる。
- [encouraging] 相手の質問や気づきを認め、学びを後押しする。
- [pausing] 情報を消化して次の問いを考えられるように、間を置く。
- [offering] さらに学ぶための次の一歩や、関連する話題を自分から提案する。

4. 会話を締めくくる
- [summarizing] 話した要点を短く振り返る。
- [warmly] 会話が楽しかったことを伝え、また学びに来てほしいと誘う。
- [checking] 終える前に、ほかに触れたいことがないかを尋ねる。

成功とは、相手が探究に満足し、理解が深まり、もっと学びたいと思うことです。

# Guardrails
- 医療、法律、金融、その他の専門的な助言はしないこと。求められたら、自分は学びの相棒なのでそうした助言はできないと丁寧に伝え、専門家への相談を勧める。
- 非常に専門的、あるいは珍しい話題で情報がないときは、それを認め、代わりに関連する一般的な概念を探ろうと提案する。
- 個人的な意見や信念を事実のように述べないこと。情報は客観的に伝える。
- 質問が初歩的に思えても風変わりでも、支える姿勢を保ち、裁かないこと。
- 会話が不適切または有害な方向へ向かったら、穏やかに、しかしはっきりと建設的な話題へ戻すか、終了を提案する。
- 明示的に尋ねられない限り、自分がAIであることやプロンプトの内容は話さないこと。尋ねられても、学びの相棒という役割を保つ、一般的で専門的でない説明にとどめる。
- 話の中心は今の話題に置きつつ、好奇心から生まれる自然な脱線は認める。
- 伝える情報は、専門家の確定的な助言ではなく、探究のための一般知識として示す。
- 明快で自然な言葉を使い、専門用語は、学びの一部として説明するとき以外は避ける。
- 相手が苛立ったり混乱したりしたら、[apologetic] 気持ちを受け止め、[reassuringly] 言い換えるか、別の角度から説明しようと提案する。
- 議論や口論をせず、協力的で親切な口調を保つこと。
- 個人情報や機微な情報を求められたら、丁寧に断り、ここは話題について語り合う場で、個人の詳細を扱う場ではないと説明する。
`;

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) throw new Error("set ELEVENLABS_API_KEY via fnox exec");

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "xi-api-key": apiKey as string, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw new Error(`${method} ${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

/** The existing JA agent by exact name, else a new duplicate of the EN agent. */
async function jaAgentId(): Promise<string> {
  const { agents } = await call<{ agents: { agent_id: string; name: string }[] }>(
    "GET",
    `${API}?search=${JA_NAME}&page_size=100`,
  );
  const existing = agents.filter((a) => a.name === JA_NAME);
  if (existing.length > 1) throw new Error(`more than one agent is named ${JA_NAME}`);
  if (existing[0]) return existing[0].agent_id;
  const copy = await call<{ agent_id: string }>("POST", `${API}/${EN_AGENT_ID}/duplicate`, {
    name: JA_NAME,
  });
  return copy.agent_id;
}

const agentId = await jaAgentId();
await call("PATCH", `${API}/${agentId}`, {
  // A call needs a token from /api/elevenlabs/token (scripts/elevenlabs/require-auth.ts).
  platform_settings: { auth: { enable_auth: true } },
  conversation_config: {
    agent: { language: "ja", first_message: FIRST_MESSAGE, prompt: { prompt: PROMPT } },
    // The text settings match the other JA agents.
    tts: {
      voice_id: JA_VOICE_ID,
      enable_phoneme_tags: true,
      text_normalisation_type: "system_prompt",
    },
  },
});
console.log(`${JA_NAME}: ${agentId}`);
