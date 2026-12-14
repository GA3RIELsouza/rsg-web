import {
  BlendedBusySpinner,
  BusySpinner,
  ContentNode,
  Effect,
  Font,
  Group,
  Label,
  LayoutGroup,
  MaskGroup,
  MultiStyleLabel,
  Poster,
  Rectangle,
  ScrollableText,
  StandardDialog,
  StdDlgButton,
  StdDlgButtonArea,
  StdDlgContentArea,
  StdDlgTextItem,
  StdDlgTitleArea,
  Video,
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

const SCROLLABLE_COPY = [
  "1. Universal SolidJS compilation targets @roku-sdk/solid without browser-DOM lowering.",
  "2. Transaction mutations batch and flush deterministically on preCommit hooks.",
  "3. Non-visual metadata nodes stay in the host tree without attaching stage DOM boxes.",
  "4. Text measurement aligns with @roku-sdk/text-layout using bundled SIL OFL Inter metrics.",
  "5. Focus navigation supports D-pad keys, modal pausing, and ScrollableText vertical scrolling.",
].join("\n");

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
        height={60}
        color={isFocused() ? props.item.accent : "0x1E293BFF"}
        effect={pillEffect}
      />
      <Label
        width={220}
        height={60}
        horizAlign="center"
        vertAlign="center"
        font={<Font size={22} />}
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
          translation={[80, 36]}
          width={960}
          height={48}
          font={<Font uri="font:BoldSystemFontFile" size={38} />}
          color="0xF8FAFCFF"
          text="rsg-web — RSG 2.0 Primitives Showcase"
        />
        <Label
          id="showcase-subtitle"
          translation={[80, 90]}
          width={960}
          height={32}
          font={<Font size={20} />}
          color="0x94A3B8FF"
          text={`Active section: ${selectedPill()} — 1920x1080 clean-room visual verification`}
        />

        <LayoutGroup
          id="focus-pills"
          translation={[1120, 46]}
          layoutDirection="horiz"
          itemSpacings={[28]}
          addItemSpacingAfterChild={false}
        >
          <For each={FOCUS_PILLS}>
            {(item) => <FocusPill item={item} onSelect={setSelectedPill} />}
          </For>
        </LayoutGroup>

        {/* Row 1 Left: Effect (Borders, 4-Corner Radius, Outer Border Padding, Gradients) */}
        <Group id="panel-effects" translation={[80, 148]}>
          <Rectangle width={850} height={310} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={800}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={24} />}
            color="0xE2E8F0FF"
            text="Effect: Borders, 4-Corner Radius & Gradients"
          />

          <LayoutGroup
            id="effects-row"
            translation={[28, 72]}
            layoutDirection="horiz"
            itemSpacings={[32]}
            addItemSpacingAfterChild={false}
          >
            <Group id="effect-outer-border-card">
              <Rectangle width={236} height={206} color="0x1E293BFF" effect={topRoundedEffect}>
                <Rectangle
                  id="unclipped-badge"
                  translation={[164, -14]}
                  width={84}
                  height={30}
                  color="0xF59E0BFF"
                />
                <Label
                  translation={[164, -14]}
                  width={84}
                  height={30}
                  horizAlign="center"
                  vertAlign="center"
                  font={<Font uri="font:BoldSystemFontFile" size={16} />}
                  color="0x0F172AFF"
                  text="NEW"
                />
              </Rectangle>
              <Label
                translation={[14, 146]}
                width={208}
                height={48}
                wrap={true}
                font={<Font size={18} />}
                color="0xCBD5E1FF"
                text="Outer border + unclipped child"
              />
            </Group>

            <Group id="effect-linear-card">
              <Rectangle width={246} height={206} effect={linearGradEffect} />
              <Label
                translation={[16, 158]}
                width={214}
                height={32}
                font={<Font size={20} />}
                color="0xFFFFFFFF"
                text="Linear Gradient"
              />
            </Group>

            <Group id="effect-radial-card">
              <Rectangle width={246} height={206} effect={radialGradEffect} />
              <Label
                translation={[16, 158]}
                width={214}
                height={32}
                font={<Font size={20} />}
                color="0xFFFFFFFF"
                text="Radial Gradient"
              />
            </Group>
          </LayoutGroup>
        </Group>

        {/* Row 1 Right: Label Wrapping/Ellipsization & MultiStyleLabel */}
        <Group id="panel-text" translation={[960, 148]}>
          <Rectangle width={880} height={310} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={832}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={24} />}
            color="0xE2E8F0FF"
            text="Label & MultiStyleLabel: Wrapping, Ellipsis & Inline Styles"
          />

          <LayoutGroup
            id="text-samples"
            translation={[24, 62]}
            layoutDirection="vert"
            itemSpacings={[10]}
            addItemSpacingAfterChild={false}
          >
            <Label
              id="text-wrapped"
              width={832}
              wrap={true}
              maxLines={2}
              lineSpacing={6}
              font={<Font size={20} />}
              color="0xF1F5F9FF"
              text="Wrapped multi-line paragraph powered by @roku-sdk/text-layout rules with exact line spacing and automatic two-line maxLines ellipsization when content exceeds the available vertical box."
            />
            <Label
              id="text-word-ellipsis"
              width={540}
              wrap={false}
              ellipsizeOnBoundary={true}
              font={<Font size={20} />}
              color="0x7DD3FCFF"
              text="Word-boundary ellipsization stops cleanly between whole words instead of slicing mid-token"
            />
            <Label
              id="text-leading-ellipsis"
              width={540}
              wrap={false}
              leadingEllipsis={true}
              font={<Font size={20} />}
              color="0xA7F3D0FF"
              text="prefix/folder/archive/channel/stream/episode-042-final-cut.mp4"
            />
            <Label
              id="text-delimiter-truncate"
              width={540}
              wrap={false}
              truncateOnDelimiter="|"
              font={<Font size={20} />}
              color="0xFDE68AFF"
              text="Documentary | Science | Nature | Astronomy | Spaceflight | History"
            />
            <MultiStyleLabel
              id="text-multistyle"
              width={832}
              wrap={true}
              maxLines={2}
              font={<Font size={20} />}
              color="0xCBD5E1FF"
              drawingStyles={{
                badge: { fontUri: "font:BoldSystemFontFile", fontSize: 20, color: "0xF59E0BFF" },
                accent: { fontUri: "font:BoldSystemFontFile", fontSize: 22, color: "0x38BDF8FF" },
                ok: { fontUri: "font:BoldSystemFontFile", fontSize: 20, color: "0x34D399FF" },
              }}
              text="MultiStyleLabel: <badge>4K HDR</badge> stream with <accent>inline typography</accent> and <ok>safe markup</ok> parsing"
            />
          </LayoutGroup>
        </Group>

        {/* Row 2 Left: Poster Modes & BlendColor Tinting */}
        <Group id="panel-poster" translation={[80, 480]}>
          <Rectangle width={850} height={268} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={800}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={24} />}
            color="0xE2E8F0FF"
            text="Poster: Load Display Modes & BlendColor Tinting"
          />

          <LayoutGroup
            id="poster-row"
            translation={[28, 66]}
            layoutDirection="horiz"
            itemSpacings={[32]}
            addItemSpacingAfterChild={false}
          >
            <Group id="poster-fit-card">
              <Rectangle width={236} height={148} color="0x0F172AFF" />
              <Poster
                id="poster-fit"
                width={236}
                height={148}
                uri="pkg:/images/demo-poster.svg"
                loadDisplayMode="scaleToFit"
              />
              <Label
                translation={[0, 156]}
                width={236}
                height={28}
                horizAlign="center"
                font={<Font size={18} />}
                color="0x94A3B8FF"
                text="scaleToFit"
              />
            </Group>

            <Group id="poster-zoom-card">
              <Rectangle width={236} height={148} color="0x0F172AFF" />
              <Poster
                id="poster-zoom"
                width={236}
                height={148}
                uri="pkg:/images/demo-poster.svg"
                loadDisplayMode="scaleToZoom"
              />
              <Label
                translation={[0, 156]}
                width={236}
                height={28}
                horizAlign="center"
                font={<Font size={18} />}
                color="0x94A3B8FF"
                text="scaleToZoom"
              />
            </Group>

            <Group id="poster-tint-card">
              <Rectangle width={256} height={148} color="0x1E293BFF" />
              <LayoutGroup
                translation={[24, 46]}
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
                translation={[0, 156]}
                width={256}
                height={28}
                horizAlign="center"
                font={<Font size={18} />}
                color="0x94A3B8FF"
                text="blendColor tinting"
              />
            </Group>
          </LayoutGroup>
        </Group>

        {/* Row 2 Right: MaskGroup & Nested LayoutGroup Alignment */}
        <Group id="panel-mask-layout" translation={[960, 480]}>
          <Rectangle width={880} height={268} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={832}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={24} />}
            color="0xE2E8F0FF"
            text="MaskGroup Alpha Fade & Nested LayoutGroup"
          />

          <MaskGroup
            id="showcase-mask"
            translation={[24, 66]}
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
            translation={[24, 200]}
            width={420}
            height={28}
            font={<Font size={18} />}
            color="0x94A3B8FF"
            text="MaskGroup fades horizontal bars cleanly"
          />

          <Group translation={[490, 62]}>
            <Rectangle width={360} height={184} color="0x0F172AFF" />
            <LayoutGroup
              id="nested-center-stack"
              translation={[180, 92]}
              layoutDirection="vert"
              horizAlignment="center"
              vertAlignment="center"
              itemSpacings={[12]}
              addItemSpacingAfterChild={false}
            >
              <Rectangle width={260} height={36} color="0x6366F1FF" />
              <Rectangle width={180} height={36} color="0x0EA5E9FF" />
              <Rectangle width={220} height={36} color="0x10B981FF" />
            </LayoutGroup>
          </Group>
        </Group>

        {/* Row 3 Left: BusySpinner & BlendedBusySpinner */}
        <Group id="panel-spinners" translation={[80, 770]}>
          <Rectangle width={420} height={262} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={372}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={22} />}
            color="0xE2E8F0FF"
            text="BusySpinner & Blended"
          />

          <Group translation={[56, 78]}>
            <BusySpinner
              id="showcase-spinner"
              uri="theme:ActionHudSpinner"
              control="start"
              spinInterval={1.6}
            />
            <Label
              translation={[-16, 134]}
              width={152}
              height={26}
              horizAlign="center"
              font={<Font size={17} />}
              color="0x94A3B8FF"
              text="Ring Fallback"
            />
          </Group>

          <Group translation={[244, 78]}>
            <BlendedBusySpinner
              id="showcase-blended-spinner"
              uri="theme:ActionHudSpinner"
              blendColor="0x38BDF8FF"
              clockwise={false}
              control="start"
              spinInterval={2}
            />
            <Label
              translation={[-16, 134]}
              width={152}
              height={26}
              horizAlign="center"
              font={<Font size={17} />}
              color="0x94A3B8FF"
              text="Blended CCW"
            />
          </Group>
        </Group>

        {/* Row 3 Center: ScrollableText */}
        <Group id="panel-scrollable-text" translation={[524, 770]}>
          <Rectangle width={540} height={262} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={492}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={22} />}
            color="0xE2E8F0FF"
            text="ScrollableText Viewport"
          />

          <Rectangle translation={[24, 62]} width={492} height={178} color="0x0F172AFF" />
          <ScrollableText
            id="showcase-scrollable-text"
            translation={[36, 72]}
            width={468}
            height={158}
            lineSpacing={8}
            font={<Font size={18} />}
            color="0xCBD5E1FF"
            text={SCROLLABLE_COPY}
          />
        </Group>

        {/* Row 3 Right: Non-DRM Video Preview Surface */}
        <Group id="panel-video" translation={[1088, 770]}>
          <Rectangle width={752} height={262} color="0x111827FF" effect={panelEffect} />
          <Label
            translation={[24, 18]}
            width={704}
            height={32}
            font={<Font uri="font:BoldSystemFontFile" size={22} />}
            color="0xE2E8F0FF"
            text="Video Preview Surface (Non-DRM)"
          />

          <Video
            id="showcase-video"
            translation={[24, 60]}
            width={704}
            height={182}
            control="pause"
            seek={45}
            enableUI={true}
            notificationInterval={0}
            content={
              <ContentNode
                url="pkg:/streams/demo-preview.m3u8"
                streamFormat="hls"
                title="Orbit Telemetry Preview"
                length={180}
              />
            }
          />
        </Group>

        {/* Optional StandardDialog overlay (?scene=dialog) */}
        <Show when={dialogOpen()}>
          <StandardDialog
            initialFocusId="dlg-confirm"
            onButtonSelected={() => setDialogOpen(false)}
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
