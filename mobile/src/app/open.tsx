import { useCallback } from "react";
import { Keyboard } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { chatLinkTarget, type ChatLinkTarget } from "@/hive/chatLink";
import { useSavedHives } from "@/hive/savedHives";
import { closeOpenSheets } from "@/ui/Sheet";

function ReturnHome() {
  const router = useRouter();
  useFocusEffect(useCallback(() => router.dismissTo("/"), [router]));
  return null;
}

function OpenChat({ hiveId, chatId }: ChatLinkTarget) {
  const router = useRouter();
  useFocusEffect(
    useCallback(() => {
      void closeOpenSheets().then(Keyboard.dismiss);
      router.replace({ pathname: "/[hiveId]/[chatId]", params: { hiveId, chatId } });
    }, [router, hiveId, chatId]),
  );
  return null;
}

export default function OpenChatLink() {
  const params = useLocalSearchParams();
  const target = chatLinkTarget(params, useSavedHives());
  if (!target) return <ReturnHome />;
  return <OpenChat {...target} />;
}
