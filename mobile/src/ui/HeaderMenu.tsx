import { useState } from "react";
import { Platform } from "react-native";
import { IconButton } from "./Button";
import { Icon, type IconName } from "./Icon";
import { Sheet, SheetOption } from "./Sheet";
import { colors } from "./theme";

export interface MenuAction {
  icon: IconName;
  label: string;
  onPress: () => void;
}

interface HeaderMenuProps {
  title: string;
  actions: readonly MenuAction[];
}

const MORE_ICON: IconName = Platform.OS === "android" ? "moreVertical" : "more";

export function HeaderMenu({ title, actions }: HeaderMenuProps) {
  const [isOpen, setIsOpen] = useState(false);

  function run(action: MenuAction) {
    setIsOpen(false);
    action.onPress();
  }

  return (
    <>
      <IconButton icon={MORE_ICON} label="More actions" onPress={() => setIsOpen(true)} />
      <Sheet title={title} isOpen={isOpen} onClose={() => setIsOpen(false)}>
        {actions.map((action) => (
          <SheetOption
            key={action.label}
            label={action.label}
            leading={<Icon name={action.icon} color={colors.mutedForeground} />}
            onPress={() => run(action)}
          />
        ))}
      </Sheet>
    </>
  );
}
