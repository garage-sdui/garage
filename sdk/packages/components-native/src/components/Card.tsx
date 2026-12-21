/* eslint-disable @typescript-eslint/no-explicit-any */
import { SPACE } from '@garage/design-tokens/native';
import { Text as RNText, View } from 'react-native';
import { s, type P } from '../shared';

export const Card = ({ props, children }: P) => <View style={s.card}>{props.title ? <RNText style={s.h3} accessibilityRole="header">{props.title}</RNText> : null}<View style={{ gap: SPACE.sm }}>{children}</View></View>;
