/* eslint-disable @typescript-eslint/no-explicit-any */
import { pickedWords } from '@garage/renderer';
import { Text as RNText } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';

export function PickedText({ props }: P) {
  const env = useEnv();
  const words = pickedWords(props.rows, props.picked, props.say, env.locale, env.timeZone);
  return words ? <RNText style={s.muted}>{words}</RNText> : null;
}
