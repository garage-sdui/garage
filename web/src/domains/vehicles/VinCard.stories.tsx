import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { VinCard } from './VinCard';

// The props are the contract's example (platform-sdk/contracts/vehicles/VinCard.v1.json), so what is shown is what a screen sends.
const meta = { title: 'vehicles/VinCard', component: VinCard } satisfies Meta<typeof VinCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Full: Story = { args: { props: { vin: '1HGCM82633A004352', make: 'Honda', model: 'Accord', year: 2003 } } };
export const OnlyTheVin: Story = { args: { props: { vin: '1HGCM82633A004352' } } };
