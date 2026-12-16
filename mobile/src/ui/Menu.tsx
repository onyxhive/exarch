import { createContext, use, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type HostInstance,
} from "react-native";
import { TrueSheetOverlay } from "@lodev09/react-native-true-sheet";
import { KeyboardController } from "react-native-keyboard-controller";
import Animated, { FadeOut, Keyframe } from "react-native-reanimated";
import type { MenuAction } from "./ActionSheet";
import { longPressHaptic } from "./haptics";
import { Icon } from "./Icon";
import {
  MENU_HEADER_HEIGHT,
  MENU_ITEM_HEIGHT,
  MENU_MIN_WIDTH,
  MENU_PADDING,
  menuHeightOf,
  placeMenu,
  type Frame,
} from "./menuPlacement";
import { timings } from "./motion";
import { PressableScale } from "./PressableScale";
import { SheetTopContext } from "./Sheet";
import { colors, motion, radii, shadows, type } from "./theme";

interface OpenMenu {
  readonly anchor: Frame;
  readonly actions: readonly MenuAction[];
  readonly header: string | null;
}

interface MenuControls {
  readonly anchor: RefObject<HostInstance | null>;
  readonly open: () => void;
  readonly openFromLongPress: () => void;
}

const ITEM_RADIUS = radii.menu - MENU_PADDING;
const ITEM_PRESSED_SCALE = 1;
const ICON_SIZE = 21;
const TICK_SIZE = 20;
const TICK_STROKE = 2.4;

const opening = new Keyframe({
  from: { opacity: 0, transform: [{ scale: 0.92 }] },
  to: { opacity: 1, transform: [{ scale: 1 }], easing: timings.menuOpen.easing },
}).duration(motion.durations.menuOpen);
const closing = FadeOut.duration(motion.durations.menuClose);

const MenuContext = createContext<(menu: OpenMenu) => void>(() => undefined);

export const MenuOpenContext = createContext(false);

export function useMenu(actions: readonly MenuAction[], header: string | null = null): MenuControls {
  const showMenu = use(MenuContext);
  const sheetTop = use(SheetTopContext);
  const anchor = useRef<HostInstance>(null);

  function open() {
    anchor.current?.measureInWindow((x, y, width, height) => {
      showMenu({ anchor: { x, y: y + (sheetTop?.current ?? 0), width, height }, actions, header });
    });
  }

  function openFromLongPress() {
    longPressHaptic();
    open();
  }

  return { anchor, open, openFromLongPress };
}

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<OpenMenu | null>(null);

  return (
    <MenuContext value={setMenu}>
      <MenuOpenContext value={menu !== null}>{children}</MenuOpenContext>
      <TrueSheetOverlay>{menu && <MenuPopover menu={menu} onClose={() => setMenu(null)} />}</TrueSheetOverlay>
    </MenuContext>
  );
}

function MenuPopover({ menu, onClose }: { menu: OpenMenu; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [keyboardHeight] = useState(() => KeyboardController.state().height);
  const { isRightAligned, isBelow, ...position } = placeMenu(menu.anchor, {
    width,
    height,
    keyboardHeight,
    menuHeight: menuHeightOf({ itemCount: menu.actions.length, hasHeader: menu.header !== null }),
  });

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  function run(action: MenuAction) {
    onClose();
    action.onPress();
  }

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close menu"
      />
      <Animated.View
        entering={opening}
        exiting={closing}
        style={[
          styles.menu,
          position,
          { transformOrigin: [isRightAligned ? "92%" : "8%", isBelow ? 0 : "100%", 0] },
        ]}
        accessibilityRole="menu"
      >
        <ScrollView contentContainerStyle={styles.items} keyboardShouldPersistTaps="always" bounces={false}>
          {menu.header !== null && (
            <View style={styles.header}>
              <Text style={styles.headerText} numberOfLines={1}>
                {menu.header}
              </Text>
            </View>
          )}
          {menu.actions.map((action) => (
            <MenuItem key={action.label} action={action} onPress={() => run(action)} />
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function MenuItem({ action, onPress }: { action: MenuAction; onPress: () => void }) {
  const { label, icon, isDestructive, isPicked } = action;
  return (
    <PressableScale
      style={styles.item}
      color={colors.menu}
      pressedColor={colors.menuPressed}
      pressedScale={ITEM_PRESSED_SCALE}
      accessibilityRole="menuitem"
      accessibilityState={isPicked === undefined ? undefined : { checked: isPicked }}
      onPress={onPress}
    >
      {icon && <Icon name={icon} size={ICON_SIZE} color={isDestructive ? colors.destructive : colors.text} />}
      <Text style={[styles.label, isDestructive && styles.destructive]} numberOfLines={1}>
        {label}
      </Text>
      {isPicked && <Icon name="check" size={TICK_SIZE} strokeWidth={TICK_STROKE} color={colors.bright} />}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    minWidth: MENU_MIN_WIDTH,
    borderRadius: radii.menu,
    backgroundColor: colors.menu,
    boxShadow: shadows.floating,
  },
  items: { padding: MENU_PADDING },
  header: { height: MENU_HEADER_HEIGHT, justifyContent: "center", paddingHorizontal: 12 },
  headerText: { ...type.label, color: colors.soft },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    height: MENU_ITEM_HEIGHT,
    paddingLeft: 12,
    paddingRight: 14,
    borderRadius: ITEM_RADIUS,
  },
  label: { flex: 1, ...type.rowTitle, color: colors.bright, fontWeight: "500" },
  destructive: { color: colors.destructive },
});
