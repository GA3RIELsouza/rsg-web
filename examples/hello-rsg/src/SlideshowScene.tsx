import { Effect, Font, Group, Label, Rectangle } from "@roku-sdk/components";
import type { RemoteKeyEvent } from "@roku-sdk/interfaces";
import { RootFocusBoundary } from "@roku-sdk/navigation";
import {
  DefaultChevrons,
  DefaultDotIndicator,
  defineSlideshow,
  FocusableSlide,
} from "@roku-sdk/slideshow";
import { createSignal } from "@roku-sdk/solid";

export interface SlideshowSceneProps {
  keyEvent: RemoteKeyEvent | null;
  focusActive: boolean;
  setHandledKeys: (keys: Record<string, boolean>) => void;
}

interface HeroSlide {
  id: string;
  tag: string;
  title: string;
  description: string;
  gradient: [string, string];
  badgeColor: string;
}

const SLIDES: HeroSlide[] = [
  {
    id: "slide-1",
    tag: "FEATURED SHOWCASE",
    title: "Aurora Borealis Expedition",
    description:
      "Follow high-latitude atmospheric sensors capturing geomagnetic storms in ultra-wide 4K.",
    gradient: ["0x312E81FF", "0x0F172AFF"],
    badgeColor: "0x6366F1FF",
  },
  {
    id: "slide-2",
    tag: "LIVE TELEMETRY",
    title: "Pacific Current Observatory",
    description:
      "Autonomous buoys and deep-sea gliders chart thermal layers across the open Pacific.",
    gradient: ["0x0C4A6EFF", "0x0F172AFF"],
    badgeColor: "0x38BDF8FF",
  },
  {
    id: "slide-3",
    tag: "ORIGINAL SERIES",
    title: "Soundscapes of Timber",
    description:
      "Acousticians and luthiers trace resonance from mountain spruce forests to concert stages.",
    gradient: ["0x065F46FF", "0x0F172AFF"],
    badgeColor: "0x10B981FF",
  },
  {
    id: "slide-4",
    tag: "CURATED ARCHIVE",
    title: "Celestial Cartography",
    description:
      "High-altitude desert observatories map infrared star nurseries across the southern sky.",
    gradient: ["0x701A75FF", "0x0F172AFF"],
    badgeColor: "0xEC4899FF",
  },
];

const DemoSlideshow = defineSlideshow<HeroSlide>();

export function SlideshowScene(props: SlideshowSceneProps) {
  const slideshowFocusId = {};
  const [activeIndex, setActiveIndex] = createSignal(0);
  const [selectedSlide, setSelectedSlide] = createSignal("None");

  const badgeEffect = <Effect borderRadius={8} />;

  return (
    <RootFocusBoundary
      initialFocus={slideshowFocusId}
      navigation="horizontal"
      keyEvent={props.keyEvent}
      focusActive={props.focusActive}
      setHandledKeys={props.setHandledKeys}
    >
      <Group id="slideshow-scene-root">
        <Rectangle width={1920} height={1080} color="0x0B1020FF" />

        <Label
          id="slideshow-title"
          translation={[80, 48]}
          width={1200}
          height={52}
          font={<Font uri="font:BoldSystemFontFile" size={38} />}
          color="0xF8FAFCFF"
          text="rsg-web — @roku-sdk/slideshow Showcase"
        />
        <Label
          id="slideshow-subtitle"
          translation={[80, 106]}
          width={1400}
          height={34}
          font={<Font size={22} />}
          color="0x94A3B8FF"
          text="Hero carousel with DefaultChevrons, DefaultDotIndicator, and tweened strip navigation — use Left / Right & Enter"
        />

        <DemoSlideshow
          focusId={slideshowFocusId}
          slideCount={SLIDES.length}
          items={SLIDES}
          slideWidth={1360}
          slideHeight={600}
          margin={48}
          translation={[280, 200]}
          animation={{ durationSec: 0.15 }}
          chevrons={DefaultChevrons}
          dots={DefaultDotIndicator}
          onSlideChange={(index) => setActiveIndex(index)}
          onSelect={(_index, item) => {
            if (item) {
              setSelectedSlide(item.title);
            }
          }}
          renderSlide={({ slideFocusId, goTo, item, width, height, index }) => {
            const cardEffect = (
              <Effect
                borderRadius={24}
                borderWidth={3}
                borderColor="0x334155FF"
                gradientStyle="linear"
                gradientAngle={135}
                gradientColors={item?.gradient ?? ["0x1E293BFF", "0x0F172AFF"]}
              />
            );
            return (
              <FocusableSlide slideFocusId={slideFocusId} onFocused={goTo}>
                <Group id={`hero-slide-${index}`}>
                  <Rectangle width={width} height={height} effect={cardEffect} />
                  <Rectangle
                    translation={[64, 68]}
                    width={240}
                    height={38}
                    color={item?.badgeColor ?? "0x6366F1FF"}
                    effect={badgeEffect}
                  />
                  <Label
                    translation={[64, 68]}
                    width={240}
                    height={38}
                    horizAlign="center"
                    vertAlign="center"
                    font={<Font uri="font:BoldSystemFontFile" size={16} />}
                    color="0x0F172AFF"
                    text={item?.tag ?? ""}
                  />
                  <Label
                    id={`slide-heading-${index}`}
                    translation={[64, 152]}
                    width={width - 128}
                    height={68}
                    font={<Font uri="font:BoldSystemFontFile" size={52} />}
                    color="0xF8FAFCFF"
                    text={item?.title ?? ""}
                  />
                  <Label
                    translation={[64, 240]}
                    width={width - 200}
                    wrap={true}
                    maxLines={3}
                    lineSpacing={12}
                    font={<Font size={28} />}
                    color="0xCBD5E1FF"
                    text={item?.description ?? ""}
                  />
                  <Label
                    translation={[64, height - 80]}
                    width={320}
                    height={34}
                    font={<Font size={20} />}
                    color="0x94A3B8FF"
                    text={`Slide ${index + 1} of ${SLIDES.length}`}
                  />
                </Group>
              </FocusableSlide>
            );
          }}
        />

        <Label
          id="slideshow-status"
          translation={[80, 964]}
          width={1760}
          height={44}
          font={<Font size={24} />}
          color="0xE2E8F0FF"
          text={`Active slide: ${activeIndex() + 1} / ${SLIDES.length} (${SLIDES[activeIndex()]?.title ?? ""})  |  Selected: ${selectedSlide()}`}
        />
      </Group>
    </RootFocusBoundary>
  );
}
