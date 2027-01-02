"use client"

import type { Category } from "@/types"
import { categoryVar, cn } from "@/lib/utils"
import { useCategoryStyles } from "@/components/categories/CategoryStylesProvider"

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
      style={{ backgroundColor: categoryVar(category) }}
      aria-label={labels[category]}
    />
  )
}
