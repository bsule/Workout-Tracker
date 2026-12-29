import { existsSync, readdirSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import nextConfig from "../frontend/next.config"
import { ROUTE_SHELLS } from "../frontend/lib/routeShells"

const app = join(dirname(fileURLToPath(import.meta.url)), "../frontend/app")
const pages = readdirSync(app, { recursive: true, encoding: "utf8" })
  .filter((f) => /(^|\/)page\.tsx$/.test(f))
  .map((f) => "/" + relative(app, dirname(join(app, f))))

describe("web route shells", () => {
  it("keeps one shell per route", () => {
    expect(nextConfig.cacheComponents).toBe(true)
    expect(nextConfig.partialPrefetching).toBe(true)
  })

  it("prefetches a shell for every dynamic route", () => {
    const dynamic = pages.filter((p) => p.includes("["))
    for (const route of dynamic) {
      const pattern = new RegExp(`^${route.replace(/\[\w+\]/g, "[^/]+")}$`)
      const shell = ROUTE_SHELLS.find((href) => pattern.test(href) && !pages.includes(href))
      expect(shell, route).toBeDefined()
    }
    expect(ROUTE_SHELLS).toHaveLength(dynamic.length)
  })

  // Without a template at a level, Next keeps the page left there, state and all.
  it("has a template wherever sibling pages can be swapped", () => {
    const parents = new Set<string>()
    for (const page of pages) {
      const parts = page.split("/").filter(Boolean)
      for (let i = 0; i < parts.length; i++) parents.add(parts.slice(0, i).join("/"))
    }
    for (const parent of parents) {
      expect(existsSync(join(app, parent, "template.tsx")), `app/${parent}`).toBe(true)
    }
  })
})
