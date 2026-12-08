import {
  Effect,
  Font,
  Group,
  Label,
  LayoutGroup,
  MaskGroup,
  Poster,
  Rectangle,
  StandardDialog,
  StdDlgButton,
  StdDlgButtonArea,
  StdDlgContentArea,
  StdDlgTextItem,
  StdDlgTitleArea,
} from "@roku-sdk/components";
import { RemoteKey, type RemoteKeyEvent } from "@roku-sdk/interfaces";
import { onPress, RootFocusBoundary, useFocusable } from "@roku-sdk/navigation";
import { createSignal, For, Show } from "@roku-sdk/solid";

export interface ShowcaseSceneProps {
  keyEvent: RemoteKeyEvent | null;
  focusActive: boolean;
  setHandledKeys: (keys: Record<string, boolean>) => void;
  showDialog?: boolean;
}

interface FocusPillItem {
  id: string;
  focusId: object;
  label: string;
  accent: string;
}

const FOCUS_PILLS: FocusPillItem[] = [
  { id: "pill-overview", focusId: {}, label: "Overview", accent: "0x6366F1FF" },
  { id: "pill-layout", focusId: {}, label: "Layout", accent: "0x0EA5E9FF" },
  { id: "pill-text", focusId: {}, label: "Typography", accent: "0x10B981FF" },
];

function FocusPill(props: { item: FocusPillItem; onSelect: (label: string) => void }) {
  const { isFocused, ref } = useFocusable({
    focusId: props.item.focusId,
    onKey: {
      [RemoteKey.Select]: onPress(() => props.onSelect(props.item.label)),
    },
  });

  const pillEffect = (
    <Effect
      borderRadius={12}
      borderWidth={isFocused() ? 4 : 2}
      borderPadding={isFocused() ? 4 : 0}
      borderColor={isFocused() ? "0xF8FAFCFF" : "0x334155FF"}
    />
  );

  return (
    <Group ref={ref} id={props.item.id}>
      <Rectangle
        width={220}
        height={64}
        color={isFocused() ? props.item.accent : "0x1E293BFF"}
        effect={pillEffect}
      />
      <Label
        width={220}
        height={64}
        horizAlign="center"
        vertAlign="center"
        font={<Font size={24} />}
        color="0xF8FAFCFF"
        text={props.item.label}
      />
    </Group>
  );
}

export function ShowcaseScene(props: ShowcaseSceneProps) {
  const [selectedPill, setSelectedPill] = createSignal("Overview");
  const [dialogOpen, setDialogOpen] = createSignal(Boolean(props.showDialog));

  const panelEffect = (
    <Effect borderRadius={16} borderWidth={2} borderColor="0x334155FF" />
  );
  const topRoundedEffect = (
    <Effect
      borderRadius={[16, 16, 0, 0]}
      borderWidth={3}
      borderPadding={4}
      borderColor="0x38BDF8FF"
    />
  );
  const linearGradEffect = (
    <Effect
      borderRadius={12}
      gradientStyle="linear"
      gradientAngle={135}
      gradientColors={["0x6366F1FF", "0xEC4899FF"]}
    />
  );
  const radialGradEffect = (
    <Effect
      borderRadius={12}
      gradientStyle="radial"
      gradientColors={["0x22D3EEFF", "0x0F172AFF"]}
    />
  );

  return (
    <RootFocusBoundary
      initialFocus={FOCUS_PILLS[0].focusId}
      navigation="horizontal"
      keyEvent={props.keyEvent}
      focusActive={props.focusActive}
      setHandledKeys={props.setHandledKeys}
    >
      <Group id="showcase-root">
        <Rectangle id="showcase-bg" width={1920} height={1080} color="0x0B1020FF" />

        {/* Header + Focusable LayoutGroup Pills */}
        <Label
          id="showcase-title"
          translation={[80, 48]}
          width={960}
          height={56}
          font={<Font size={40} />}
          color="0xF8FAFCFF"
          text="rsg-web — RSG 2.0 Primitives Showcase"
        />
        <Label
          id="showcase-subtitle"
          translation={[80, 104]}
          width={960}
          height={36}
          font={<Font size={22} />}
          color="0x94A3B8FF"
          text={`Active section: ${selectedPill()} — 1920x1080 clean-room visual verification`}
        />

        <LayoutGroup
          id="focus-pills"
          translation={[1120, 62]}
          layoutDirection="horiz"
          itemSpacings={[28]}
          addItemSpacingAfterChild={false}
        >
          <For each={FOCUS_PILLS}>
            {(item) => <FocusPill item={item} onSelect={setSelectedPill} />}
          </For>
        </LayoutGroup>

        {/* Panel 1: Effects (Borders, 4-Corner Radius, Outer Border Padding, Gradients) */}
        <Group id="panel-effects" translation={[80, 180]}>
          <Rectangle width={840} height={380} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[28, 22]}
            width={780}
            height={36}
            font={<Font size={26} />}
            color="0xE2E8F0FF"
            text="Effect: Borders, 4-Corner Radius & Gradients"
          />

          <LayoutGroup
            id="effects-row"
            translation={[28, 86]}
            layoutDirection="horiz"
            itemSpacings={[32]}
            addItemSpacingAfterChild={false}
          >
            <Group id="effect-outer-border-card">
              <Rectangle width={230} height={240} color="0x1E293BFF" effect={topRoundedEffect}>
                <Rectangle
                  id="unclipped-badge"
                  translation={[160, -14]}
                  width={84}
                  height={32}
                  color="0xF59E0BFF"
                />
                <Label
                  translation={[160, -14]}
                  width={84}
                  height={32}
                  horizAlign="center"
                  vertAlign="center"
                  font={<Font size={18} />}
                  color="0x0F172AFF"
                  text="NEW"
                />
              </Rectangle>
              <Label
                translation={[16, 170]}
                width={198}
                height={52}
                wrap={true}
                font={<Font size={20} />}
                color="0xCBD5E1FF"
                text="Outer border + unclipped child"
              />
            </Group>

            <Group id="effect-linear-card">
              <Rectangle width={240} height={240} effect={linearGradEffect} />
              <Label
                translation={[16, 184]}
                width={208}
                height={36}
                font={<Font size={22} />}
                color="0xFFFFFFFF"
                text="Linear Gradient"
              />
            </Group>

            <Group id="effect-radial-card">
              <Rectangle width={240} height={240} effect={radialGradEffect} />
              <Label
                translation={[16, 184]}
                width={208}
                height={36}
                font={<Font size={22} />}
                color="0xFFFFFFFF"
                text="Radial Gradient"
              />
            </Group>
          </LayoutGroup>
        </Group>

        {/* Panel 2: High-Fidelity Text Layout & Ellipsization */}
        <Group id="panel-text" translation={[960, 180]}>
          <Rectangle width={880} height={380} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[28, 22]}
            width={820}
            height={36}
            font={<Font size={26} />}
            color="0xE2E8F0FF"
            text="Label: Wrapping, Line Spacing & Ellipsization"
          />

          <LayoutGroup
            id="text-samples"
            translation={[28, 76]}
            layoutDirection="vert"
            itemSpacings={[18]}
            addItemSpacingAfterChild={false}
          >
            <Label
              id="text-wrapped"
              width={820}
              wrap={true}
              maxLines={2}
              lineSpacing={10}
              font={<Font size={24} />}
              color="0xF1F5F9FF"
              text="Wrapped multi-line paragraph powered by @roku-sdk/text-layout rules with exact line spacing and automatic two-line maxLines ellipsization when content exceeds the available vertical box."
            />
            <Label
              id="text-word-ellipsis"
              width={520}
              wrap={false}
              ellipsizeOnBoundary={true}
              font={<Font size={24} />}
              color="0x7DD3FCFF"
              text="Word-boundary ellipsization stops cleanly between whole words instead of slicing mid-token"
            />
            <Label
              id="text-leading-ellipsis"
              width={520}
              wrap={false}
              leadingEllipsis={true}
              font={<Font size={24} />}
              color="0xA7F3D0FF"
              text="prefix/folder/archive/channel/stream/episode-042-final-cut.mp4"
            />
            <Label
              id="text-delimiter-truncate"
              width={520}
              wrap={false}
              truncateOnDelimiter="|"
              font={<Font size={24} />}
              color="0xFDE68AFF"
              text="Documentary | Science | Nature | Astronomy | Spaceflight | History"
            />
            <Label
              id="text-tabular"
              width={520}
              wrap={false}
              monospacedDigits={true}
              font={<Font size={24} />}
              color="0xC4B5FDFF"
              text="Tabular timecode: 01:24:59 / 02:00:00"
            />
          </LayoutGroup>
        </Group>

        {/* Panel 3: Poster Modes & BlendColor Tinting */}
        <Group id="panel-poster" translation={[80, 600]}>
          <Rectangle width={840} height={400} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[28, 22]}
            width={780}
            height={36}
            font={<Font size={26} />}
            color="0xE2E8F0FF"
            text="Poster: Load Display Modes & BlendColor Tinting"
          />

          <LayoutGroup
            id="poster-row"
            translation={[28, 84]}
            layoutDirection="horiz"
            itemSpacings={[32]}
            addItemSpacingAfterChild={false}
          >
            <Group id="poster-fit-card">
              <Rectangle width={230} height={220} color="0x0F172AFF" />
              <Poster
                id="poster-fit"
                width={230}
                height={220}
                uri="pkg:/images/demo-poster.svg"
                loadDisplayMode="scaleToFit"
              />
              <Label
                translation={[0, 232]}
                width={230}
                height={32}
                horizAlign="center"
                font={<Font size={20} />}
                color="0x94A3B8FF"
                text="scaleToFit"
              />
            </Group>

            <Group id="poster-zoom-card">
              <Rectangle width={230} height={220} color="0x0F172AFF" />
              <Poster
                id="poster-zoom"
                width={230}
                height={220}
                uri="pkg:/images/demo-poster.svg"
                loadDisplayMode="scaleToZoom"
              />
              <Label
                translation={[0, 232]}
                width={230}
                height={32}
                horizAlign="center"
                font={<Font size={20} />}
                color="0x94A3B8FF"
                text="scaleToZoom"
              />
            </Group>

            <Group id="poster-tint-card">
              <Rectangle width={260} height={220} color="0x1E293BFF" />
              <LayoutGroup
                translation={[26, 78]}
                layoutDirection="horiz"
                itemSpacings={[20]}
                addItemSpacingAfterChild={false}
              >
                <Poster
                  id="tint-amber"
                  width={56}
                  height={56}
                  uri="pkg:/images/demo-icon.svg"
                  loadDisplayMode="scaleToFit"
                  blendColor="0xF59E0BFF"
                />
                <Poster
                  id="tint-cyan"
                  width={56}
                  height={56}
                  uri="pkg:/images/demo-icon.svg"
                  loadDisplayMode="scaleToFit"
                  blendColor="0x38BDF8FF"
                />
                <Poster
                  id="tint-rose"
                  width={56}
                  height={56}
                  uri="pkg:/images/demo-icon.svg"
                  loadDisplayMode="scaleToFit"
                  blendColor="0xF43F5EFF"
                />
              </LayoutGroup>
              <Label
                translation={[0, 232]}
                width={260}
                height={32}
                horizAlign="center"
                font={<Font size={20} />}
                color="0x94A3B8FF"
                text="blendColor tinting"
              />
            </Group>
          </LayoutGroup>
        </Group>

        {/* Panel 4: MaskGroup & Nested LayoutGroup Alignment */}
        <Group id="panel-mask-layout" translation={[960, 600]}>
          <Rectangle width={880} height={400} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[28, 22]}
            width={820}
            height={36}
            font={<Font size={26} />}
            color="0xE2E8F0FF"
            text="MaskGroup Alpha Fade & Nested LayoutGroup"
          />

          <MaskGroup
            id="showcase-mask"
            translation={[28, 84]}
            maskUri="pkg:/images/demo-mask.svg"
            maskSize={[420, 120]}
          >
            <LayoutGroup
              layoutDirection="horiz"
              itemSpacings={[12]}
              addItemSpacingAfterChild={false}
            >
              <Rectangle width={96} height={120} color="0xEF4444FF" />
              <Rectangle width={96} height={120} color="0xF59E0BFF" />
              <Rectangle width={96} height={120} color="0x10B981FF" />
              <Rectangle width={96} height={120} color="0x3B82F6FF" />
            </LayoutGroup>
          </MaskGroup>

          <Label
            translation={[28, 224]}
            width={420}
            height={32}
            font={<Font size={20} />}
            color="0x94A3B8FF"
            text="MaskGroup fades horizontal bars cleanly"
          />

          {/* Centered vertical LayoutGroup inside a highlighted anchor frame */}
          <Group translation={[490, 84]}>
            <Rectangle width={360} height={272} color="0x0F172AFF" />
            <LayoutGroup
              id="nested-center-stack"
              translation={[180, 136]}
              layoutDirection="vert"
              horizAlignment="center"
              vertAlignment="center"
              itemSpacings={[14]}
              addItemSpacingAfterChild={false}
            >
              <Rectangle width={260} height={46} color="0x6366F1FF" />
              <Rectangle width={180} height={46} color="0x0EA5E9FF" />
              <Rectangle width={220} height={46} color="0x10B981FF" />
            </LayoutGroup>
          </Group>
        </Group>

        {/* Optional StandardDialog overlay (?scene=dialog) */}
        <Show when={dialogOpen()}>
          <StandardDialog
            initialFocusId="dlg-confirm"
            onWasClosed={() => setDialogOpen(false)}
          >
            <StdDlgTitleArea primaryTitle="Confirm Preview Action" />
            <StdDlgContentArea>
              <StdDlgTextItem text="StandardDialog overlay renders with keyboard-accessible focus and pauses background focus." />
            </StdDlgContentArea>
            <StdDlgButtonArea>
              <StdDlgButton id="dlg-confirm" text="Continue" />
              <StdDlgButton id="dlg-cancel" text="Cancel" />
            </StdDlgButtonArea>
          </StandardDialog>
        </Show>
      </Group>
    </RootFocusBoundary>
  );
}
