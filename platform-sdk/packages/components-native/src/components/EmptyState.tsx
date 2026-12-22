/* eslint-disable @typescript-eslint/no-explicit-any */
import { Text as RNText, View } from 'react-native';
import { s, type P } from '../shared';

export const EmptyState = ({ props }: P) => <View style={[s.card, { alignItems: 'center', borderStyle: 'dashed' }]}><RNText style={s.h3}>{props.title}</RNText>{props.message ? <RNText style={s.muted}>{props.message}</RNText> : null}</View>;
