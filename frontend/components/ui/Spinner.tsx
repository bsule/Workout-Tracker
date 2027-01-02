/** `size` is the visual size in px (square). */
function Spinner({ size }: { size: number }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className="inline-block"
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="size-full animate-spin"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.18"
          strokeWidth="3"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          className="text-primary"
        />
      </svg>
    </span>
  )
}

/** Centered spinner block for inline loading regions (tab content, lists). */
export function LoadingBlock() {
  return (
    <div className="flex items-center justify-center py-10 text-muted-foreground">
      <Spinner size={28} />
    </div>
  )
}

/** Full-page spinner — fills the available main area and centers in both axes. */
export function FullPageLoader() {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center text-muted-foreground">
      <Spinner size={36} />
    </div>
  )
}
