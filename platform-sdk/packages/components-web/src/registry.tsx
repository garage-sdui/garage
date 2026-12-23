'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactNode } from 'react';
import { canonicalType, normType, shortType, type ComponentId } from '@garage/contracts';
import type { P } from './shared.js';
import { Stack } from './components/Stack.js';
import { Grid } from './components/Grid.js';
import { Card } from './components/Card.js';
import { Details } from './components/Details.js';
import { Heading } from './components/Heading.js';
import { Text } from './components/Text.js';
import { Button } from './components/Button.js';
import { Link } from './components/Link.js';
import { Alert } from './components/Alert.js';
import { Badge } from './components/Badge.js';
import { Stat } from './components/Stat.js';
import { Divider } from './components/Divider.js';
import { EmptyState } from './components/EmptyState.js';
import { DataList } from './components/DataList.js';
import { DataTable } from './components/DataTable.js';
import { Pager } from './components/Pager.js';
import { Chart } from './components/Chart.js';
import { Form } from './components/Form.js';
import { Steps } from './components/Steps.js';
import { Step } from './components/Step.js';
import { Review } from './components/Review.js';
import { Calculated } from './components/Calculated.js';
import { PickedText } from './components/PickedText.js';
import { MapPicker } from './components/MapPicker.js';
import { TextField } from './components/forms/TextField.js';
import { TextArea } from './components/forms/TextArea.js';
import { NumberField } from './components/forms/NumberField.js';
import { DateField } from './components/forms/DateField.js';
import { Checkbox } from './components/forms/Checkbox.js';
import { Select } from './components/forms/Select.js';

/** Every component a screen can name. One file each, in components/ (forms in components/forms/). */
export const registry: Record<string, (p: P) => ReactNode> = {
  Stack, Grid, Card, Details, Heading, Text, Button, Link, Alert, Badge, Stat, Divider, EmptyState, DataList, DataTable, Pager, Chart, Form, TextField, TextArea, NumberField, DateField, Checkbox, Select,
  Steps, Step, Review, Calculated, PickedText, MapPicker,
};

/**
 * A team's own component, by its name (`vehicles.VinCard`). The app adds it here; a screen that names it then
 * draws it. A name that is not a component name is refused here, not later when a screen asks for it.
 */
export function registerComponent(type: string, Component: (p: { props: Record<string, any> }) => ReactNode) {
  registry[shortType(canonicalType(type))] = (p) => <Component props={p.props} />;
}

/** The component a screen's `type` names, in any spelling of its name. */
export const componentFor = (type: string) => registry[normType(type)];

/** Every component this app contains, by full id. Sent with each screen request: the server sends a fallback for the rest. */
export const registeredIds = (): ComponentId[] => [...new Set(Object.keys(registry).map((type) => canonicalType(type)))].sort();
