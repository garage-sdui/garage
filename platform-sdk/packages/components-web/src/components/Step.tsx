'use client';
import type { P } from '../shared.js';

/** Steps draws its title and shows one at a time. */
export const Step = ({ children }: P) => <div className="flex flex-col gap-md">{children}</div>;
