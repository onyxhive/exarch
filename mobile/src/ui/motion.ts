import { Easing } from "react-native-reanimated";
import { motion } from "./theme";

const { durations, curves } = motion;

export const easings = {
  out: Easing.bezier(...curves.out),
  inOut: Easing.bezier(...curves.inOut),
  drawer: Easing.bezier(...curves.drawer),
};

export const timings = {
  press: { duration: durations.press, easing: easings.out },
  menuOpen: { duration: durations.menuOpen, easing: easings.out },
  slideOff: { duration: durations.slideOff, easing: easings.out },
  fadeIn: { duration: durations.fadeIn, easing: easings.out },
  settle: { duration: durations.settle, easing: easings.out },
  reorder: { duration: durations.reorder, easing: easings.drawer },
};
