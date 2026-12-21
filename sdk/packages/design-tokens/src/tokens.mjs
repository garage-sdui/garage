// The one place a design value is written. `npm run tokens:update` makes everything else from it.
export const colors = {
  ink: '#351c24', muted: '#695b60', accent: '#af2038', 'accent-strong': '#77192e', 'on-accent': '#ffffff',
  paper: '#fffbfa', surface: '#ffffff', line: '#e3cfd2', blush: '#fbe9eb', focus: '#1d4e89',
  success: '#166534', warning: '#92400e', danger: '#b91c1c', info: '#1d4e89',
  'success-tint': '#e6f4ea', 'warning-tint': '#fdf1e1', 'danger-tint': '#fde8e8', 'info-tint': '#e6eef8',
};
export const spacing = { xs: 4, sm: 8, md: 16, lg: 28, xl: 40 };
export const radius = { sm: 12, lg: 24 };
export const fonts = { sans: '"Segoe UI", system-ui, sans-serif', display: 'Georgia, "Times New Roman", serif' };
export const text = { sm: 14, base: 16, lg: 20, xl: 26, '2xl': 34 };
/** Widths for max-w-*. Named here because the spacing names (sm, md, lg, xl) would otherwise win. */
export const widths = { md: 28, xl: 36, '2xl': 42, '5xl': 64, '6xl': 72 };
