import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FreshOnReturn } from "../frontend/components/layout/FreshOnReturn"

describe("FreshOnReturn", () => {
  // A page still loading must suspend inside FreshOnReturn. Caught above it,
  // React hides FreshOnReturn too, whose cleanup drops the page, which ends the
  // suspense, and round again until the app shows an error screen.
  it("catches a page that is still loading", () => {
    const never = new Promise(() => {})
    const Page = () => { throw never }
    const html = renderToStaticMarkup(
      createElement("main", null, createElement(FreshOnReturn, null, createElement(Page)))
    )
    expect(html).toMatch(/^<main>.+<\/main>$/s)
  })

  it("renders a ready page as it is", () => {
    const html = renderToStaticMarkup(createElement(FreshOnReturn, null, createElement("p", null, "ready")))
    expect(html).toContain("<p>ready</p>")
  })
})
