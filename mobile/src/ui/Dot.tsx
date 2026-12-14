import { View } from "react-native";

const DOT_SIZE = 8;

export function Dot({ color }: { color: string }) {
  return <View style={{ width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2, backgroundColor: color }} />;
}
