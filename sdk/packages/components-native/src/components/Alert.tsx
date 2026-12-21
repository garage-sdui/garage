/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS, RADIUS, SPACE } from '@garage/design-tokens/native';
import { Text as RNText, View } from 'react-native';
import { s, TINT, TONE, type P } from '../shared';

export const Alert = ({ props }: P) => <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: TINT[props.tone], borderLeftWidth: 4, borderLeftColor: TONE[props.tone] ?? COLORS.info, padding: SPACE.md, borderRadius: RADIUS.sm }}><RNText style={[s.body, { fontWeight: '600' }]}>{props.title}</RNText>{props.message ? <RNText style={s.body}>{props.message}</RNText> : null}</View>;
