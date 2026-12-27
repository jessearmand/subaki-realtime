import { Btn, Tag } from "./primitives";
import { useT } from "./i18n-context";
import type { ConversationDetail } from "@/lib/conversations/types";

/** Names the stored conversation the next call continues; clearable until it is live. */
export function CallResumeBar({
  resuming,
  live,
  onClear,
}: {
  resuming: ConversationDetail;
  live: boolean;
  onClear: () => void;
}) {
  const t = useT();
  return (
    <div className="tb-call-resume">
      <Tag accent dot>
        {t("call.resuming", { title: resuming.title || t("convs.untitled") })}
      </Tag>
      {!live && (
        <Btn small onClick={onClear}>
          {t("convs.clear")}
        </Btn>
      )}
    </div>
  );
}
