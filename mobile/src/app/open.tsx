import { Redirect, useLocalSearchParams } from "expo-router";
import { chatLinkTarget } from "@/hive/chatLink";
import { useSavedHives } from "@/hive/savedHives";

export default function OpenChatLink() {
  const params = useLocalSearchParams();
  const target = chatLinkTarget(params, useSavedHives());
  if (!target) return <Redirect href="/" />;
  return <Redirect href={{ pathname: "/[hiveId]/[chatId]", params: { ...target } }} />;
}
