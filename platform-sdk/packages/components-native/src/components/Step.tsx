import { SPACE } from '@garage/design-tokens/native';
import { View } from 'react-native';
import type { P } from '../shared';

/** Steps draws its title and shows one at a time. */
export const Step = ({ children }: P) => <View style={{ gap: SPACE.md }}>{children}</View>;
