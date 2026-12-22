/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { TextInput } from 'react-native';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export const TextArea = ({ props, field }: P) => <Field props={props} field={field}><TextInput accessibilityLabel={props.label} multiline numberOfLines={4} value={text(field?.value)} maxLength={props.maxLength} onChangeText={(v) => field?.set(v)} style={[s.input, { minHeight: 100, textAlignVertical: 'top' }, field?.error && { borderColor: COLORS.danger }]} /></Field>;
