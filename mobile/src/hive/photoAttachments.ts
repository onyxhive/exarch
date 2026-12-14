import { useState } from "react";
import type { ImageAttachment } from "@desktop/types";
import { errorMessage } from "./connections";
import { admitPhotos, photosLeft } from "./photoLimits";
import { pickLibraryPhotos, takePhoto } from "./photoPicker";

export interface PhotoAttachments {
  photos: ImageAttachment[];
  isPreparing: boolean;
  canAddMore: boolean;
  addFromLibrary: () => Promise<void>;
  addFromCamera: () => Promise<void>;
  remove: (index: number) => void;
  clear: () => void;
}

export function usePhotoAttachments(onProblem: (message: string) => void): PhotoAttachments {
  const [photos, setPhotos] = useState<ImageAttachment[]>([]);
  const [isPreparing, setIsPreparing] = useState(false);

  async function addPicked(pick: () => Promise<ImageAttachment[]>) {
    setIsPreparing(true);
    try {
      const admission = admitPhotos(photos, await pick());
      setPhotos((current) => [...current, ...admission.admitted]);
      if (admission.problem) onProblem(admission.problem);
    } catch (failure) {
      onProblem(errorMessage(failure));
    } finally {
      setIsPreparing(false);
    }
  }

  return {
    photos,
    isPreparing,
    canAddMore: photosLeft(photos) > 0 && !isPreparing,
    addFromLibrary: () => addPicked(() => pickLibraryPhotos(photosLeft(photos))),
    addFromCamera: () => addPicked(takePhoto),
    remove: (index) => setPhotos((current) => current.filter((_, at) => at !== index)),
    clear: () => setPhotos([]),
  };
}
