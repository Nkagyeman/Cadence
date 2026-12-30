import {
  Bed,
  BookOpen,
  Brain,
  Briefcase,
  Calendar,
  Car,
  CheckSquare,
  Clock,
  Code,
  Coffee,
  Droplet,
  Dumbbell,
  Flame,
  Headphones,
  Heart,
  Laptop,
  Leaf,
  Mail,
  Moon,
  Music,
  PenLine,
  ShoppingBag,
  Sparkles,
  Sun,
  Target,
  Users,
  Utensils,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { TaskCategory } from '../../types.js';
import type { CategoryColorToken } from './types.js';

export interface ColorTokenStyle {
  solid: string;
  wash: string;
  deep: string;
  ring: string;
  progressFill: string;
  label: string;
}

export const COLOR_TOKEN_STYLES: Record<CategoryColorToken, ColorTokenStyle> = {
  sky: {
    solid: '#38A3E0',
    wash: 'rgba(56, 163, 224, 0.14)',
    deep: '#1D7CB8',
    ring: 'rgba(56, 163, 224, 0.36)',
    progressFill: 'rgba(56, 163, 224, 0.25)',
    label: 'Sky',
  },
  indigo: {
    solid: '#5B7CFA',
    wash: 'rgba(91, 124, 250, 0.14)',
    deep: '#3C59C8',
    ring: 'rgba(91, 124, 250, 0.36)',
    progressFill: 'rgba(91, 124, 250, 0.25)',
    label: 'Indigo',
  },
  mint: {
    solid: '#2FA58E',
    wash: 'rgba(47, 165, 142, 0.14)',
    deep: '#1E7A68',
    ring: 'rgba(47, 165, 142, 0.36)',
    progressFill: 'rgba(47, 165, 142, 0.25)',
    label: 'Mint',
  },
  amber: {
    solid: '#D6952A',
    wash: 'rgba(214, 149, 42, 0.15)',
    deep: '#9E6A12',
    ring: 'rgba(214, 149, 42, 0.38)',
    progressFill: 'rgba(214, 149, 42, 0.26)',
    label: 'Amber',
  },
  coral: {
    solid: '#DF6E6E',
    wash: 'rgba(223, 110, 110, 0.15)',
    deep: '#B34343',
    ring: 'rgba(223, 110, 110, 0.38)',
    progressFill: 'rgba(223, 110, 110, 0.26)',
    label: 'Coral',
  },
  lavender: {
    solid: '#8673D6',
    wash: 'rgba(134, 115, 214, 0.15)',
    deep: '#5C4AA8',
    ring: 'rgba(134, 115, 214, 0.38)',
    progressFill: 'rgba(134, 115, 214, 0.26)',
    label: 'Lavender',
  },
};

const CATEGORY_TO_TOKEN: Record<TaskCategory, CategoryColorToken> = {
  work: 'sky',
  deep: 'indigo',
  health: 'mint',
  errands: 'amber',
  personal: 'lavender',
};

const CATEGORY_DEFAULT_ICON: Record<TaskCategory, string> = {
  work: 'briefcase',
  deep: 'brain',
  health: 'dumbbell',
  errands: 'shopping-bag',
  personal: 'book-open',
};

export function categoryToColorToken(category?: TaskCategory): CategoryColorToken {
  if (!category) return 'sky';
  return CATEGORY_TO_TOKEN[category] ?? 'sky';
}

export function resolveColorTokenStyle(
  token?: CategoryColorToken | null,
  category?: TaskCategory
): ColorTokenStyle {
  if (token && COLOR_TOKEN_STYLES[token]) {
    return COLOR_TOKEN_STYLES[token];
  }
  return COLOR_TOKEN_STYLES[categoryToColorToken(category)];
}

export const ICON_REGISTRY: Record<string, LucideIcon> = {
  sun: Sun,
  coffee: Coffee,
  'book-open': BookOpen,
  code: Code,
  briefcase: Briefcase,
  dumbbell: Dumbbell,
  utensils: Utensils,
  moon: Moon,
  mail: Mail,
  'check-square': CheckSquare,
  target: Target,
  headphones: Headphones,
  car: Car,
  'shopping-bag': ShoppingBag,
  heart: Heart,
  droplet: Droplet,
  'pen-line': PenLine,
  users: Users,
  clock: Clock,
  flame: Flame,
  sparkles: Sparkles,
  brain: Brain,
  music: Music,
  bed: Bed,
  calendar: Calendar,
  laptop: Laptop,
  leaf: Leaf,
  zap: Zap,
};

export function getIconComponent(
  iconKey?: string | null,
  category?: TaskCategory
): LucideIcon {
  if (iconKey && ICON_REGISTRY[iconKey]) {
    return ICON_REGISTRY[iconKey];
  }
  if (category) {
    const fallbackKey = CATEGORY_DEFAULT_ICON[category];
    if (fallbackKey && ICON_REGISTRY[fallbackKey]) {
      return ICON_REGISTRY[fallbackKey];
    }
  }
  return Sparkles;
}
