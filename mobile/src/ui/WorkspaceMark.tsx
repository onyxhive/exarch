import { memo, useContext, useMemo, useState } from "react";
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
  medium: 34,
  large: 68,
};
const CORNER_RATIO = 0.32;
const LETTER_RATIO = 0.5;

interface WorkspaceMarkProps {
  workspace: Pick<Workspace, "id" | "name" | "logo">;
  size?: keyof typeof MARK_SIZE;
}

interface LoadedLogo {
  readonly digest: string;
  readonly image: ImageAttachment;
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
  const [last, setLast] = useState<LoadedLogo | null>(null);
  if (loaded && last?.digest !== logo.logoDigest) setLast({ digest: logo.logoDigest, image: loaded });
  const shown = loaded ?? last?.image;
  return shown ? <LogoImage logo={shown} frame={frame} /> : <LetterTile letter={letter} frame={frame} />;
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
  tile: { alignItems: "center", justifyContent: "center", backgroundColor: colors.tile },
  letter: { fontFamily: fonts.sans, color: colors.bright, fontWeight: "700", textTransform: "uppercase", includeFontPadding: false },
});
