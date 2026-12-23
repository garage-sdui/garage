/* eslint-disable @typescript-eslint/no-explicit-any */
import { calculate } from '@garage/renderer';
import { Text as RNText } from 'react-native';
import { useEnv } from '../env';
import { s, show, type P } from '../shared';

export function Calculated({ props }: P) {
  const env = useEnv();
  const sum = calculate(props.op, props.values);
  return <RNText style={sum === undefined ? s.muted : s.body} accessibilityLiveRegion="polite">{sum === undefined ? props.empty ?? `${props.label}: —` : `${props.label}: ${show(sum, props.format, env)}`}</RNText>;
}
