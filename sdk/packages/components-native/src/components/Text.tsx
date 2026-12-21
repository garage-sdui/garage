/* eslint-disable @typescript-eslint/no-explicit-any */
import { Text as RNText } from 'react-native';
import { s, TONE, type P } from '../shared';

export const Text = ({ props }: P) => <RNText style={[s.body, { color: TONE[props.tone ?? 'default'] }]}>{props.text}</RNText>;
