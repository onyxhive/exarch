import { Fragment, useRef, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import type { Workspace } from "@desktop/types";
import { Icon } from "../Icon";
import { Sheet, SheetOption } from "../Sheet";
import { colors, sizes, space, type } from "../theme";

export interface Place {
  readonly workspaceId: string;
  readonly projectId: string;
}

interface ProjectSheetProps {
  workspaces: readonly Workspace[];
  current: Workspace | null;
  pickedId: string | null;
  isOpen: boolean;
  onPick: (place: Place) => void;
  onClose: () => void;
}

const ICON_SIZE = 23;

function currentFirst(workspaces: readonly Workspace[], current: Workspace | null): Workspace[] {
  const withProjects = workspaces.filter((workspace) => workspace.projects.length > 0);
  return [
    ...withProjects.filter((workspace) => workspace.id === current?.id),
    ...withProjects.filter((workspace) => workspace.id !== current?.id),
  ];
}

export function ProjectSheet({ workspaces, current, pickedId, isOpen, onPick, onClose }: ProjectSheetProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const groups = currentFirst(workspaces, current);

  function pick(place: Place) {
    onClose();
    onPick(place);
  }

  return (
    <Sheet title="Project" isKeptReady isOpen={isOpen} onClose={onClose} scrollableRef={scroller}>
      <ScrollView ref={scroller}>
        {groups.map((workspace) => (
          <Fragment key={workspace.id}>
            {groups.length > 1 && (
              <Text style={styles.workspace} accessibilityRole="header">
                {workspace.name}
              </Text>
            )}
            {workspace.projects.map((project) => (
              <SheetOption
                key={project.id}
                label={project.name}
                leading={<Icon name="folder" size={ICON_SIZE} color={colors.soft} />}
                isSelected={project.id === pickedId}
                onPress={() => pick({ workspaceId: workspace.id, projectId: project.id })}
              />
            ))}
          </Fragment>
        ))}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  workspace: {
    ...type.label,
    color: colors.soft,
    paddingTop: space.md,
    paddingBottom: space.xs,
    paddingHorizontal: sizes.sheetInset,
  },
});
