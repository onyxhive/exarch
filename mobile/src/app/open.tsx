import { useCallback } from "react";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { chatLinkTarget } from "@/hive/chatLink";
import { useSavedHives } from "@/hive/savedHives";

function ReturnHome() {
  const router = useRouter();
  useFocusEffect(useCallback(() => router.dismissTo("/"), [router]));
  return null;
}

export default function OpenChatLink() {
  const params = useLocalSearchParams();
  const target = chatLinkTarget(params, useSavedHives());
  if (!target) return <ReturnHome />;
  return <Redirect href={{ pathname: "/[hiveId]/[chatId]", params: { ...target } }} />;
}
