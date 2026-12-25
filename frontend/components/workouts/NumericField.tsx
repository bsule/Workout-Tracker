"use client"

import { useState } from "react"
import { Minus, Plus } from "lucide-react"
import {
  acceptClockText,
  acceptNumericText,
  formatCardioTime,
  stepNumericValue,
} from "@lift/core/setLogger"

/**
 * A number input with +/- steppers. The text is buffered locally, so "" and
 * "1." survive while typing instead of snapping back to "0" and "1". It
 * resyncs from `value` only when that differs from what the text parses to
 * (a stepper click, an edit loading a set).
 */
export function NumericField({
  label,
  unit,
  value,
  step,
  min,
  onChange,
  allowDecimal = false,
  clock = false,
}: {
  label: string
  unit?: string
  value: number
  step: number
  min: number
  onChange: (v: number) => void
  allowDecimal?: boolean
  /** Cardio time: shows and takes minutes as a clock ("32:00", "32:18"). */
  clock?: boolean
}) {
  const accept = (t: string) => (clock ? acceptClockText(t) : acceptNumericText(t, allowDecimal))
  const show = (v: number) => (clock ? formatCardioTime(v) : String(v))
  const stepBy = (delta: number) =>
    onChange(clock ? Math.max(min, value + delta) : stepNumericValue(value, delta, min))
  const [text, setText] = useState(() => show(value))
  const [syncedValue, setSyncedValue] = useState(value)
  if (value !== syncedValue) {
    setSyncedValue(value)
    const parsed = accept(text)?.value
    if (parsed !== value) setText(show(value))
  }

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </label>
        {unit && (
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/70">
            {unit}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => stepBy(-step)}
          className="flex size-12 items-center justify-center rounded-xl border border-foreground/10 bg-foreground/[.03] text-foreground/80 transition-colors hover:border-foreground/20 hover:bg-foreground/[.06] active:translate-y-px"
          aria-label={`Decrease ${label}`}
        >
          <Minus className="size-5" />
        </button>
        <input
          type="text"
          inputMode={allowDecimal ? "decimal" : "numeric"}
          aria-label={label}
          value={text}
          onChange={(e) => {
            // Text that is not a number ("1.2.3") is refused, so what the
            // field shows is always what Save stores.
            const next = accept(e.target.value)
            if (!next) return
            setText(next.text)
            onChange(next.value)
          }}
          onFocus={(e) => e.target.select()}
          className="h-12 w-full min-w-0 flex-1 rounded-xl border border-foreground/10 bg-foreground/[.03] px-3 text-center font-mono text-3xl font-semibold tabular-nums tracking-tight focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        <button
          type="button"
          onClick={() => stepBy(step)}
          className="flex size-12 items-center justify-center rounded-xl border border-foreground/10 bg-foreground/[.03] text-foreground/80 transition-colors hover:border-foreground/20 hover:bg-foreground/[.06] active:translate-y-px"
          aria-label={`Increase ${label}`}
        >
          <Plus className="size-5" />
        </button>
      </div>
    </div>
  )
}
