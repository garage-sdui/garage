import { ModuleFile, moduleOf } from './screen.js';

/** Problems with a module.json: every nav entry names a listed screen, and names are in the module's namespace. */
export function checkModuleFile(input: unknown): string[] {
  const parsed = ModuleFile.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join('.') || 'file'}: ${issue.message}`);
  const file = parsed.data;
  const problems: string[] = [];
  for (const screen of file.screens) if (moduleOf(screen) !== file.id) problems.push(`screens: "${screen}" is outside the namespace "${file.id}."`);
  for (const entry of file.nav) if (!file.screens.includes(entry.screen)) problems.push(`nav: "${entry.screen}" is not in screens`);
  for (const flag of file.flags) if (!flag.startsWith(`${file.id}-`)) problems.push(`flags: "${flag}" must start with "${file.id}-"`);
  return problems;
}
