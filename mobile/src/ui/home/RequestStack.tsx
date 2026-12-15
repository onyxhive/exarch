import { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { Chat } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { usePendingRequest } from "@/hive/usePendingRequest";
import { lightHaptic } from "@/ui/haptics";
import { timings } from "@/ui/motion";
import { isPastThreshold, shouldCommitSwipe } from "@/ui/swipeDecision";
import { colors, radii, shadows, space } from "@/ui/theme";
import type { RequestActions } from "./requestActions";
import { RequestBody } from "./RequestBody";
import { RequestTitle } from "./RequestTitle";

type Direction = -1 | 1;

interface Leaving {
  readonly chat: Chat;
  readonly direction: Direction;
  readonly settleWhenGone: (() => void) | null;
}

interface RequestStackProps extends RequestActions {
  chats: readonly Chat[];
  client: HiveClient;
  projectNames: ReadonlyMap<string, string>;
  now: number;
  isOnline: boolean;
  skipCount: number;
  onSkip: (chat: Chat) => void;
}

interface StackCardProps extends RequestActions {
  chat: Chat;
  client: HiveClient;
  project: string;
  now: number;
  isOnline: boolean;
  canSwipe: boolean;
  isRising: boolean;
  exit: Direction | null;
  isGhost: boolean;
  onSwipe: (direction: Direction) => void;
  onGone: () => void;
}

const DRAG_START = 8;
const SWIPE_AREA = { left: -24, right: -24 };
const SWIPE_STARTS: [number, number] = [-DRAG_START, DRAG_START];
const EXIT_RATIO = 1.12;
const EXIT_TILT = 3;
const DRAG_TILT = 0.012;
const LEAVING_OPACITY = 0.6;
const WAITING_SCALE = 0.955;
const WAITING_OFFSET = 9;
const BACK_CARD_TOP = 14;
const MIDDLE_INSET = 14;
const BACK_INSET = 28;
const DEEP_STACK = 3;

function StackCard({
  chat,
  client,
  project,
  now,
  isOnline,
  canSwipe,
  isRising,
  exit,
  isGhost,
  onSwipe,
  onGone,
  ...actions
}: StackCardProps) {
  const { width } = useWindowDimensions();
  const { request: pending, isCurrent } = usePendingRequest(client, chat);
  const [shownRequest, setShownRequest] = useState(pending);
  const request = exit === null ? pending : shownRequest;
  const offset = useSharedValue(0);
  const leaving = useSharedValue(0);
  const rise = useSharedValue(isRising ? 0 : 1);
  const isArmed = useSharedValue(false);

  if (exit === null && pending !== shownRequest) setShownRequest(pending);

  useEffect(() => {
    rise.set(withTiming(1, timings.reorder));
  }, [rise]);

  useEffect(() => {
    if (exit === null) {
      leaving.set(0);
      offset.set(withTiming(0, timings.settle));
      return;
    }
    leaving.set(withTiming(exit, timings.settle));
    offset.set(
      withTiming(exit * width * EXIT_RATIO, timings.settle, (isFinished) => {
        if (isFinished) scheduleOnRN(onGone);
      }),
    );
  }, [exit, width, leaving, offset]);

  const pan = usePanGesture({
    enabled: canSwipe && exit === null,
    activeOffsetX: SWIPE_STARTS,
    failOffsetY: SWIPE_STARTS,
    hitSlop: SWIPE_AREA,
    onUpdate: (event) => {
      "worklet";
      offset.set(event.translationX);
      const isPast = isPastThreshold(-Math.abs(event.translationX));
      if (isPast && !isArmed.get()) scheduleOnRN(lightHaptic);
      isArmed.set(isPast);
    },
    onDeactivate: (event) => {
      "worklet";
      const direction = offset.get() < 0 ? -1 : 1;
      isArmed.set(false);
      if (!event.canceled && shouldCommitSwipe(-Math.abs(offset.get()), -event.velocityX * direction)) {
        scheduleOnRN(onSwipe, direction);
        return;
      }
      offset.set(withTiming(0, timings.settle));
    },
  });

  const moving = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(leaving.get()), [0, 1], [1, LEAVING_OPACITY]),
    transform: [
      { translateX: offset.get() },
      { translateY: interpolate(rise.get(), [0, 1], [WAITING_OFFSET, 0]) },
      { rotate: `${leaving.get() === 0 ? offset.get() * DRAG_TILT : leaving.get() * EXIT_TILT}deg` },
      { scale: interpolate(rise.get(), [0, 1], [WAITING_SCALE, 1]) },
    ],
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[styles.card, styles.front, isGhost && styles.ghost, moving]}
        pointerEvents={exit === null ? "auto" : "none"}
        aria-hidden={exit !== null}
      >
        <RequestTitle chat={chat} now={now} onOpen={actions.onOpen} />
        <RequestBody
          chat={chat}
          project={project}
          request={request}
          isCurrent={isCurrent || exit !== null}
          isOnline={isOnline}
          {...actions}
        />
      </Animated.View>
    </GestureDetector>
  );
}

function RequestPreload({ client, chat }: { client: HiveClient; chat: Chat }) {
  usePendingRequest(client, chat);
  return null;
}

export function RequestStack({
  chats,
  client,
  projectNames,
  now,
  isOnline,
  skipCount,
  onSkip,
  onOpen,
  onDecide,
  onAnswer,
}: RequestStackProps) {
  const [front, next] = chats;
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [shown, setShown] = useState({ front, skipCount });
  const isFrontLeaving = leaving !== null && leaving.chat.id === front.id && leaving.settleWhenGone !== null;
  const ghost = leaving !== null && leaving.chat.id !== front.id ? leaving : null;

  if (shown.front !== front || shown.skipCount !== skipCount) {
    const isSkipped = shown.skipCount !== skipCount && shown.front.id !== front.id;
    if (isSkipped && leaving?.chat.id !== shown.front.id) {
      setLeaving({ chat: shown.front, direction: -1, settleWhenGone: null });
    }
    setShown({ front, skipCount });
  }

  function send(chat: Chat, direction: Direction, settle: () => void) {
    if (!next) return setLeaving({ chat, direction, settleWhenGone: settle });
    setLeaving({ chat, direction, settleWhenGone: null });
    settle();
  }

  function finishLeaving(chat: Chat) {
    if (leaving?.chat.id !== chat.id) return;
    leaving.settleWhenGone?.();
    setLeaving(null);
  }

  const cardOf = (chat: Chat, exit: Direction | null, isGhost: boolean) => (
    <StackCard
      key={chat.id}
      chat={chat}
      client={client}
      project={projectNames.get(chat.projectId) ?? ""}
      now={now}
      isOnline={isOnline}
      canSwipe={chats.length > 1}
      isRising={leaving !== null}
      exit={exit}
      isGhost={isGhost}
      onSwipe={(direction) => send(chat, direction, () => onSkip(chat))}
      onGone={() => finishLeaving(chat)}
      onOpen={onOpen}
      onDecide={(answered, requestId, decision) =>
        send(answered, decision === "deny" ? -1 : 1, () => onDecide(answered, requestId, decision))
      }
      onAnswer={(answered, requestId, answers) => send(answered, 1, () => onAnswer(answered, requestId, answers))}
    />
  );

  return (
    <View
      style={[styles.stack, chats.length === 2 && styles.two, chats.length >= DEEP_STACK && styles.three]}
      accessibilityLabel={chats.length > 1 ? `${chats.length} chats wait for you` : undefined}
    >
      {chats.length >= DEEP_STACK && <View style={[styles.behind, styles.back]} />}
      {chats.length > 1 && (
        <View style={[styles.behind, styles.middle, chats.length >= DEEP_STACK && styles.middleRaised]} />
      )}
      {cardOf(front, isFrontLeaving ? leaving.direction : null, false)}
      {ghost && cardOf(ghost.chat, ghost.direction, true)}
      {next && <RequestPreload client={client} chat={next} />}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { marginHorizontal: space.gutter },
  two: { paddingBottom: 9 },
  three: { paddingBottom: 17 },
  card: {
    paddingTop: space.gutter,
    paddingBottom: 14,
    paddingHorizontal: 14,
    borderRadius: radii.request,
    boxShadow: shadows.raised,
  },
  front: { backgroundColor: colors.stackFront },
  ghost: { position: "absolute", top: 0, left: 0, right: 0 },
  behind: {
    position: "absolute",
    top: BACK_CARD_TOP,
    bottom: 0,
    borderRadius: radii.request,
    boxShadow: shadows.raised,
  },
  middle: { left: MIDDLE_INSET, right: MIDDLE_INSET, backgroundColor: colors.stackMiddle },
  middleRaised: { bottom: 9 },
  back: { left: BACK_INSET, right: BACK_INSET, backgroundColor: colors.stackBack },
});
