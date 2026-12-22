/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { TextInput } from 'react-native';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export const TextField = ({ props, field }: P) => <Field props={props} field={field}><TextInput accessibilityLabel={props.label} value={text(field?.value)} maxLength={props.maxLength} placeholder={props.placeholder} onChangeText={(v) => field?.set(v)} style={[s.input, field?.error && { borderColor: COLORS.danger }]} /></Field>;
