import { Effect, Font, Group, Label, Rectangle } from "@roku-sdk/components";
import {
  defineFlexGrid,
  fixedFocusStrategy,
  floatingFocusYStrategy,
  type CellRenderProps,
} from "@roku-sdk/flex-grid";
import { createZoomFocusPlugin } from "@roku-sdk/flex-grid/zoom-focus";
import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { RootFocusBoundary } from "@roku-sdk/navigation";
import { createSignal } from "@roku-sdk/solid";

export interface GridSceneProps {
  keyEvent: RemoteKeyEvent | null;
  focusActive: boolean;
  setHandledKeys: (keys: Record<string, boolean>) => void;
}

interface CatalogTile {
  id: string;
  category: string;
  title: string;
  meta: string;
  accent: string;
  surface: string;
}

const DemoGrid = defineFlexGrid<CatalogTile>();

const ROWS: CatalogTile[][] = [
  [
    {
      id: "featured-1",
      category: "FEATURED",
      title: "Orbital Horizon",
      meta: "4K HDR · 1h 48m",
      accent: "0x6366F1FF",
      surface: "0x1E1B4BFF",
    },
    {
      id: "featured-2",
      category: "FEATURED",
      title: "Deep Ocean Signals",
      meta: "HD · 52m",
      accent: "0x0EA5E9FF",
      surface: "0x0C2A42FF",
    },
    {
      id: "featured-3",
      category: "FEATURED",
      title: "Solar Wind Atlas",
      meta: "4K · 1h 12m",
      accent: "0xF59E0BFF",
      surface: "0x3B2308FF",
    },
    {
      id: "featured-4",
      category: "FEATURED",
      title: "Arctic Telemetry",
      meta: "HD · 46m",
      accent: "0x10B981FF",
      surface: "0x0B3227FF",
    },
    {
      id: "featured-5",
      category: "FEATURED",
      title: "Low Earth Relay",
      meta: "4K · 1h 05m",
      accent: "0xEC4899FF",
      surface: "0x3D1230FF",
    },
  ],
  [
    {
      id: "science-1",
      category: "SCIENCE",
      title: "Quantum Optics Lab",
      meta: "S1 E1 · 44m",
      accent: "0x8B5CF6FF",
      surface: "0x241744FF",
    },
    {
      id: "science-2",
      category: "SCIENCE",
      title: "Glacier Core Archive",
      meta: "S1 E2 · 41m",
      accent: "0x06B6D4FF",
      surface: "0x0D303BFF",
    },
    {
      id: "science-3",
      category: "SCIENCE",
      title: "Radio Interferometry",
      meta: "S1 E3 · 48m",
      accent: "0x3B82F6FF",
      surface: "0x13264AFF",
    },
    {
      id: "science-4",
      category: "SCIENCE",
      title: "Botanical Canopies",
      meta: "S1 E4 · 39m",
      accent: "0x22C55EFF",
      surface: "0x10331FFF",
    },
    {
      id: "science-5",
      category: "SCIENCE",
      title: "Volcanic Acoustics",
      meta: "S1 E5 · 50m",
      accent: "0xF97316FF",
      surface: "0x3D1D0BFF",
    },
  ],
  [
    {
      id: "design-1",
      category: "ARCHITECTURE",
      title: "Timber & Light",
      meta: "Documentary · 58m",
      accent: "0xEAB308FF",
      surface: "0x382A09FF",
    },
    {
      id: "design-2",
      category: "ARCHITECTURE",
      title: "Transit Geometries",
      meta: "Documentary · 1h 04m",
      accent: "0x14B8A6FF",
      surface: "0x0B3330FF",
    },
    {
      id: "design-3",
      category: "ARCHITECTURE",
      title: "Acoustic Halls",
      meta: "Documentary · 54m",
      accent: "0xA855F7FF",
      surface: "0x2D1447FF",
    },
    {
      id: "design-4",
      category: "ARCHITECTURE",
      title: "Coastal Bridges",
      meta: "Documentary · 49m",
      accent: "0x38BDF8FF",
      surface: "0x0F2B3FFF",
    },
    {
      id: "design-5",
      category: "ARCHITECTURE",
      title: "Desert Observatories",
      meta: "Documentary · 1h 10m",
      accent: "0xF43F5EFF",
      surface: "0x3F1220FF",
    },
  ],
];

function CatalogTileCell(props: CellRenderProps<CatalogTile>) {
  const cardEffect = (
    <Effect
      borderRadius={16}
      borderWidth={props.focused() ? 4 : 2}
      borderPadding={props.focused() ? 4 : 0}
      borderColor={props.focused() ? "0xF8FAFCFF" : "0x334155FF"}
    />
  );

  const badgeEffect = <Effect borderRadius={6} />;

  return (
    <Group id={`grid-cell-${props.row}-${props.col}`}>
      <Rectangle
        width={props.width}
        height={props.height}
        color={props.item?.surface ?? "0x1E293BFF"}
        effect={cardEffect}
      />
      <Rectangle
        translation={[20, 20]}
        width={148}
        height={30}
        color={props.item?.accent ?? "0x6366F1FF"}
        effect={badgeEffect}
      />
      <Label
        translation={[20, 20]}
        width={148}
        height={30}
        horizAlign="center"
        vertAlign="center"
        font={<Font uri="font:BoldSystemFontFile" size={14} />}
        color="0x0F172AFF"
        text={props.item?.category ?? ""}
      />
      <Label
        translation={[20, 128]}
        width={props.width - 40}
        height={36}
        font={<Font uri="font:BoldSystemFontFile" size={24} />}
        color="0xF8FAFCFF"
        text={props.item?.title ?? ""}
      />
      <Label
        translation={[20, 168]}
        width={props.width - 40}
        height={28}
        font={<Font size={18} />}
        color="0xCBD5E1FF"
        text={props.item?.meta ?? ""}
      />
    </Group>
  );
}

export function GridScene(props: GridSceneProps) {
  const gridFocusId = {};
  const [focusedPos, setFocusedPos] = createSignal<[number, number]>([0, 0]);
  const [selectedTitle, setSelectedTitle] = createSignal("None");

  const zoomPlugin = createZoomFocusPlugin<CatalogTile>({
    focusedScale: 1.0,
    unfocusedScale: 0.9,
    durationSec: 0.12,
  });

  const frameEffect = <Effect borderRadius={20} borderWidth={2} borderColor="0x1E293BFF" />;

  return (
    <RootFocusBoundary
      initialFocus={gridFocusId}
      navigation="vertical"
      keyEvent={props.keyEvent}
      focusActive={props.focusActive}
      setHandledKeys={props.setHandledKeys}
    >
      <Group id="grid-scene-root">
        <Rectangle width={1920} height={1080} color="0x0B1020FF" />

        <Label
          id="grid-title"
          translation={[80, 48]}
          width={1100}
          height={52}
          font={<Font uri="font:BoldSystemFontFile" size={38} />}
          color="0xF8FAFCFF"
          text="rsg-web — @roku-sdk/flex-grid Showcase"
        />
        <Label
          id="grid-subtitle"
          translation={[80, 106]}
          width={1400}
          height={34}
          font={<Font size={22} />}
          color="0x94A3B8FF"
          text="Clipping, pooled cell rendering, smooth scroll, and zoom-focus scale tweens — use Arrow keys & Enter"
        />

        <Rectangle
          translation={[64, 168]}
          width={1792}
          height={760}
          color="0x0F172AFF"
          effect={frameEffect}
        />

        <DemoGrid
          focusId={gridFocusId}
          translation={[88, 192]}
          numRows={ROWS.length}
          numCols={ROWS[0].length}
          cellSize={[380, 224]}
          cellSpacing={[28, 32]}
          enableClipping={true}
          width={1744}
          height={712}
          rows={ROWS}
          smoothScrollConfig={{ msPerStep: 120 }}
          plugins={[zoomPlugin]}
          focus={{
            horizontal: { strategy: fixedFocusStrategy, options: { focusOffset: 0 } },
            vertical: { strategy: floatingFocusYStrategy, options: { focusOffset: 0 } },
          }}
          getCellComponent={() => CatalogTileCell}
          onFocusChanged={(row, col) => setFocusedPos([row, col])}
          onItemSelected={(_row, _col, item) => {
            if (item) {
              setSelectedTitle(item.title);
            }
            return true;
          }}
        />

        <Label
          id="grid-status"
          translation={[80, 964]}
          width={1760}
          height={44}
          font={<Font size={24} />}
          color="0xE2E8F0FF"
          text={`Focused: row ${focusedPos()[0]}, col ${focusedPos()[1]} (${ROWS[focusedPos()[0]]?.[focusedPos()[1]]?.title ?? ""})  |  Selected: ${selectedTitle()}`}
        />
      </Group>
    </RootFocusBoundary>
  );
}
