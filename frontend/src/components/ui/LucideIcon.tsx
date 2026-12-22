import {
  Banknote,
  Briefcase,
  CalendarClock,
  Car,
  Coffee,
  CreditCard,
  Dumbbell,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  PiggyBank,
  Plane,
  Shield,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  Utensils,
  Wallet,
  Zap,
  type LucideProps,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { SemanticColor } from '../../types'

export const ICON_MAP: Record<string, ComponentType<LucideProps>> = {
  banknote: Banknote,
  briefcase: Briefcase,
  'calendar-clock': CalendarClock,
  car: Car,
  coffee: Coffee,
  'credit-card': CreditCard,
  dumbbell: Dumbbell,
  film: Film,
  gift: Gift,
  'graduation-cap': GraduationCap,
  'heart-pulse': HeartPulse,
  home: Home,
  landmark: Landmark,
  laptop: Laptop,
  'piggy-bank': PiggyBank,
  plane: Plane,
  shield: Shield,
  'shopping-bag': ShoppingBag,
  smartphone: Smartphone,
  sparkles: Sparkles,
  tag: Tag,
  target: Target,
  'trending-up': TrendingUp,
  utensils: Utensils,
  wallet: Wallet,
  zap: Zap,
}

export const ICON_OPTIONS = Object.keys(ICON_MAP)

export function LucideIcon({
  name,
  className = 'w-5 h-5',
}: {
  name?: string | null
  className?: string
}) {
  const Icon = (name && ICON_MAP[name]) || Tag
  return <Icon className={className} aria-hidden="true" />
}

export const COLOR_TEXT_CLASS: Record<SemanticColor, string> = {
  brand: 'text-brand',
  income: 'text-income',
  vault: 'text-vault',
  danger: 'text-danger',
  warning: 'text-warning',
  info: 'text-info',
  muted: 'text-muted',
}

export const COLOR_SOFT_BG_CLASS: Record<SemanticColor, string> = {
  brand: 'bg-brand/15 text-brand',
  income: 'bg-income/15 text-income',
  vault: 'bg-vault/15 text-vault',
  danger: 'bg-danger/15 text-danger',
  warning: 'bg-warning/15 text-warning',
  info: 'bg-info/15 text-info',
  muted: 'bg-elevated text-muted',
}

export const COLOR_BAR_CLASS: Record<SemanticColor, string> = {
  brand: 'bg-brand',
  income: 'bg-income',
  vault: 'bg-vault',
  danger: 'bg-danger',
  warning: 'bg-warning',
  info: 'bg-info',
  muted: 'bg-muted',
}
