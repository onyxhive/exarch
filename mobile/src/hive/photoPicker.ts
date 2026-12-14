import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerAsset,
  type ImagePickerResult,
} from "expo-image-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { ImageAttachment } from "@desktop/types";
import { downscaleTarget, PHOTO_MEDIA_TYPE, PHOTO_QUALITY } from "./photoLimits";

const CAMERA_REFUSED = "Allow camera access for Onyx Hive in Settings to take a photo";
const UNREADABLE = "The photo could not be read";

async function shrunk(asset: ImagePickerAsset): Promise<ImageAttachment> {
  const context = ImageManipulator.manipulate(asset.uri);
  const target = downscaleTarget(asset);
  const image = await (target ? context.resize(target) : context).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTO_QUALITY, base64: true });
  if (!saved.base64) throw new Error(UNREADABLE);
  return { mediaType: PHOTO_MEDIA_TYPE, dataBase64: saved.base64 };
}

async function shrunkOneByOne(result: ImagePickerResult): Promise<ImageAttachment[]> {
  if (result.canceled) return [];
  const photos: ImageAttachment[] = [];
  for (const asset of result.assets) photos.push(await shrunk(asset));
  return photos;
}

export async function pickLibraryPhotos(limit: number): Promise<ImageAttachment[]> {
  const picked = await launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    selectionLimit: limit,
  });
  return shrunkOneByOne(picked);
}

export async function takePhoto(): Promise<ImageAttachment[]> {
  const permission = await requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error(CAMERA_REFUSED);
  return shrunkOneByOne(await launchCameraAsync({ mediaTypes: ["images"] }));
}
