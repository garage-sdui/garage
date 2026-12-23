// Everything this page asks the graph for, in one file, so it can be checked against the graph
// (stack/tests/native-pages.test.mjs). The requests are the upkeep team's, the names of the vehicles the vehicles team's.

export const WEEK = 'query WorkshopWeek($week: String) { workshopWeek(week: $week) { week version bays { id name } jobs { bay start length request { id title vehicleId estimatedDays vehicle { name } } } waiting { id title vehicleId estimatedDays vehicle { name } } } }';
export const SAVE = 'mutation SaveWorkshopPlan($input: WorkshopPlanInput!) { saveWorkshopPlan(input: $input) { stale problems { field message } week { week version bays { id name } jobs { bay start length request { id title vehicleId estimatedDays vehicle { name } } } waiting { id title vehicleId estimatedDays vehicle { name } } } } }';

export interface Request { id: string; title: string; vehicleId: string; estimatedDays: number | null; vehicle: { name: string } | null }
export interface Week { week: string; version: number; bays: { id: number; name: string }[]; jobs: { bay: number; start: number; length: number; request: Request }[]; waiting: Request[] }
export interface Saved { stale: boolean; problems: { field: string; message: string }[]; week: Week | null }
