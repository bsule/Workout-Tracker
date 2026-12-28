"use client"

import Link from "next/link"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AuthCard, AuthField, PasswordInput } from "@/components/auth/AuthCard"
import { useAuth } from "@/components/auth/AuthProvider"
import { ApiError } from "@/lib/api"

const schema = z.object({
  // No length rule: Settings once allowed shorter names.
  username: z.string().trim().min(1, "Enter your username"),
  password: z.string().min(8, "Password must be at least 8 characters"),
})

type FormValues = z.infer<typeof schema>

export default function LoginPage() {
  const router = useRouter()
  const { login } = useAuth()
  const [serverError, setServerError] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) })

  async function onSubmit(data: FormValues) {
    setServerError(null)
    try {
      await login({ username: data.username.trim(), password: data.password })
      router.push("/workouts")
    } catch (err) {
      setServerError(
        err instanceof ApiError ? err.message : "Sign in failed. Try again."
      )
    }
  }

  return (
    <AuthCard
      title="Welcome back"
      subtitle="Sign in to your LIFT account"
      footer={
        <>
          Don&apos;t have an account?{" "}
          <Link href="/signup" className="font-medium text-primary hover:underline">
            Sign up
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

        <AuthField id="password" label="Password" error={errors.password?.message}>
          <PasswordInput
            id="password"
            {...register("password")}
            aria-invalid={!!errors.password}
          />
        </AuthField>

        {serverError && (
          <p className="text-xs text-destructive">{serverError}</p>
        )}

        <Button
          type="submit"
          className="mt-2 h-10 w-full font-semibold"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthCard>
  )
}
