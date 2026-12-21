/* eslint-disable @typescript-eslint/no-explicit-any */
import { SPACE } from '@garage/design-tokens/native';
import { useState } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import { s, type P } from '../shared';

export function Details({ props, children }: P) {
  const [open, setOpen] = useState(false);
  return <View style={s.card}><Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center' }}><RNText style={[s.label]}>{open ? '▾' : '▸'} {props.summary}</RNText></Pressable>{open ? <View style={{ gap: SPACE.sm }}>{children}</View> : null}</View>;
}
