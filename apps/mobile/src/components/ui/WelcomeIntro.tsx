import { Image, type ImageRef } from "expo-image";
import { type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Scheme = "light" | "dark";

const melonbrewMelon = require("../../../assets/melonbrew-melon.png");
let decodedMelon: ImageRef | undefined;

export async function preloadWelcomeArt(_scheme: Scheme) {
  if (decodedMelon) return;
  decodedMelon = await Image.loadAsync(melonbrewMelon);
}

export function WelcomeIntro({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const availableHeight = window.height - insets.top - insets.bottom;
  const width = Math.max(
    0,
    Math.min(window.width, 600, (Math.max(140, availableHeight - 322) * 640) / 380),
  );
  const heroWidth = Math.min(240, Math.max(160, Math.round(width * 0.6)));
  const heroHeight = Math.round(heroWidth / 2);

  return (
    <>
      <View
        className="items-center justify-center"
        style={{ width: heroWidth, height: heroHeight, marginBottom: 16 }}
      >
        <Image
          source={decodedMelon ?? melonbrewMelon}
          contentFit="contain"
          style={{ width: "100%", height: "100%" }}
        />
      </View>
      <View className="mt-3 w-full max-w-[432px] items-center px-6">{children}</View>
    </>
  );
}
