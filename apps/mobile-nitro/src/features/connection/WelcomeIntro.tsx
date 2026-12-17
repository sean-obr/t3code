import { useEffect, useRef, type ReactNode } from "react";
import { Image, View, type ViewRef } from "nitro-ui-renderer";

import melonbrewMelon from "../../assets/melonbrew-melon.png";

type Scheme = "light" | "dark";

export function WelcomeIntro({
  width,
  scheme: _scheme,
  children,
}: {
  width: number;
  scheme: Scheme;
  children: ReactNode;
}) {
  const content = useRef<ViewRef>(null);
  const heroRef = useRef<ViewRef>(null);
  const heroWidth = Math.min(240, Math.max(160, Math.round(width * 0.6)));
  const heroHeight = Math.round(heroWidth / 2);

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const duration = 320;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const eased = t * t * (3 - 2 * t);
      if (heroRef.current) heroRef.current.opacity = eased;
      if (content.current) content.current.opacity = eased;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    const timer = setTimeout(tick, 120);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <View
        ref={heroRef}
        style={{ opacity: 0 }}
        layout={{ width: heroWidth, height: heroHeight, marginBottom: 16 }}
      >
        <Image
          image={melonbrewMelon}
          resizeMode="contain"
          layout={{ width: "100%", height: "100%" }}
        />
      </View>
      <View
        ref={content}
        style={{ opacity: 0 }}
        layout={{
          width: "100%",
          maxWidth: 432,
          marginTop: 12,
          alignItems: "center",
          paddingLeft: 24,
          paddingRight: 24,
        }}
      >
        {children}
      </View>
    </>
  );
}
