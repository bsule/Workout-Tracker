import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import type { Category } from "@/types"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function categoryVar(category: Category): string {
  // A category this browser has no style for (deleted, or synced from another).
  return `var(--cat-${category}, var(--muted-foreground))`
}
