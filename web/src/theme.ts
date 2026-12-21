import { createLightTheme, type BrandVariants, type Theme } from '@fluentui/react-components';

// Terracotta brand ramp built around --brand (#b44a2f). Fluent uses shade 80 for
// primary buttons, 70 for hover and links, and the light end for tints.
const hearth: BrandVariants = {
  10: '#080302',
  20: '#24110b',
  30: '#3b1a11',
  40: '#512216',
  50: '#672a1b',
  60: '#7d3220',
  70: '#963c26',
  80: '#b44a2f',
  90: '#bf583c',
  100: '#c8684c',
  110: '#d0795e',
  120: '#d88b71',
  130: '#df9d85',
  140: '#e7b09b',
  150: '#eec3b2',
  160: '#f6d8cb',
};

const base = createLightTheme(hearth);

export const hearthTheme: Theme = {
  ...base,
  // Warm paper instead of stark white, and brown-black ink instead of neutral grey.
  colorNeutralBackground1: '#fffcf7',
  colorNeutralBackground1Hover: '#f8f0e6',
  colorNeutralBackground1Pressed: '#f1e6d9',
  colorNeutralBackground2: '#fbf6ef',
  colorNeutralBackground3: '#f5ede3',
  colorSubtleBackgroundHover: '#f5ebdf',
  colorSubtleBackgroundPressed: '#eee0d1',
  colorNeutralForeground1: '#2b211c',
  colorNeutralForeground2: '#54473e',
  colorNeutralForeground3: '#776a60',
  colorNeutralStroke1: '#d9cbbd',
  colorNeutralStroke2: '#e6dacd',
  colorNeutralStrokeAccessible: '#8a7a6d',
  colorStrokeFocus2: '#963c26',
  fontFamilyBase: '"Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif',
};
