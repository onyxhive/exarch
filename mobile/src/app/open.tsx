import { useCallback } from "react";
import { Keyboard } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRoute, useRouter } from "expo-router";
import { chatLinkTarget, isChatUnder, type ChatLinkTarget } from "@/hive/chatLink";
import { useSavedHives } from "@/hive/savedHives";
import { closeOpenSheets } from "@/ui/Sheet";

function ReturnHome() {
  const router = useRouter();
  useFocusEffect(useCallback(() => router.dismissTo("/"), [router]));
  return null;
}

function OpenChat({ hiveId, chatId }: ChatLinkTarget) {
  const router = useRouter();
  const navigation = useNavigation();
  const { key } = useRoute();
  useFocusEffect(
    useCallback(() => {
      const sheetsClosed = closeOpenSheets();
      if (isChatUnder(key, { hiveId, chatId }, navigation.getState()?.routes ?? [])) {
        router.back();
        return;
      }
      void sheetsClosed.then(Keyboard.dismiss);
      router.replace({ pathname: "/[hiveId]/[chatId]", params: { hiveId, chatId } });
    }, [router, navigation, key, hiveId, chatId]),
  );
  return null;
}

export default function OpenChatLink() {
  const params = useLocalSearchParams();
  const target = chatLinkTarget(params, useSavedHives());
  if (!target) return <ReturnHome />;
  return <OpenChat {...target} />;
}
