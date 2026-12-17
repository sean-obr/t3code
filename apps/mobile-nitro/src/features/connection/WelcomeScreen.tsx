import { msg } from "gt-i18n";
import { ScrollView, ScrollViewContent, Text, useRootContext, View } from "nitro-ui-renderer";

import { WelcomeIntro } from "./WelcomeIntro.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { useViewControllerSize } from "../../navigation/createSheetStackNavigator.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import monoFont from "../../assets/fonts/MesloLGS-NF-Regular.ttf";
import { useTheme } from "../../ui/theme.ts";

const BRAND_MELON = "Melon";
const BRAND_BREW = "Brew";

export function WelcomeScreen(props: {
  readonly onSignIn: () => void;
  readonly onPair: () => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  const { width, height } = useViewControllerSize(useRootContext());
  const insets = useSafeArea("top", "bottom", "left", "right");
  const availableHeight = Math.max(0, height - insets.top - insets.bottom);
  const artWidth = Math.min(600, Math.max(0, width - insets.left - insets.right));
  return (
    <ScrollView
      style={{ background: theme.screen }}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
    >
      <ScrollViewContent
        layout={{
          alignItems: "center",
          justifyContent: "center",
          minHeight: height,
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <WelcomeIntro
          scheme={theme.appearance}
          width={Math.min(artWidth, (Math.max(140, availableHeight - 322) * 640) / 380)}
        >
          <View layout={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center" }}>
            <Text fontSize={30} lineHeight={38} fontWeight="bold" color={theme.foreground}>
              {`${m(msg("Welcome to"))} `}
            </Text>
            <Text fontSize={30} lineHeight={38} fontWeight="bold" font={monoFont} color="#e8886d">
              {BRAND_MELON}
            </Text>
            <Text fontSize={30} lineHeight={38} fontWeight="bold" font={monoFont} color="#be9f69">
              {BRAND_BREW}
            </Text>
          </View>
          <Text
            fontSize={17}
            lineHeight={24}
            color={theme.muted}
            numberOfLines={0}
            textAlign="center"
            layout={{ marginTop: 12, maxWidth: 246 }}
          >
            {m(msg("Sign in once to connect to all your computers."))}
          </Text>
          <Pressable
            onPress={props.onSignIn}
            layout={{
              marginTop: 36,
              minHeight: 54,
              alignSelf: "stretch",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              paddingLeft: 16,
              paddingRight: 16,
              paddingTop: 12,
              paddingBottom: 12,
            }}
            style={{ background: theme.prominentAction, cornerRadius: 18 }}
          >
            <Text
              fontSize={17}
              fontWeight="bold"
              color={theme.prominentActionForeground}
              numberOfLines={0}
              textAlign="center"
              layout={{ flexShrink: 1 }}
            >
              {m(msg`Sign in to ${{ product: "Melon Connect" }}`)}
            </Text>
            <Icon name="arrow.right" size={17} color={theme.prominentActionForeground} />
          </Pressable>
          <Pressable
            onPress={props.onPair}
            layout={{
              minHeight: 54,
              alignSelf: "stretch",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              paddingLeft: 16,
              paddingRight: 16,
              paddingTop: 12,
              paddingBottom: 12,
              marginTop: 6,
            }}
          >
            <View layout={{ maxWidth: "100%" }}>
              <Text fontSize={15} color={theme.muted} numberOfLines={0} textAlign="center">
                {m(msg("Connect locally instead"))}
              </Text>
              <View layout={{ height: 1 }} style={{ background: theme.border }} />
            </View>
          </Pressable>
        </WelcomeIntro>
      </ScrollViewContent>
    </ScrollView>
  );
}
