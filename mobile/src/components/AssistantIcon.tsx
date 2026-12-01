import Svg, { Line } from "react-native-svg";

type AssistantIconProps = {
  size?: number;
  color?: string;
  strokeWidth?: number;
};

// Minimalist rounded voice/command wave emblem for the MiniGo assistant.
export function AssistantIcon({ size = 20, color = "#0B0B0D", strokeWidth = 2.2 }: AssistantIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="4" y1="10" x2="4" y2="14" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1="8" y1="6.5" x2="8" y2="17.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1="12" y1="4" x2="12" y2="20" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1="16" y1="7.5" x2="16" y2="16.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Line x1="20" y1="10" x2="20" y2="14" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </Svg>
  );
}
