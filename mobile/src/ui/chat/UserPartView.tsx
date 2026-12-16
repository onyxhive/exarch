import { colors } from "../theme";
import { chatType } from "./chatTheme";
import { CodeBlock } from "./CodeBlock";
import { InlineText } from "./InlineText";
import { SelectableText } from "./SelectableText";
import type { UserPart } from "./userParts";

export function UserPartView({ part }: { part: UserPart }) {
  if (part.kind === "code") {
    return <CodeBlock language={part.language} source={part.source} lineCount={part.lineCount} />;
  }
  return (
    <SelectableText style={chatType.bubble}>
      <InlineText nodes={part.nodes} fontSize={chatType.bubble.fontSize} codeBackground={colors.inlineCode} />
    </SelectableText>
  );
}
