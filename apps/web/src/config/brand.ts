// TODO(havas): sampled from havas_logo.jpg; replace with official brandbook hex values
export const brand = {
  green: '#356B2D',
  yellow: '#FBDF00',
  orange: '#E46022',
  white: '#FFFFFF',
} as const;

// Neutral UI greys (not brand colors).
export const neutral = {
  grey900: '#1c1c1c',
  grey700: '#3a3a3a',
  grey500: '#7a7a7a',
  grey300: '#c4c4c4',
  grey100: '#f0f0ee',
} as const;

// Department colours for map blocks (UI only, muted so the brand colours stay the accents).
// TODO(havas): confirm department colour coding with the brandbook.
export const departmentColors: Record<string, string> = {
  produce: '#6fa85a',
  bread: '#d2a15a',
  dairy: '#8dbad8',
  meat: '#c8645a',
  grocery: '#dcbc5c',
  drinks: '#4f9fba',
  sweets: '#bb74a2',
  tea_coffee: '#93745a',
  household: '#8696ad',
};
