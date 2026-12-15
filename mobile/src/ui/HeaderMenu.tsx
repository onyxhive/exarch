import { useState } from "react";
import { ActionSheet, type MenuAction } from "./ActionSheet";
import { IconButton } from "./Button";

interface HeaderMenuProps {
  title: string;
  actions: readonly MenuAction[];
}

export function HeaderMenu({ title, actions }: HeaderMenuProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <IconButton icon="more" label="More actions" onPress={() => setIsOpen(true)} />
      <ActionSheet title={title} actions={actions} isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
