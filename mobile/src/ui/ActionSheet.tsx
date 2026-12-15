import { useRef, type ComponentRef } from "react";
import { ScrollView } from "react-native";
import { Icon, type IconName } from "./Icon";
import { Sheet, SheetOption } from "./Sheet";
import { colors } from "./theme";

export interface MenuAction {
  label: string;
  icon?: IconName;
  isDestructive?: boolean;
  isPicked?: boolean;
  onPress: () => void;
}

interface ActionSheetProps {
  title?: string;
  actions: readonly MenuAction[];
  isOpen: boolean;
  isKeptReady?: boolean;
  onClose: () => void;
}

const ICON_SIZE = 23;

export function ActionSheet({ title, actions, isOpen, isKeptReady, onClose }: ActionSheetProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);

  function run(action: MenuAction) {
    onClose();
    action.onPress();
  }

  return (
    <Sheet title={title} isOpen={isOpen} isKeptReady={isKeptReady} onClose={onClose} scrollableRef={scroller}>
      <ScrollView ref={scroller}>
        {actions.map((action) => (
          <SheetOption
            key={action.label}
            label={action.label}
            leading={
              action.icon && (
                <Icon
                  name={action.icon}
                  size={ICON_SIZE}
                  color={action.isDestructive ? colors.destructive : colors.soft}
                />
              )
            }
            isSelected={action.isPicked}
            isDestructive={action.isDestructive}
            onPress={() => run(action)}
          />
        ))}
      </ScrollView>
    </Sheet>
  );
}
