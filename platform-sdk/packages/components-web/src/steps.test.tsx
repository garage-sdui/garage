// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppActions, ScreenAnswer } from '@garage/renderer';

// Leaflet draws on a real page only; what matters here is the list beside it.
vi.mock('./components/PlaceMap.js', () => ({ PlaceMap: () => null }));
const { ScreenView } = await import('./view.js');
afterEach(cleanup);

const bind = (p: string) => ({ $bindState: `/form/${p}` });
const answer = (form = {}): ScreenAnswer => ({
  id: 'sample.steps', version: 1, params: {},
  layout: {
    root: 's', state: { form: { step: 0, vehicle: '', placeId: '', place: '', lat: null, gallons: '', price: '', ...form } },
    elements: {
      s: { type: 'Steps', props: { value: bind('step'), draft: 'keep', submitLabel: 'Save it' }, children: ['a', 'b', 'c', 'd'], on: { submit: { action: 'submit', params: { name: 'send' } } } },
      a: { type: 'Step', props: { title: 'Which vehicle?', name: 'Vehicle' }, children: ['v'] },
      v: { type: 'Select', props: { name: 'vehicle', label: 'Vehicle', look: 'cards', value: bind('vehicle'), required: 'Choose one.', options: [{ value: 'v1', label: 'Ford', fuel: { mpg: 18 } }, { value: 'v2', label: 'Old', status: 'retired' }], skip: { path: '/status', equals: 'retired' }, detail: { path: '/fuel/mpg', words: '{value} miles per gallon so far' } } },
      b: { type: 'Step', props: { title: 'Where?', name: 'Place' }, children: ['m', 'p'] },
      m: { type: 'MapPicker', props: { label: 'Stations', value: bind('placeId'), lookup: 'near', rows: '/near/rows', start: { lat: 1, lng: 2 }, fill: { label: bind('place'), lat: bind('lat') }, notice: { path: '/near/old', words: 'Saved earlier.' } } },
      p: { type: 'TextField', props: { name: 'place', label: 'Station', value: bind('place'), required: 'Pick a station.' } },
      c: { type: 'Step', props: { title: 'How much?', name: 'Fill-up' }, children: ['g', 'pr', 't'] },
      g: { type: 'NumberField', props: { name: 'gallons', label: 'Gallons', value: bind('gallons'), required: 'Enter the gallons.', min: 0.01 } },
      pr: { type: 'NumberField', props: { name: 'price', label: 'Price', value: bind('price'), required: 'Enter the price.', min: 0.01 } },
      t: { type: 'Calculated', props: { label: 'That comes to', op: 'multiply', values: [{ $state: '/form/gallons' }, { $state: '/form/price' }], format: 'money', empty: 'The cost shows here.' } },
      d: { type: 'Step', props: { title: 'Is this right?', name: 'Check' }, children: ['r'] },
      r: { type: 'Review', props: { fields: [{ name: 'vehicle' }, { name: 'place' }, { name: 'price', format: 'money' }] } },
    },
  } as never,
});
const show = (over: Partial<AppActions> = {}, form = {}) => {
  const submit = vi.fn(async () => ({ ok: true, fieldProblems: [], refresh: false }));
  const app = { submit, toast: vi.fn(), navigate: vi.fn(), setParams: vi.fn(), refresh: vi.fn(), lookup: vi.fn(async () => ({ near: { old: true, rows: [{ id: 'n1', label: 'Shell', lat: 5, lng: 6, miles: 0.4 }] } })), ...over } as unknown as AppActions;
  render(<ScreenView screen={answer(form)} app={app} hrefFor={() => '/'} />);
  return { app, submit: app.submit as unknown as ReturnType<typeof vi.fn> };
};
const press = async (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const full = { step: 3, vehicle: 'v1', placeId: 'n1', place: 'Shell', gallons: 10, price: 3.5 };

describe('steps on the website', () => {
  it('checks each step, keeps a draft, works out the sum and sends once at the end', async () => {
    const { submit } = show();
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.getByText('18 miles per gallon so far')).toBeTruthy();
    await press('Next');
    expect(screen.getByText('Choose one.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Ford/));
    expect(screen.queryByText('Choose one.')).toBeNull();
    await press('Next');
    expect(document.activeElement?.textContent).toBe('Where?');
    expect(submit).toHaveBeenLastCalledWith('keep', expect.objectContaining({ vehicle: 'v1', step: 1 }), expect.any(String));
    await waitFor(() => screen.getByText('Saved earlier.'));
    fireEvent.click(screen.getByLabelText(/Shell/));
    expect((screen.getByLabelText('Station') as HTMLInputElement).value).toBe('Shell');
    await press('Next');
    expect(screen.getByText('The cost shows here.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Gallons'), { target: { value: '12.4' } });
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '3.19' } });
    expect(screen.getByText('$39.56')).toBeTruthy();
    await press('Next');
    expect(screen.getByText('$3.19')).toBeTruthy();
    await press('Save it');
    const sent = submit.mock.calls.filter((c) => c[0] === 'send');
    expect(sent).toHaveLength(1);
    expect(sent[0]![1]).toMatchObject({ vehicle: 'v1', placeId: 'n1', place: 'Shell', lat: 5, gallons: 12.4, price: 3.19 });
  });
  it('forgets the picked place when a name is typed by hand', async () => {
    const { submit } = show({}, { ...full, step: 1, lat: 5 });
    await act(async () => undefined);
    fireEvent.change(screen.getByLabelText('Station'), { target: { value: 'Corner shop' } });
    await press('Next');
    expect(submit).toHaveBeenLastCalledWith('keep', expect.objectContaining({ place: 'Corner shop', placeId: '', lat: null }), expect.any(String));
  });
  it('goes back to the step the service refused', async () => {
    show({ submit: vi.fn(async (name: string) => (name === 'send' ? { ok: false, message: 'Fix it.', fieldProblems: [{ field: 'gallons', message: 'Too many.' }], refresh: false } : { ok: true, fieldProblems: [], refresh: false })) as never }, full);
    await press('Save it');
    expect(screen.getByText('How much?')).toBeTruthy();
    expect(screen.getByText('Too many.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Gallons'));
  });
  it('opens a draft on its step, or on an earlier one with a gap', () => {
    show({}, full);
    expect(screen.getByText('Is this right?')).toBeTruthy();
    cleanup();
    show({}, { ...full, place: '' });
    expect(screen.getByText('Where?')).toBeTruthy();
  });
  it('says when the places could not be loaded', async () => {
    show({ lookup: vi.fn(async () => undefined) }, { ...full, step: 1 });
    await waitFor(() => screen.getByText(/could not be loaded/));
  });
});
