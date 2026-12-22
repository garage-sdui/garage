/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { Switch, Text as RNText, View } from 'react-native';
import { s, type P } from '../../shared';

export const Checkbox = ({ props, field }: P) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}><Switch accessibilityLabel={props.label} value={Boolean(field?.value)} onValueChange={(v) => field?.set(v)} trackColor={{ true: COLORS.accent }} /><RNText style={s.label}>{props.label}</RNText></View>;
