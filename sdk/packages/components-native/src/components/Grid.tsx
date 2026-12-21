/* eslint-disable @typescript-eslint/no-explicit-any */
import { SPACE } from '@garage/design-tokens/native';
import { View } from 'react-native';
import { type P } from '../shared';

// A hidden part leaves no hole: each child sits directly in the grid.
export const Grid = ({ children }: P) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md }}>{children}</View>;
