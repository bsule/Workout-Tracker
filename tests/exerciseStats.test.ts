import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  CHART_BOTTOM,
  CHART_TOP,
  chartGeometry,
  chartPoints,
  chartSlice,
  chartTileIndices,
  chartTileRange,
  chartTileWidth,
  dayValueKg,
  fmtMetric,
  graphEmptyMessage,
  graphHeaderLabel,
  pastDays,
  pickLastSession,
  repRecordRows,
  setNumbersOf,
  weightRepSets,
  xLabelIndices,
  yAxisScale,
} from "@lift/core/exerciseStats"
import { estimateOneRm } from "@lift/core/store/materialize"
import type { ExerciseHistoryDay, HistorySet } from "@lift/core"
import { historyDay, historySet } from "./helpers/build"

// These derivations were lifted verbatim from mobile's SetLoggerScreen
// (GraphPanel, SvgLineChart, SummaryPanel). The expectations pin mobile's
// behavior, which is the reference.

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 8, 24, 12, 0, 0))
})
afterEach(() => {
  vi.useRealTimers()
})

describe("dayValueKg", () => {
  const d = historyDay("2026-09-20", [
    [100, 5],
    [110, 2],
    [90, 8],
    [null, null],
  ])

  it("picks each metric's value and reps", () => {
    expect(dayValueKg(d, "heaviest", 1)).toEqual({ value: 110, reps: 2 })
    expect(dayValueKg(d, "one_rm", 1)).toEqual({
      value: estimateOneRm(110, 2),
      reps: 2,
    })
    expect(dayValueKg(d, "avg_weight", 1)).toEqual({ value: 100, reps: 15 })
    expect(dayValueKg(d, "per_set", 2)).toEqual({ value: 110, reps: 2 })
  })

  it("returns 0 for a missing set position or a cardio-only day", () => {
    expect(dayValueKg(d, "per_set", 4)).toEqual({ value: 0, reps: 0 })
    expect(dayValueKg(historyDay("2026-09-20", [[null, null]]), "heaviest", 1)).toEqual({
      value: 0,
      reps: 0,
    })
  })
})

describe("chartPoints", () => {
  it("sorts oldest first, drops empty days, and rounds in the display unit", () => {
    const days = [
      historyDay("2026-09-22", [[100, 5]]),
      historyDay("2026-09-20", [[null, null]]),
      historyDay("2026-09-18", [[60, 5]]),
    ]
    const kg = chartPoints(days, "heaviest", 1, "kg")
    expect(kg.map((p) => p.date)).toEqual(["2026-09-18", "2026-09-22"])
    const lb = chartPoints(days, "heaviest", 1, "lb")
    expect(lb.map((p) => p.value)).toEqual([132.3, 220.5])
  })
})

describe("graph labels", () => {
  it("names the header and the empty state like mobile", () => {
    expect(graphHeaderLabel("heaviest", 1)).toBe("Heaviest set")
    expect(graphHeaderLabel("per_set", 3)).toBe("3rd set")
    expect(graphHeaderLabel("one_rm", 1)).toBe("1RM")
    expect(graphHeaderLabel("avg_weight", 1)).toBe("Avg Weight")
    expect(graphEmptyMessage("per_set", 2)).toBe("No 2nd sets logged yet.")
    expect(graphEmptyMessage("avg_weight", 1)).toBe("No data for avg weight yet.")
    expect(graphEmptyMessage("one_rm", 1)).toBe("No data for 1rm yet.")
  })

  it("formats numbers", () => {
    expect(fmtMetric(100)).toBe("100")
    expect(fmtMetric(102.46)).toBe("102.5")
    expect(fmtMetric(undefined)).toBe("-")
    expect(fmtMetric(Infinity)).toBe("-")
  })
})

describe("yAxisScale", () => {
  it("uses a round step from a quarter of the span", () => {
    expect(yAxisScale([60, 80])).toMatchObject({ yMin: 60, yMax: 80, ticks: [80, 75, 70, 65, 60] })
    expect(yAxisScale([60, 100])).toMatchObject({ yMin: 60, yMax: 100, ticks: [100, 90, 80, 70, 60] })
    expect(yAxisScale([100, 190])).toMatchObject({ yMin: 100, yMax: 200, ticks: [200, 175, 150, 125, 100] })
    expect(yAxisScale([100, 300])).toMatchObject({ yMin: 100, yMax: 300, ticks: [300, 250, 200, 150, 100] })
    expect(yAxisScale([100, 700])).toMatchObject({ yMin: 0, yMax: 800, ticks: [800, 600, 400, 200, 0] })
  })

  it("adds a step when every value is equal, and lists ticks top down", () => {
    const s = yAxisScale([100, 100])
    expect(s).toMatchObject({ yMin: 100, yMax: 105 })
    expect(s.ticks).toEqual([105, 100])
  })

  it("floors yMin to the step and never below 0", () => {
    expect(yAxisScale([2, 12]).yMin).toBe(0)
    expect(yAxisScale([63, 77]).yMin).toBe(60)
  })
})

describe("xLabelIndices", () => {
  it("spreads up to 5 labels, first and last included", () => {
    expect(xLabelIndices(1)).toEqual([0])
    expect(xLabelIndices(2)).toEqual([0, 1])
    expect(xLabelIndices(5)).toEqual([0, 1, 2, 3, 4])
    expect(xLabelIndices(11)).toEqual([0, 3, 5, 8, 10])
  })
})

describe("pastDays", () => {
  it("keeps days on or before the current date", () => {
    const days = [historyDay("2026-09-26", []), historyDay("2026-09-24", []), historyDay("2026-09-20", [])]
    expect(pastDays(days, "2026-09-24").map((d) => d.date)).toEqual([
      "2026-09-24",
      "2026-09-20",
    ])
  })
})

describe("pickLastSession", () => {
  const days = [
    historyDay("2026-09-26", [[100, 5]]),
    historyDay("2026-09-24", [[100, 5]]),
    historyDay("2026-09-20", [[100, 5]]),
  ]

  it("skips days after today", () => {
    expect(pickLastSession(days)?.date).toBe("2026-09-24")
  })

  it("skips the excluded date and anything after it", () => {
    expect(pickLastSession(days, "2026-09-24")?.date).toBe("2026-09-20")
    expect(pickLastSession(days, "2026-09-20")).toBeNull()
  })
})

describe("rep records", () => {
  const days = [
    historyDay("2026-09-22", [
      [100, 5],
      [105, 3],
    ]),
    historyDay("2026-09-18", [
      [102.5, 5],
      [80, 10],
      [null, null],
    ]),
  ]
  const wr = weightRepSets(days)

  it("flattens weight x reps sets with their set numbers", () => {
    expect(wr).toHaveLength(4)
    expect(setNumbersOf(wr)).toEqual([1, 2])
  })

  it("keeps the heaviest set per rep count and counts every use", () => {
    const rows = repRecordRows(wr, "weight")
    expect(rows.map((r) => [r.reps, r.weightKg, r.date, r.count])).toEqual([
      [3, 105, "2026-09-22", 1],
      [5, 102.5, "2026-09-18", 2],
      [10, 80, "2026-09-18", 1],
    ])
    expect(rows[0].share).toBe(1)
  })

  it("marks exactly one top 1RM row", () => {
    const rows = repRecordRows(wr, "reps")
    expect(rows.map((r) => r.reps)).toEqual([10, 5, 3])
    const tops = rows.filter((r) => r.isTopOneRm)
    expect(tops).toHaveLength(1)
    const best = Math.max(...rows.map((r) => r.oneRmKg))
    expect(tops[0].oneRmKg).toBe(best)
  })

  it("sorts recent by date, then weight", () => {
    const rows = repRecordRows(wr, "recent")
    expect(rows.map((r) => r.reps)).toEqual([3, 5, 10])
  })

  it("breaks equal-looking weights on reps", () => {
    const tie = weightRepSets([
      historyDay("2026-09-10", [
        [100, 3],
        [100.0001, 5],
      ]),
    ])
    expect(repRecordRows(tie, "weight").map((r) => r.reps)).toEqual([5, 3])
  })
})

describe("chartGeometry", () => {
  const scale = { yMin: 0, yMax: 100 }
  const pts = (...v: number[]) => v.map((value) => ({ value }))

  it("fills the visible width, and grows past it for a long history", () => {
    expect(chartGeometry(pts(1, 2, 3), scale, 300).contentW).toBe(300)
    expect(chartGeometry(pts(...Array(20).fill(1)), scale, 300).contentW).toBe(18 + 19 * 58 + 18)
  })

  it("runs from the left inset to the right one, and centers a single point", () => {
    const g = chartGeometry(pts(1, 2, 3), scale, 300)
    expect([0, 1, 2].map(g.xFor)).toEqual([18, 150, 282])
    expect(chartGeometry(pts(1), scale, 300).xFor(0)).toBe(150)
  })

  it("maps the scale onto the drawing area and closes the area at its floor", () => {
    const g = chartGeometry(pts(0, 100), scale, 300)
    expect(g.yFor(100)).toBe(CHART_TOP)
    expect(g.yFor(0)).toBe(CHART_BOTTOM)
    expect(g.linePath).toBe("M 18 196 L 282 12")
    expect(g.areaPath).toBe("M 18 196 L 18 196 L 282 12 L 282 196 Z")
  })

  it("picks the nearest point, the first of two equally close", () => {
    const g = chartGeometry(pts(1, 2, 3), scale, 300)
    expect(g.nearestIndex(-50)).toBe(0)
    expect(g.nearestIndex(84)).toBe(0)
    expect(g.nearestIndex(85)).toBe(1)
    expect(g.nearestIndex(999)).toBe(2)
  })
})

describe("chart tiles", () => {
  // A fixed seed, so a failure repeats.
  let seed = 7
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647

  const RATIOS = [1, 1.3312, 1.5, 2, 2.625, 2.75, 2.8125, 3, 3.5]
  const chart = (n: number, visibleW: number) => {
    const points = Array.from({ length: n }, () => ({ value: 20 + Math.floor(rnd() * 200) }))
    const scale = yAxisScale(points.map((p) => p.value))
    return { points, ...chartGeometry(points, scale, visibleW) }
  }

  it("is whole points, and whole pixels on real screen densities", () => {
    for (const ratio of RATIOS) {
      const w = chartTileWidth(ratio)
      expect(Number.isInteger(w)).toBe(true)
      // 1.3312 (tvdpi) has no such width near 384, and keeps 384.
      if (ratio !== 1.3312) expect(w * ratio).toBeCloseTo(Math.round(w * ratio), 6)
    }
  })

  it("draws the whole chart as chartGeometry does", () => {
    for (const n of [1, 2, 5, 6]) {
      const c = chart(n, 320.5)
      const slice = chartSlice(c.points, c.xFor, c.yFor, 0, c.contentW)
      expect(slice).toMatchObject({ from: 0, to: n - 1, labels: xLabelIndices(n) })
      expect(slice.linePath).toBe(c.linePath)
      expect(slice.areaPath).toBe(c.areaPath)
    }
  })

  it("has tiles under offset 0 too while the chart has not moved on Android", () => {
    for (const visibleW of [296, 384, 900]) {
      for (const n of [8, 20, 600]) {
        const c = chart(n, visibleW)
        const tileW = 384
        const range = chartTileRange(c.contentW - visibleW, visibleW, c.contentW, tileW)
        const mounted = chartTileIndices(range, visibleW, tileW, true)
        expect(new Set(mounted).size).toBe(mounted.length)
        // Both the window a native view may open on and the one asked for.
        for (const x of [0, c.contentW - visibleW]) {
          for (let px = x; px < x + visibleW; px += 8) expect(mounted).toContain(Math.floor(px / tileW))
        }
        expect(mounted.length).toBeLessThanOrEqual(range.last - range.first + 1 + Math.floor(visibleW / tileW) + 1)
        expect(mounted.every((t) => t * tileW < c.contentW)).toBe(true)
        expect(chartTileIndices(range, visibleW, tileW, false)[0]).toBe(range.first)
      }
    }
  })

  it("mounts tiles that hold everything a visible pixel shows, at any offset", () => {
    for (let run = 0; run < 400; run++) {
      const n = 1 + Math.floor(rnd() ** 2 * (run % 50 === 0 ? 3000 : 300))
      const visibleW = 200 + rnd() * 1200
      const tileW = chartTileWidth(RATIOS[run % RATIOS.length])
      const c = chart(n, visibleW)
      const end = c.contentW - visibleW
      // Past both ends too: iOS rubber-bands.
      const scrollX = run % 5 === 0 ? end : -100 + rnd() * (end + 200)
      const x = Math.min(Math.max(0, scrollX), end)
      const direction = (run % 3) - 1
      const { first, last } = chartTileRange(scrollX, visibleW, c.contentW, tileW, direction)

      // No gap in the window, nor two tiles' width to either side of it.
      // Five tiles' width on the side the chart is moving to.
      const before = (direction < 0 ? 5 : 2) * tileW
      const after = (direction > 0 ? 5 : 2) * tileW
      expect(first * tileW).toBeLessThanOrEqual(Math.max(0, x - before))
      expect((last + 1) * tileW).toBeGreaterThanOrEqual(Math.min(c.contentW, x + visibleW + after))
      expect(last * tileW).toBeLessThan(c.contentW)
      // The ceiling on what is mounted, however long the history.
      const span = direction ? 7 : 4
      expect(last - first + 1).toBeLessThanOrEqual(Math.ceil((visibleW + span * tileW) / tileW) + 1)

      const labelled = xLabelIndices(n)
      for (let t = first; t <= last; t++) {
        const x0 = t * tileW
        const x1 = Math.min(x0 + tileW, c.contentW)
        const slice = chartSlice(c.points, c.xFor, c.yFor, x0, x1 - x0)
        const touches = (a: number, b: number) => b >= x0 && a <= x1
        const problems: string[] = []
        for (let i = 0; i < n; i++) {
          const px = c.xFor(i)
          const drawn = i >= slice.from && i <= slice.to
          // The dot's touch circle.
          if (touches(px - 22, px + 22) && !drawn) problems.push(`point ${i}`)
          // The segment to the next point, with its miter.
          if (i + 1 < n && touches(px - 4, c.xFor(i + 1) + 4) && !(drawn && i + 1 <= slice.to))
            problems.push(`segment ${i}`)
          // A date label is under 70 wide.
          if (labelled.includes(i) && touches(px - 35, px + 35) && !slice.labels.includes(i))
            problems.push(`label ${i}`)
        }
        expect(problems).toEqual([])
        // A tile's own work does not grow with the history.
        expect(slice.to - slice.from).toBeLessThanOrEqual(Math.ceil((tileW + 48) / 58) + 2)

        const at = (i: number) => `${c.xFor(i) - x0} ${c.yFor(c.points[i].value)}`
        const ids = Array.from({ length: slice.to - slice.from + 1 }, (_, k) => slice.from + k)
        expect(slice.linePath).toBe(`M ${ids.map(at).join(" L ")}`)
        expect(slice.areaPath).toBe(
          `M ${c.xFor(slice.from) - x0} ${CHART_BOTTOM} L ${ids.map(at).join(" L ")} L ${c.xFor(slice.to) - x0} ${CHART_BOTTOM} Z`
        )
      }
    }
  })
})
