import { requireOptionalNativeModule } from "expo-modules-core"
import type { WatchNative } from "../../src/watch/link"

interface NativeModule extends WatchNative {
  /** The watch sent an entry or asked for the state, or was just paired. */
  addListener(event: "onReceive", listener: (payload?: { alreadySaved?: boolean }) => void): { remove(): void }
}

// Null on Android, in Expo Go, and on an iOS build from before the watch app.
export default requireOptionalNativeModule<NativeModule>("WatchLinkModule")
