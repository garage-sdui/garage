/* eslint-disable @typescript-eslint/no-explicit-any */
import { Text as RNText, View } from 'react-native';
import { s, type P } from '../shared';

export const Heading = ({ props }: P) => <View><RNText style={s.h} accessibilityRole="header">{props.text}</RNText>{props.subtitle ? <RNText style={s.muted}>{props.subtitle}</RNText> : null}</View>;
