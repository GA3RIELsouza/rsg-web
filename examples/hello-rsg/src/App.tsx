import { Group, Label, LayoutGroup, Rectangle } from "@roku-sdk/components";
import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { onPress, RootFocusBoundary, useFocusable } from "@roku-sdk/navigation";
import { createSignal, For } from "@roku-sdk/solid";

export interface HelloRsgAppProps {
  keyEvent: RemoteKeyEvent | null;
  focusActive: boolean;
  setHandledKeys: (keys: Record<string, boolean>) => void;
}

interface CardItem {
  id: string;
  focusId: object;
  title: string;
  accent: string;
}

const CARDS: CardItem[] = [
  { id: "card-home", focusId: {}, title: "Home", accent: "0x6C47FFFF" },
  { id: "card-browse", focusId: {}, title: "Browse", accent: "0x0EA5E9FF" },
  { id: "card-settings", focusId: {}, title: "Settings", accent: "0x10B981FF" },
];

function FocusCard(props: {
  item: CardItem;
  onSelect: (title: string) => void;
}) {
  const { isFocused, ref } = useFocusable({
    focusId: props.item.focusId,
    onKey: {
      [RemoteKey.Select]: onPress(() => props.onSelect(props.item.title)),
    },
  });

  return (
    <Group ref={ref} id={props.item.id}>
      <Rectangle
        width={480}
        height={280}
        color={isFocused() ? props.item.accent : "0x1F2430FF"}
      />
      <Label
        translation={[0, 110]}
        width={480}
        height={60}
        horizAlign="center"
        vertAlign="center"
        color={isFocused() ? "0xFFFFFFFF" : "0xCBD5E1FF"}
        text={isFocused() ? `[ ${props.item.title} ]` : props.item.title}
      />
    </Group>
  );
}

export function App(props: HelloRsgAppProps) {
  const [selected, setSelected] = createSignal("None");

  return (
    <RootFocusBoundary
      initialFocus={CARDS[0].focusId}
      navigation="horizontal"
      keyEvent={props.keyEvent}
      focusActive={props.focusActive}
      setHandledKeys={props.setHandledKeys}
    >
      <Group id="root-scene">
        <Rectangle id="backdrop" width={1920} height={1080} color="0x0F1117FF" />
        <Label
          id="title"
          translation={[160, 120]}
          width={1600}
          height={72}
          color="0xF8FAFCFF"
          text="rsg-web — Hello RSG 2.0"
        />
        <Label
          id="subtitle"
          translation={[160, 200]}
          width={1600}
          height={48}
          color="0x94A3B8FF"
          text="Use Left / Right arrows to move focus, Enter (OK) to select, and F12 to toggle the Dev HUD."
        />
        <LayoutGroup
          id="card-row"
          translation={[960, 500]}
          layoutDirection="horiz"
          horizAlignment="center"
          vertAlignment="center"
          itemSpacings={[60]}
          addItemSpacingAfterChild={false}
        >
          <For each={CARDS}>
            {(item) => <FocusCard item={item} onSelect={setSelected} />}
          </For>
        </LayoutGroup>
        <Label
          id="status"
          translation={[160, 740]}
          width={1600}
          height={56}
          color="0xE2E8F0FF"
          text={`Last selected: ${selected()}`}
        />
      </Group>
    </RootFocusBoundary>
  );
}
