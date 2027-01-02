// AsyncStorage-backed mirror of frontend/components/categories/CategoryStylesProvider.tsx.
// Per-device only — matches the web's localStorage semantics.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import AsyncStorage from "@react-native-async-storage/async-storage"
import type { Category } from "@lift/core"
import {
  CATEGORY_STYLES_STORAGE_KEY,
  COLOR_PALETTE,
  addCategoryEntry,
  deriveCategoryStyles,
  isDefaultCategory,
  parseCategoryEntriesJson,
  removeCategoryEntry,
  resetCategoryEntry,
  setCategoryColor,
  setCategoryLabel,
  stateFromEntries,
  type CategoryEntries,
  type CategoryStylesState,
  type CategoryStylesView,
} from "@lift/core/categoryStyles"
import { watchLink } from "../watch"

// The palette, labels, slug rules and entry edits live in
// @lift/core/categoryStyles so the web app follows the same rules. This file
// keeps the React state, AsyncStorage, and the theme's default colors.
export { COLOR_PALETTE }

const STORAGE_KEY = CATEGORY_STYLES_STORAGE_KEY

type Entries = CategoryEntries

interface CategoryStylesValue extends CategoryStylesView {
  setLabel: (category: Category, label: string) => void
  setColor: (category: Category, color: string) => void
  resetCategory: (category: Category) => void
  isDefault: (category: Category) => boolean
  addCategory: (label: string, color: string) => Category | null
  removeCategory: (category: Category) => void
}

const Ctx = createContext<CategoryStylesValue | null>(null)

/** Null when storage could not be read: not the same as nothing saved. */
async function loadEntries(): Promise<Entries | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 500))
    try {
      return parseCategoryEntriesJson(await AsyncStorage.getItem(STORAGE_KEY))
    } catch (e) {
      console.warn("Couldn't read category styles", e)
    }
  }
  return null
}

export function CategoryStylesProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CategoryStylesState>(() => stateFromEntries({}))
  const { entries } = state
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const loaded = await loadEntries()
      // Stay unhydrated after a failed read, so the save effect below cannot
      // write an empty object over what is stored.
      if (cancelled || !loaded) return
      setState(stateFromEntries(loaded))
      setHydrated(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
      .then(watchLink.changed)
      .catch(() => {})
  }, [entries, hydrated])

  // An edit that changes nothing keeps the same state, so nothing re-renders.
  const editEntries = useCallback((edit: (prev: Entries) => Entries) => {
    setState((prev) => {
      const next = edit(prev.entries)
      return next === prev.entries ? prev : { ...prev, entries: next }
    })
  }, [])

  const setLabel = useCallback((category: Category, label: string) => {
    editEntries((prev) => setCategoryLabel(prev, category, label))
  }, [editEntries])

  const setColor = useCallback((category: Category, color: string) => {
    editEntries((prev) => setCategoryColor(prev, category, color))
  }, [editEntries])

  const resetCategory = useCallback((category: Category) => {
    editEntries((prev) => resetCategoryEntry(prev, category))
  }, [editEntries])

  const addCategory = useCallback(
    (label: string, color: string): Category | null => {
      // The slug is returned at once, so it comes from the current state.
      const added = addCategoryEntry(state, label, color)
      if (!added) return null
      setState((prev) => addCategoryEntry(prev, label, color)?.state ?? prev)
      return added.slug
    },
    [state]
  )

  const removeCategory = useCallback((category: Category) => {
    setState((prev) => removeCategoryEntry(prev, category))
  }, [])

  const value = useMemo<CategoryStylesValue>(
    () => ({
      ...deriveCategoryStyles(state),
      setLabel,
      setColor,
      resetCategory,
      isDefault: (c: Category) => isDefaultCategory(c),
      addCategory,
      removeCategory,
    }),
    [state, setLabel, setColor, resetCategory, addCategory, removeCategory]
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCategoryStyles(): CategoryStylesValue {
  const ctx = useContext(Ctx)
  if (!ctx) {
    throw new Error(
      "useCategoryStyles must be used within CategoryStylesProvider"
    )
  }
  return ctx
}

// Hook resolver for a single category's color. Falls back to the theme's
// default category palette, then to muted.
import { theme } from "../theme/theme"
export function useCategoryColor(slug: string): string {
  const { colors } = useCategoryStyles()
  return (
    colors[slug] ?? theme.colors.cat[slug] ?? theme.colors.muted
  )
}

// Hook resolver for a category's display label.
export function useCategoryLabel(slug: string): string {
  const { labels } = useCategoryStyles()
  return labels[slug] ?? slug
}
