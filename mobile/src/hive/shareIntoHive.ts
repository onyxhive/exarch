import { useEffect } from "react";
import { router } from "expo-router";
import { ShareIntentModule, useShareIntent } from "expo-share-intent";
import { savedHives } from "./savedHives";
import { sharedPrompt, shareRoute } from "./sharedText";

const SHARE_OPTIONS = { disabled: ShareIntentModule === null, resetOnBackground: true };

export function useShareIntoHive(): void {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent(SHARE_OPTIONS);

  useEffect(() => {
    if (!hasShareIntent) return;
    const prompt = sharedPrompt(shareIntent);
    resetShareIntent();
    if (prompt) router.push(shareRoute(prompt, savedHives()));
  }, [hasShareIntent, shareIntent, resetShareIntent]);
}
