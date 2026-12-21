/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { TextInput } from 'react-native';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export const NumberField = ({ props, field }: P) => <Field props={props} field={field}><TextInput accessibilityLabel={props.label} keyboardType="numeric" value={text(field?.value)} onChangeText={(v) => field?.set(v === '' ? '' : Number.isNaN(Number(v)) ? field?.value : Number(v))} style={[s.input, field?.error && { borderColor: COLORS.danger }]} /></Field>;
