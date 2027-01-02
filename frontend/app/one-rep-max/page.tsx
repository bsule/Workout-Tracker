"use client"

import { useMemo, useState } from "react"
import { formatWeight } from "@lift/core/units"
import {
  ONE_RM_PERCENTS,
  oneRmDisplay as toOneRmDisplay,
  oneRmKgFromDisplay,
  percentOfOneRm,
} from "@lift/core/oneRepMax"
import { PageWrapper } from "@/components/layout/PageWrapper"
import { NumericField } from "@/components/workouts/NumericField"
import { useWeightStep, useWeightUnit } from "@/components/settings/SettingsProvider"

export default function OneRepMaxPage() {
  const unit = useWeightUnit()
  const step = useWeightStep()
  const [weight, setWeight] = useState<number>(unit === "kg" ? 60 : 135)
  const [reps, setReps] = useState<number>(5)

  const oneRmKg = useMemo(
    () => oneRmKgFromDisplay(weight, reps, unit),
    [weight, reps, unit]
  )
  const oneRmDisplay = toOneRmDisplay(oneRmKg, unit)

  return (
    <PageWrapper>
      <main className="mx-auto w-full max-w-md px-4 py-8 sm:py-10">
        <header className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight">1 Rep Max</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Estimates your single-rep max from a working set using the
            Brzycki formula.
          </p>
        </header>

        <div className="rounded-2xl border border-foreground/10 bg-card/40 p-6 text-center">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
            Estimated 1RM
          </p>
          <div className="mt-1 flex items-baseline justify-center gap-2">
            <span className="font-mono text-5xl font-extrabold tabular-nums text-foreground">
              {formatWeight(oneRmKg, unit)}
            </span>
            <span className="text-base font-semibold text-muted-foreground">
              {unit}
            </span>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-foreground/10 bg-card/40 p-5">
          <NumericField
            label="Weight"
            unit={unit}
            value={weight}
            step={step}
            min={0}
            onChange={setWeight}
            allowDecimal
          />
          <div className="h-4" />
          <NumericField
            label="Reps"
            value={reps}
            step={1}
            min={1}
            onChange={setReps}
          />
        </div>

        {oneRmDisplay > 0 && reps > 0 && (
          <div className="mt-4 rounded-2xl border border-foreground/10 bg-card/40 p-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
              % of 1RM
            </p>
            {ONE_RM_PERCENTS.map((pct) => {
              const w = percentOfOneRm(oneRmDisplay, pct, unit)
              return (
                <div
                  key={pct}
                  className="flex items-center border-b border-foreground/5 py-2 last:border-b-0"
                >
                  <span className="w-14 text-sm font-semibold text-muted-foreground">
                    {pct}%
                  </span>
                  <span className="flex-1 text-right font-mono text-base font-semibold tabular-nums">
                    {w}{" "}
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {unit}
                    </span>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </main>
    </PageWrapper>
  )
}
