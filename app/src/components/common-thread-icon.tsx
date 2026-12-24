import Svg, { Circle } from 'react-native-svg';

export function CommonThreadIcon({
  color = '#117579',
  size = 22,
}: {
  color?: string;
  size?: number;
}) {
  return (
    <Svg aria-hidden fill="none" height={size} viewBox="0 0 24 24" width={size}>
      <Circle cx={8.5} cy={12} r={5} stroke={color} strokeWidth={1.8} />
      <Circle cx={15.5} cy={12} r={5} stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}
