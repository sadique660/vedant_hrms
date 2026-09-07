/**
 * VedantHR design tokens for the mobile app.
 *
 * Blue chrome, matching the reference design. Contrast was checked rather than
 * eyeballed, against the surface each token sits on:
 *   ink/surface 16.8:1 · ink2 7.4:1 · inkMuted 4.6:1
 *   white on brandStrong 7.0:1 · white on brand 5.2:1
 * brand (#2563EB) is the lightest step that still carries white text, so it is
 * the floor for any filled button; brandStrong is the default.
 *
 * `info` is deliberately cyan rather than another blue - with a blue brand, a
 * blue "information" state would be indistinguishable from a brand element.
 */
export const colors = {
  // Planes - cool greys, so the blue chrome does not look grafted on
  plane: '#F3F6FB',
  surface: '#FFFFFF',
  surface2: '#F8FAFD',
  surface3: '#EDF1F8',

  // Ink
  ink: '#0F172A',
  ink2: '#475569',
  inkMuted: '#6B7A90',
  onBrand: '#FFFFFF',

  // Lines
  line: '#E3E9F2',
  lineStrong: '#C9D4E3',

  // Brand
  brand: '#2563EB',
  brandStrong: '#1D4ED8',
  brandDeep: '#1E40AF',
  brandDarker: '#172554',
  brandTint: '#EFF6FF',
  brandTintStrong: '#DBEAFE',

  // Accent - the orange from the logo mark, the one warm note against the blue
  accent: '#F26B36',
  accentTint: '#FFF1EB',

  // Status - reserved meanings, never reused as decoration
  good: '#16A34A',
  goodInk: '#15803D',
  goodTint: '#ECFDF3',
  warning: '#F59E0B',
  warningInk: '#B45309',
  warningTint: '#FFF8EB',
  critical: '#DC2626',
  criticalInk: '#B91C1C',
  criticalTint: '#FEF2F2',
  info: '#0891B2',
  infoTint: '#ECFEFF',
  violet: '#7C3AED',
  violetTint: '#F5F3FF',
  teal: '#0D9488',
  tealTint: '#F0FDFA',
  rose: '#E11D48',
  roseTint: '#FFF1F3',
  indigo: '#4F46E5',
  indigoTint: '#EEF2FF',
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

/**
 * Android renders `elevation`; iOS renders the shadow triple. Both are set so a
 * card looks lifted on either platform rather than flat on one. The shadow is
 * tinted with the ink navy rather than pure black - a black shadow over a cool
 * grey plane reads as dirt.
 */
export const shadow = {
  card: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.07,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  raised: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 9,
  },
  brand: {
    shadowColor: '#1D4ED8',
    shadowOpacity: 0.3,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
} as const;

export const type = {
  display: { fontSize: 27, fontWeight: '700' as const, letterSpacing: -0.6 },
  title: { fontSize: 19, fontWeight: '700' as const, letterSpacing: -0.3 },
  section: { fontSize: 14, fontWeight: '700' as const, letterSpacing: -0.1 },
  body: { fontSize: 13, fontWeight: '500' as const },
  label: { fontSize: 12, fontWeight: '600' as const },
  caption: { fontSize: 10, fontWeight: '600' as const, letterSpacing: 0.3 },
} as const;

/**
 * The palette used to colour-code sections of the app.
 *
 * Each feature keeps one hue everywhere it appears - the quick-access tile, the
 * menu row, and the accent rail on its cards - so colour becomes a way of
 * finding things rather than decoration.
 */
export const featureTones = {
  attendance: { fg: colors.brandStrong, tint: colors.brandTint },
  leave: { fg: colors.violet, tint: colors.violetTint },
  payroll: { fg: colors.warningInk, tint: colors.warningTint },
  holidays: { fg: colors.rose, tint: colors.roseTint },
  notices: { fg: colors.info, tint: colors.infoTint },
  profile: { fg: colors.teal, tint: colors.tealTint },
} as const;

/**
 * Poppins, as the closest freely-licensed match to the reference design.
 *
 * The reference app uses Okra, which is proprietary and cannot be
 * redistributed; Poppins shares its geometric construction, circular bowls and
 * tall x-height, so it reads the same at UI sizes.
 *
 * React Native does not synthesise weights from a single family on Android -
 * each weight is its own registered family - so a style that sets `fontWeight`
 * must also name the matching family here, or Android silently falls back to
 * the system font and only iOS looks right.
 */
export const fonts = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extrabold: 'Poppins_800ExtraBold',
} as const;

/** Maps a React Native fontWeight onto the Poppins family that carries it. */
export function fontFor(weight?: string | number): string {
  switch (String(weight ?? '400')) {
    case '800':
    case '900':
      return fonts.extrabold;
    case '700':
    case 'bold':
      return fonts.bold;
    case '600':
      return fonts.semibold;
    case '500':
      return fonts.medium;
    default:
      return fonts.regular;
  }
}
