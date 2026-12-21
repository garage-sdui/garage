/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { TextInput } from 'react-native';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export const DateField = ({ props, field }: P) => <Field props={props} field={field}><TextInput accessibilityLabel={`${props.label}, year-month-day`} placeholder="YYYY-MM-DD" value={text(field?.value)} onChangeText={(v) => field?.set(v)} style={[s.input, field?.error && { borderColor: COLORS.danger }]} /></Field>;
