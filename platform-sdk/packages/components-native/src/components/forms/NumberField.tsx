/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS } from '@garage/design-tokens/native';
import { useState } from 'react';
import { TextInput } from 'react-native';
import { s, type P } from '../../shared';
import { Field, text } from './Field';

export function NumberField({ props, field }: P) {
  // What is typed is kept beside the number: "12." is on its way to 12.4, and as a number it would lose its point.
  const [typed, setTyped] = useState(text(field?.value));
  const shown = typed !== '' && Number(typed) === Number(field?.value) ? typed : text(field?.value);
  const change = (v: string) => {
    if (!/^-?\d*\.?\d*$/.test(v)) return;
    setTyped(v);
    field?.set(v === '' || !Number.isFinite(Number(v)) ? '' : Number(v));
  };
  return <Field props={props} field={field}><TextInput accessibilityLabel={props.label} keyboardType="decimal-pad" placeholder={props.placeholder} value={shown} onChangeText={change} style={[s.input, field?.error && { borderColor: COLORS.danger }]} /></Field>;
}
