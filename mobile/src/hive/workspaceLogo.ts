import { launchImageLibraryAsync } from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { WorkspaceLogo } from "@desktop/types";

const LOGO_SIDE = 256;
const SQUARE: [number, number] = [1, 1];
const LOGO_MEDIA_TYPE = "image/png";

function centeredSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    originX: Math.floor((width - side) / 2),
    originY: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

export async function pickWorkspaceLogo(): Promise<WorkspaceLogo | null> {
  const picked = await launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: SQUARE });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;
  const image = await ImageManipulator.manipulate(asset.uri)
    .crop(centeredSquare(asset.width, asset.height))
    .resize({ width: LOGO_SIDE, height: LOGO_SIDE })
    .renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true });
  if (!saved.base64) throw new Error("The picked image could not be read");
  return { mediaType: LOGO_MEDIA_TYPE, dataBase64: saved.base64 };
}
