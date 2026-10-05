import { doc, setDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { api } from '../services/api';
import { ThemeName } from '../types';

export type { ThemeName };

export interface ThemeConfig {
  id: ThemeName;
  name: string;
  category: 'Operations' | 'Discipline' | 'Environment';
  badge: string;
  description: string;
  bg: string;
  surface: string;
  accent: string;
  accentText: string;
  border: string;
  dotColors: [string, string, string];
}

export const THEMES_LIST: ThemeConfig[] = [
  {
    id: 'slate',
    name: 'Slate Cyan',
    category: 'Operations',
    badge: 'STANDARD CX',
    description: 'High-tech industrial operations standard with electric cyan accents and dark slate foundation.',
    bg: '#020617',
    surface: '#0f172a',
    accent: '#06b6d4',
    accentText: '#22d3ee',
    border: '#1e293b',
    dotColors: ['#020617', '#0f172a', '#06b6d4'],
  },
  {
    id: 'midnight',
    name: 'Midnight Indigo',
    category: 'Operations',
    badge: 'NOCTURNAL',
    description: 'Deep nocturnal control room dark canvas with vivid indigo highlights; minimizes eye strain during 24/7 testing.',
    bg: '#030712',
    surface: '#0c1022',
    accent: '#6366f1',
    accentText: '#818cf8',
    border: '#1e1b4b',
    dotColors: ['#030712', '#0c1022', '#6366f1'],
  },
  {
    id: 'emerald',
    name: 'Industrial Emerald',
    category: 'Discipline',
    badge: 'HVAC & PLANT',
    description: 'Forest green undertones with emerald status indicators; designed for air handling units, chillers, and central plant systems.',
    bg: '#021a12',
    surface: '#06281e',
    accent: '#10b981',
    accentText: '#34d399',
    border: '#064e3b',
    dotColors: ['#021a12', '#06281e', '#10b981'],
  },
  {
    id: 'amber',
    name: 'Safety Amber',
    category: 'Environment',
    badge: 'OSHA HAZARD',
    description: 'High-contrast warm charcoal with warning safety amber highlights; engineered for site hazard zones and high-priority testing.',
    bg: '#140d04',
    surface: '#221606',
    accent: '#f59e0b',
    accentText: '#fbbf24',
    border: '#451a03',
    dotColors: ['#140d04', '#221606', '#f59e0b'],
  },
  {
    id: 'cobalt',
    name: 'Cobalt Substation',
    category: 'Discipline',
    badge: 'ELECTRICAL',
    description: 'Substation deep blue-black with high-voltage cobalt blue accents; tailored for switchgear, transformers, and small power testing.',
    bg: '#030c1e',
    surface: '#071738',
    accent: '#3b82f6',
    accentText: '#60a5fa',
    border: '#1e3a8a',
    dotColors: ['#030c1e', '#071738', '#3b82f6'],
  },
  {
    id: 'crimson',
    name: 'Life Safety Crimson',
    category: 'Discipline',
    badge: 'FIRE & LIFE SAFETY',
    description: 'Smoked obsidian base with precision emergency crimson accents; purpose-built for fire alarms, smoke dampers, and deluge systems.',
    bg: '#170407',
    surface: '#28080f',
    accent: '#ef4444',
    accentText: '#f87171',
    border: '#4c0519',
    dotColors: ['#170407', '#28080f', '#ef4444'],
  },
  {
    id: 'titanium',
    name: 'Monochrome Titanium',
    category: 'Operations',
    badge: 'ARCHITECTURAL',
    description: 'Neutral industrial charcoal with architectural silver-white highlights; inspired by precision CAD engineering schematics.',
    bg: '#0f1115',
    surface: '#1a1d24',
    accent: '#94a3b8',
    accentText: '#f1f5f9',
    border: '#333842',
    dotColors: ['#0f1115', '#1a1d24', '#94a3b8'],
  },
  {
    id: 'violet',
    name: 'Telemetry Violet',
    category: 'Discipline',
    badge: 'BMS & TELECOM',
    description: 'Deep cosmos navy with vivid telemetry violet accents; created for building management systems (BMS), CCTV, and telecom integration.',
    bg: '#0c061a',
    surface: '#160d2e',
    accent: '#a855f7',
    accentText: '#c084fc',
    border: '#3b0764',
    dotColors: ['#0c061a', '#160d2e', '#a855f7'],
  },
  {
    id: 'copper',
    name: 'Hydronic Copper',
    category: 'Discipline',
    badge: 'PIPING & PUMPS',
    description: 'Rich dark espresso with burnished copper/bronze accents; inspired by hydronic pipe loops, valves, and mechanical pump skids.',
    bg: '#170b04',
    surface: '#261309',
    accent: '#f97316',
    accentText: '#fb923c',
    border: '#431407',
    dotColors: ['#170b04', '#261309', '#f97316'],
  },
  {
    id: 'matrix',
    name: 'Terminal Phosphor',
    category: 'Environment',
    badge: 'FIELD CONSOLE',
    description: 'True OLED black with retro calibration phosphor green accents; maximum battery saver and ultra-sharp field tablet visibility.',
    bg: '#000000',
    surface: '#080d04',
    accent: '#84cc16',
    accentText: '#a3e635',
    border: '#1a2e05',
    dotColors: ['#000000', '#080d04', '#84cc16'],
  },
  {
    id: 'nordic',
    name: 'Nordic Frost',
    category: 'Environment',
    badge: 'CLEANROOM',
    description: 'Glacier-tinted deep slate with crisp cyan-blue accents; designed for pharmaceutical, healthcare, and cleanroom validation.',
    bg: '#03141e',
    surface: '#072130',
    accent: '#0ea5e9',
    accentText: '#38bdf8',
    border: '#0c4a6e',
    dotColors: ['#03141e', '#072130', '#0ea5e9'],
  },
  {
    id: 'solar',
    name: 'Daylight High-Contrast',
    category: 'Environment',
    badge: 'OUTDOOR SUNLIGHT',
    description: 'Crisp daylight light theme with deep charcoal typography and vivid sky blue accents; optimized for outdoor direct sunlight readability.',
    bg: '#f8fafc',
    surface: '#ffffff',
    accent: '#0284c7',
    accentText: '#0369a1',
    border: '#cbd5e1',
    dotColors: ['#f8fafc', '#ffffff', '#0284c7'],
  },
  {
    id: 'cyber',
    name: 'Cyberpunk Neon',
    category: 'Environment',
    badge: 'NIGHT SHIFT',
    description: 'Ultra-deep void canvas with vivid neon magenta and electric pink laser accents; engineered for night shift testing.',
    bg: '#05020c',
    surface: '#110620',
    accent: '#ec4899',
    accentText: '#f472b6',
    border: '#500724',
    dotColors: ['#05020c', '#110620', '#ec4899'],
  },
  {
    id: 'desert',
    name: 'Desert Dune',
    category: 'Environment',
    badge: 'CIVIL & ARID',
    description: 'Warm basalt dark earth base with desert ochre and rich brass accents; crafted for Middle East civil and MEP outdoor sites.',
    bg: '#120e09',
    surface: '#211a11',
    accent: '#d97706',
    accentText: '#f59e0b',
    border: '#452b0d',
    dotColors: ['#120e09', '#211a11', '#d97706'],
  },
  {
    id: 'ocean',
    name: 'Deep Ocean Trench',
    category: 'Discipline',
    badge: 'PLUMBING & WATER',
    description: 'Abyssal oceanic dark blue with deep marine teal highlights; tailored for chilled water plants, pumps, and water treatment.',
    bg: '#02131b',
    surface: '#052230',
    accent: '#14b8a6',
    accentText: '#2dd4bf',
    border: '#134e4a',
    dotColors: ['#02131b', '#052230', '#14b8a6'],
  },
  {
    id: 'steel',
    name: 'Carbon Steel',
    category: 'Operations',
    badge: 'HEAVY MECHANICAL',
    description: 'Cold gunmetal graphite surface with industrial safety hazard yellow accents; ideal for structural steel and plant rigging.',
    bg: '#0c0e12',
    surface: '#171a20',
    accent: '#eab308',
    accentText: '#facc15',
    border: '#3f3f46',
    dotColors: ['#0c0e12', '#171a20', '#eab308'],
  },
];

export function getThemeConfig(themeName: ThemeName): ThemeConfig {
  const match = THEMES_LIST.find((t) => t.id === themeName);
  return match || THEMES_LIST[0];
}

export function applyTheme(themeName: ThemeName): void {
  if (typeof document === 'undefined') return;
  const valid = THEMES_LIST.some((t) => t.id === themeName) ? themeName : 'slate';
  document.documentElement.setAttribute('data-theme', valid);
  document.body.setAttribute('data-theme', valid);
  try {
    localStorage.setItem('mep_theme', valid);
  } catch {
    // ignore
  }
}

export function applyCompactMode(isCompact: boolean): void {
  if (typeof document === 'undefined') return;
  if (isCompact) {
    document.documentElement.setAttribute('data-compact', 'true');
    document.body.setAttribute('data-compact', 'true');
  } else {
    document.documentElement.removeAttribute('data-compact');
    document.body.removeAttribute('data-compact');
  }
  try {
    localStorage.setItem('mep_compact', String(isCompact));
  } catch {
    // ignore
  }
}

export function initThemeAndPreferences(): void {
  if (typeof window === 'undefined') return;
  try {
    const savedTheme = (localStorage.getItem('mep_theme') as ThemeName) || 'slate';
    applyTheme(savedTheme);

    const savedCompact = localStorage.getItem('mep_compact') === 'true';
    applyCompactMode(savedCompact);
  } catch {
    applyTheme('slate');
  }
}

/**
 * Permanently saves the selected theme to the authenticated user's Firestore document.
 * Firestore is the permanent source of truth for the user's selected theme.
 * Updates the existing document in Firestore with merge: true to avoid creating duplicates.
 */
export async function saveUserThemePermanently(userId: string, themeName: ThemeName): Promise<void> {
  if (!userId) return;

  // 1. Immediately apply theme visually and update local state
  applyTheme(themeName);

  // 2. Update existing user document in Firestore: /users/{userId}
  try {
    const userRef = doc(db, 'users', userId);
    await setDoc(userRef, { theme: themeName }, { merge: true });
  } catch (err) {
    console.warn('[Firestore] Notice updating theme in users collection:', err);
  }

  // 3. Update existing userSettings document in Firestore: /userSettings/{userId}
  try {
    const settingsRef = doc(db, 'userSettings', userId);
    await setDoc(
      settingsRef,
      { userId, theme: themeName, updatedAt: new Date().toISOString() },
      { merge: true }
    );
  } catch (err) {
    console.warn('[Firestore] Notice updating theme in userSettings collection:', err);
  }

  // 4. Update server database state so Express memory & backup file stay synchronized
  try {
    await api.updateUserSettings({ theme: themeName });
  } catch (err) {
    console.warn('[API] Notice updating user settings on server:', err);
  }
}
