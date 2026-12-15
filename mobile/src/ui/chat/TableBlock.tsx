import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { colors, type } from "../theme";
import { chatSizes, tones } from "./chatTheme";
import { FadedScroller } from "./FadedScroller";
import { InlineText } from "./InlineText";
import type { Cell, CellAlign } from "./markdown/blocks";
import { SelectableText } from "./SelectableText";
import { columnWidths, spreadOver } from "./tableWidths";

interface TableBlockProps {
  aligns: readonly CellAlign[];
  head: readonly Cell[];
  rows: readonly (readonly Cell[])[];
}

interface TableRowProps {
  cells: readonly Cell[];
  aligns: readonly CellAlign[];
  widths: readonly number[];
  isHead?: boolean;
}

const EDGE_INSET = 17;
const CELL_INSET = 9;

function edgeInsets(index: number, count: number) {
  return {
    paddingLeft: index === 0 ? EDGE_INSET : CELL_INSET,
    paddingRight: index === count - 1 ? EDGE_INSET : CELL_INSET,
  };
}

function TableRow({ cells, aligns, widths, isHead = false }: TableRowProps) {
  return (
    <View style={[styles.row, !isHead && styles.bodyRow]}>
      {cells.map((cell, index) => {
        const inset = edgeInsets(index, cells.length);
        const width = widths[index] + inset.paddingLeft + inset.paddingRight;
        return (
          <View key={index} style={[styles.cell, inset, { width }]}>
            <SelectableText
              style={[
                isHead ? styles.headText : styles.cellText,
                !isHead && index === 0 && styles.firstText,
                { textAlign: aligns[index] ?? "left" },
              ]}
            >
              <InlineText nodes={cell} fontSize={type.body.fontSize} codeBackground={tones.cellCode} />
            </SelectableText>
          </View>
        );
      })}
    </View>
  );
}

export function TableBlock({ aligns, head, rows }: TableBlockProps) {
  const { width: windowWidth, fontScale } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);
  const available = measured || windowWidth - (chatSizes.threadInset - chatSizes.wideOutset) * 2;
  const insets = EDGE_INSET * 2 + CELL_INSET * 2 * (head.length - 1);
  const widths = spreadOver(columnWidths({ head, rows }, fontScale), available - insets);

  return (
    <View style={styles.table} onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}>
      <FadedScroller background={tones.tableBackground} label="Table">
        <View>
          <TableRow cells={head} aligns={aligns} widths={widths} isHead />
          {rows.map((cells, index) => (
            <TableRow key={index} cells={cells} aligns={aligns} widths={widths} />
          ))}
        </View>
      </FadedScroller>
    </View>
  );
}

const styles = StyleSheet.create({
  table: { overflow: "hidden", borderRadius: 18, backgroundColor: tones.tableBackground },
  row: { flexDirection: "row" },
  bodyRow: { borderTopWidth: 1, borderTopColor: colors.border },
  cell: { paddingVertical: 11 },
  headText: { ...type.label, lineHeight: 21, color: colors.soft, fontWeight: "500" },
  cellText: { ...type.body, color: tones.reading },
  firstText: { color: colors.bright, fontWeight: "500" },
});
