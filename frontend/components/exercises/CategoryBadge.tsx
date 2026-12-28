"use client"

import type { Category } from "@/types"
import { cn } from "@/lib/utils"
import { useCategoryStyles } from "@/components/categories/CategoryStylesProvider"

/** A category's color: the user's override or the theme default (both
 *  arrive as --cat-<slug>), else muted for a slug with neither, like a
 *  deleted custom category. */
export function categoryColor(category: Category): string {
  return `var(--cat-${category}, var(--muted-foreground))`
}

export function CategoryDot({
  category,
  size = "md",
  className,
}: {
  category: Category
  size?: "sm" | "md"
  className?: string
}) {
  const { labels } = useCategoryStyles()
  return (
    <span
      className={cn(
        "inline-block rounded-full",
        size === "sm" ? "size-2" : "size-2.5",
        className
      )}
      style={{ backgroundColor: categoryColor(category) }}
      aria-label={labels[category]}
    />
  )
}
