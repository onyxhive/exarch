import { memo, useContext, useMemo } from "react";
import { Image, StyleSheet, Text, View, type ImageStyle } from "react-native";
import { imageSourceOf } from "@desktop/imageAttachments";
import type { ImageAttachment, Workspace } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { isDigestedLogo, isImageAttachment, type DigestedLogo } from "@/hive/chatImages";
import { useWorkspaceLogo } from "@/hive/imageStore";
import { HiveClientContext } from "./HiveClientContext";
import { colors, fonts } from "./theme";

const MARK_SIZE = {
  small: 20,
  medium: 32,
  large: 64,
};
const CORNER_RATIO = 0.25;
const LETTER_RATIO = 0.5;

interface WorkspaceMarkProps {
  workspace: Pick<Workspace, "id" | "name" | "logo">;
  size?: keyof typeof MARK_SIZE;
}

interface FetchedLogoProps {
  client: HiveClient;
  workspaceId: string;
  logo: DigestedLogo;
  frame: ImageStyle;
  letter: string;
}

function LogoImage({ logo, frame }: { logo: ImageAttachment; frame: ImageStyle }) {
  const source = useMemo(() => ({ uri: imageSourceOf(logo) }), [logo]);
  return <Image source={source} style={frame} aria-hidden />;
}

function LetterTile({ letter, frame }: { letter: string; frame: ImageStyle }) {
  const side = Number(frame.width);
  return (
    <View style={[styles.tile, frame]} aria-hidden>
      <Text style={[styles.letter, { fontSize: side * LETTER_RATIO, lineHeight: side }]}>{letter}</Text>
    </View>
  );
}

function FetchedLogo({ client, workspaceId, logo, frame, letter }: FetchedLogoProps) {
  const loaded = useWorkspaceLogo(client, workspaceId, logo.logoDigest);
  return loaded ? <LogoImage logo={loaded} frame={frame} /> : <LetterTile letter={letter} frame={frame} />;
}

export const WorkspaceMark = memo(function WorkspaceMark({ workspace, size = "small" }: WorkspaceMarkProps) {
  const client = useContext(HiveClientContext);
  const side = MARK_SIZE[size];
  const frame = useMemo(() => ({ width: side, height: side, borderRadius: side * CORNER_RATIO }), [side]);
  const logo: unknown = workspace.logo;
  const letter = workspace.name.charAt(0);
  if (isImageAttachment(logo)) return <LogoImage logo={logo} frame={frame} />;
  if (client && isDigestedLogo(logo)) {
    return <FetchedLogo client={client} workspaceId={workspace.id} logo={logo} frame={frame} letter={letter} />;
  }
  return <LetterTile letter={letter} frame={frame} />;
});

const styles = StyleSheet.create({
  tile: { alignItems: "center", justifyContent: "center", backgroundColor: colors.foreground },
  letter: { fontFamily: fonts.sans, color: colors.window, fontWeight: "600", textTransform: "uppercase", includeFontPadding: false },
});
