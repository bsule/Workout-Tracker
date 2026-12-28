"use client"

import Link from "next/link"
import { useForm, useWatch } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AuthCard, AuthField, PasswordInput } from "@/components/auth/AuthCard"
import { useAuth } from "@/components/auth/AuthProvider"
import { ApiError } from "@/lib/api"

const schema = z
  .object({
    username: z.string().trim().min(3, "Username must be at least 3 characters"),
    email: z.string().trim().email("Enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })

type FormValues = z.infer<typeof schema>

function PasswordStrength({ password }: { password: string }) {
  const score = Math.min(
    4,
    [/.{8,}/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) =>
      r.test(password)
    ).length
  )
  const labels = ["", "Weak", "Fair", "Good", "Strong"]
  const colors = [
    "bg-muted",
    "bg-destructive",
    "bg-amber-500",
    "bg-yellow-400",
    "bg-emerald-500",
  ]

  return (
    <div className="flex items-center gap-2 mt-1">
      <div className="flex flex-1 gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-all ${
              i <= score ? colors[score] : "bg-foreground/8"
            }`}
          />
        ))}
      </div>
      {password && (
        <span className="text-xs text-muted-foreground w-12 text-right">
          {labels[score]}
        </span>
      )}
    </div>
  )
}

export default function SignupPage() {
  const router = useRouter()
  const { signup } = useAuth()
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  // useWatch, not watch(): the React Compiler cannot memoize around watch().
  const password = useWatch({ control, name: "password", defaultValue: "" })

  async function onSubmit(data: FormValues) {
    setServerError(null)
    try {
      await signup({
        username: data.username.trim(),
        email: data.email.trim(),
        password: data.password,
      })
      router.push("/workouts")
    } catch (err) {
      setServerError(
        err instanceof ApiError ? err.message : "Sign up failed. Try again."
      )
    }
  }

  return (
    <AuthCard
      title="Create your account"
      subtitle="Start tracking your workouts today"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
        <AuthField id="username" label="Username" error={errors.username?.message}>
          <Input
            id="username"
            type="text"
            placeholder="your_username"
            className="h-10"
            {...register("username")}
            aria-invalid={!!errors.username}
          />
        </AuthField>

        <AuthField id="email" label="Email" error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            className="h-10"
            {...register("email")}
            aria-invalid={!!errors.email}
          />
        </AuthField>

        <AuthField id="password" label="Password" error={errors.password?.message}>
          <PasswordInput
            id="password"
            {...register("password")}
            aria-invalid={!!errors.password}
          />
          <PasswordStrength password={password} />
        </AuthField>

        <AuthField id="confirmPassword" label="Confirm Password" error={errors.confirmPassword?.message}>
          <Input
            id="confirmPassword"
            type="password"
            placeholder="••••••••"
            className="h-10"
            {...register("confirmPassword")}
            aria-invalid={!!errors.confirmPassword}
          />
        </AuthField>

        {serverError && (
          <p className="text-xs text-destructive">{serverError}</p>
        )}

        <Button
          type="submit"
          className="mt-2 h-10 w-full bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Creating account…" : "Create account"}
        </Button>
      </form>
    </AuthCard>
  )
}
