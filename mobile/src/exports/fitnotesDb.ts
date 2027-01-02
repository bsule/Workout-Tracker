/** FitNotes database export. The Rust engine builds the file. */
import { Asset } from "expo-asset"
import * as FileSystem from "expo-file-system/legacy"
import { timestampedFitnotesDbName } from "@lift/core/export"
import type { EngineDataApi } from "@lift/engine-client/data-api"

// Module ID resolved by Metro. The .fitnotesdb extension is whitelisted in
// metro.config.js so this returns an asset reference, not a JS module.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const SKELETON_ASSET = require("../../assets/fitnotes_skeleton.fitnotesdb")

async function loadSkeletonBytes(): Promise<Uint8Array> {
  const asset = Asset.fromModule(SKELETON_ASSET)
  if (!asset.localUri) await asset.downloadAsync()
  const uri = asset.localUri ?? asset.uri
  const b64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  })
  return base64ToBytes(b64)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = globalThis.atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ""
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + CHUNK, bytes.length))
    )
  }
  return globalThis.btoa(bin)
}

/**
 * Build the .fitnotesdb bytes from the engine,
 * write them to the cache directory, and return the local file URI for the caller to share.
 */
export async function writeFitnotesDbToCache(
  dataApi: EngineDataApi
): Promise<{
  uri: string
  filename: string
}> {
  const skeletonBytes = await loadSkeletonBytes()
  const bytes = await dataApi.exportFitnotes(skeletonBytes)

  const filename = timestampedFitnotesDbName()
  const uri = (FileSystem.cacheDirectory ?? "") + filename
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  })
  return { uri, filename }
}
