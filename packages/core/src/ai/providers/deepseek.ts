import { createChatCompletionsProvider } from "./openai"

export const deepseekProvider = createChatCompletionsProvider({
  id: "deepseek",
  label: "DeepSeek",
  url: "https://api.deepseek.com/chat/completions",
  model: "deepseek-chat",
})
