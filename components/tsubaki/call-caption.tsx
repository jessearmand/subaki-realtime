import { ScrollArea } from "./scroll-area";
import { StreamingText } from "./streaming-text";
import { useT } from "./i18n-context";
import { localizeCaption } from "@/lib/i18n";
import type { SessionApi } from "@/lib/realtime/types";

/** The quoted caption under the orb, shared by the desktop and mobile call views. */
export function CallCaption({
  session,
  dark,
  areaClassName = "",
  className = "tb-caption",
}: {
  session: SessionApi;
  dark: boolean;
  areaClassName?: string;
  /** Base class: the quote marks and text take `-q` and `-t` from it. */
  className?: string;
}) {
  const t = useT();
  // Status captions come from the engines in English; show them in the session language.
  const caption = localizeCaption(t, session.caption);
  // Animation identity for the caption: while a turn is actively streaming
  // (live: true — cascade/xai/openai engines), key by the turn id so token
  // updates mutate the node in place. Everywhere else (mock script, status
  // captions, ElevenLabs whole-message turns) key by text so the entry
  // animation replays per caption change, as originally designed.
  const liveTurn = session.turns.at(-1);
  const captionKey = liveTurn?.live ? liveTurn.id : caption;
  return (
    <div className={`tb-caption-area ${areaClassName}`}>
      <ScrollArea className="tb-caption-scroll" dark={dark}>
        <div className={className} key={captionKey}>
          <span className={`${className}-q`}>“</span>
          <span className={`${className}-t`}>
            <StreamingText text={caption} />
          </span>
          <span className={`${className}-q`}>”</span>
        </div>
      </ScrollArea>
    </div>
  );
}
