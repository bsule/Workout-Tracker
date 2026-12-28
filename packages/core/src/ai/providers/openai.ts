import type { AIProvider, GenerateOpts } from "../types"

/** A provider for an OpenAI-style chat completions endpoint. */
export function createChatCompletionsProvider({ id, label, url, model }: {
  id: AIProvider["id"]
  label: string
  url: string
  model: string
}): AIProvider {
  return {
    id,
    async generate({ systemPrompt, userPrompt, apiKey }: GenerateOpts): Promise<string> {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      })
      if (!res.ok) {
        const text = await res.text()
        throw new Error(`${label} ${res.status}: ${text.slice(0, 400)}`)
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[]
      }
      const content = json.choices?.[0]?.message?.content
      if (!content) throw new Error(`${label} returned no content`)
      return content
    },
  }
}

export const openaiProvider = createChatCompletionsProvider({
  id: "openai",
  label: "OpenAI",
  url: "https://api.openai.com/v1/chat/completions",
  model: "gpt-4o-mini",
})
