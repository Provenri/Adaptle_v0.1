import Svg, { Path } from 'react-native-svg';

export function ComparisonBalanceIcon({
  color = '#117579',
  size = 22,
}: {
  color?: string;
  size?: number;
}) {
  return (
    <Svg
      aria-hidden
      fill="none"
      height={size}
      testID="comparison-balance-icon"
      viewBox="0 0 24 24"
      width={size}>
      <Path
        d="M12 3.5v17M7 20.5h10M4.5 7h15M7 7l-3 6.5a3 3 0 0 0 6 0ZM17 7l-3 6.5a3 3 0 0 0 6 0Z"
        stroke={color}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
      />
    </Svg>
  );
}
