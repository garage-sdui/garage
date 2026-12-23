/* eslint-disable @typescript-eslint/no-explicit-any */
import { COLORS, SPACE } from '@garage/design-tokens/native';
import { bindPath, firstBadStep, problemsIn, stepsOf } from '@garage/renderer';
import { Children, createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text as RNText, View } from 'react-native';
import { useEnv } from '../env';
import { s, type P } from '../shared';

const StepsContext = createContext<{ go(step: number): void } | undefined>(undefined);
export const useSteps = () => useContext(StepsContext);
const Press = ({ label, onPress, main, off = false }: { label: string; onPress: () => void; main?: boolean; off?: boolean }) => (
  <Pressable accessibilityRole="button" accessibilityState={{ disabled: off }} onPress={() => !off && onPress()} style={[s.button, main ? { backgroundColor: COLORS.accent, opacity: off ? 0.6 : 1 } : { borderWidth: 1, borderColor: COLORS.accent, backgroundColor: COLORS.surface }]}>
    <RNText style={{ color: main ? COLORS.onAccent : COLORS.accent, fontWeight: '600', fontSize: 16 }}>{label}</RNText>
  </Pressable>
);

/** The phone's Steps: the same rules as the website's, from the shared renderer. */
export function Steps({ props, children, onSubmit, onLater, self }: P) {
  const env = useEnv();
  const { store, state, elements, id } = self;
  const steps = useMemo(() => stepsOf(elements, id), [elements, id]);
  const last = steps.length - 1;
  const path = bindPath(self.raw.value) ?? `/steps_${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const saved = Number(props.value ?? state[path.slice(1)]) || 0;
  // A step is reached only through steps that are right, so a draft with a gap opens on the gap.
  const gap = steps.findIndex((x) => Object.keys(problemsIn(x.fields, state)).length > 0);
  const step = Math.max(0, Math.min(saved, gap < 0 ? last : gap, last));
  const [note, setNote] = useState('');
  const errors = (state.errors ?? {}) as Record<string, string>;
  const was = useRef({ step, errors });
  useEffect(() => {
    const before = was.current;
    was.current = { step, errors };
    if (errors !== before.errors && Object.keys(errors).length > 0) {
      const bad = firstBadStep(steps, errors);
      if (bad !== undefined && bad !== step) store.set(path, bad);
    }
    if (step !== before.step && Platform.OS !== 'web') AccessibilityInfo.announceForAccessibility(steps[step]?.title ?? '');
  }, [step, errors, steps, store, path]);
  const go = (to: number) => {
    store.set('/errors', {});
    store.set(path, to);
    setNote('');
    if (props.draft) void env.keep(props.draft).then((ok) => setNote(ok ? 'Saved as a draft.' : ''));
  };
  const next = () => {
    const wrong = problemsIn(steps[step]!.fields, store.get());
    if (Object.keys(wrong).length > 0) store.set('/errors', wrong);
    else if (step < last) go(step + 1);
    else onSubmit?.();
  };
  const now = steps[step];
  if (!now) return null;
  return (
    <StepsContext value={{ go }}>
      <View style={{ gap: SPACE.lg }}>
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityLabel={`Step ${step + 1} of ${steps.length}`}>
          {steps.map((x, i) => (
            <Pressable key={x.id} disabled={i >= step} accessibilityRole={i < step ? 'button' : 'text'} accessibilityLabel={i < step ? `${x.name}, done, change it` : x.name} onPress={() => go(i)} style={{ flex: 1, minHeight: 44, borderTopWidth: 4, borderColor: i <= step ? COLORS.accent : COLORS.line, paddingTop: 8 }}>
              <RNText style={{ fontSize: 13, color: i <= step ? COLORS.ink : COLORS.muted, fontWeight: i === step ? '600' : '400', textDecorationLine: i < step ? 'underline' : 'none' }}>{x.name}</RNText>
            </Pressable>
          ))}
        </View>
        <RNText accessibilityRole="header" style={[s.h3, { marginBottom: 0 }]}>{now.title}</RNText>
        {Children.toArray(children).find((c) => (c as { key?: string }).key === `.$${now.id}`)}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {step > 0 ? <Press label="Back" onPress={() => go(step - 1)} /> : null}
          <Press main off={env.pending} label={step < last ? 'Next' : env.pending ? 'Saving…' : props.submitLabel ?? 'Save'} onPress={next} />
          {props.later ? <Pressable accessibilityRole="button" onPress={() => void onLater?.(props.later.action)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><RNText style={{ color: COLORS.accent, textDecorationLine: 'underline', fontSize: 16 }}>{props.later.label}</RNText></Pressable> : null}
        </View>
        {note ? <RNText style={s.muted} accessibilityLiveRegion="polite">{note}</RNText> : null}
      </View>
    </StepsContext>
  );
}
