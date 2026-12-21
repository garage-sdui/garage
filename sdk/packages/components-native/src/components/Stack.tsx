/* eslint-disable @typescript-eslint/no-explicit-any */
import { SPACE } from '@garage/design-tokens/native';
import { View } from 'react-native';
import { GAP, type P } from '../shared';

export const Stack = ({ props, children }: P) => <View style={{ gap: GAP[props.gap as keyof typeof GAP] ?? SPACE.md, flexDirection: props.direction === 'horizontal' ? 'row' : 'column', flexWrap: 'wrap', alignItems: props.direction === 'horizontal' ? 'center' : 'stretch' }}>{children}</View>;
