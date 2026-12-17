import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 30 / 15;
  return (
    <Svg
      accessibilityLabel="Melon"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="0 0 30 15"
    >
      <ThemedPath
        d="M0 0A15 15 0 0 0 30 0H27.5A12.5 12.5 0 0 1 2.5 0Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M4 0A11 11 0 0 0 26 0ZM12.88 2.72A1.35 0.85 128 1 0 11.21 4.85A1.35 0.85 128 1 0 12.88 2.72ZM17.12 2.72A1.35 0.85 52 1 0 18.79 4.85A1.35 0.85 52 1 0 17.12 2.72ZM8.86 3.26A1.35 0.85 152 1 0 6.48 4.53A1.35 0.85 152 1 0 8.86 3.26ZM12.62 6.53A1.35 0.85 110 1 0 11.7 9.07A1.35 0.85 110 1 0 12.62 6.53ZM17.38 6.53A1.35 0.85 70 1 0 18.3 9.07A1.35 0.85 70 1 0 17.38 6.53ZM21.14 3.26A1.35 0.85 28 1 0 23.52 4.53A1.35 0.85 28 1 0 21.14 3.26Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillRule="evenodd"
      />
    </Svg>
  );
}
