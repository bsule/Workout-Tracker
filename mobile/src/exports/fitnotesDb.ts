/** Native SQLite/ZIP export in development and release builds. Expo Go keeps
 * the legacy exporter until its custom native module can be loaded. */
import { nativeExports } from "../../modules/lift-engine"
import { Asset } from "expo-asset"
import * as FileSystem from "expo-file-system/legacy"
import {
  buildFitnotesDb,
  timestampedFitnotesDbName,
  type SqlJsModule,
} from "@lift/core/export"
import type { Snapshot } from "@lift/core/store/schema"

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

import type { EngineDataApi } from "@lift/engine-client/data-api"

/**
 * Build the .fitnotesdb bytes for the given snapshot or engine data API,
 * write them to the cache directory, and return the local file URI for the caller to share.
 */
export async function writeFitnotesDbToCache(
  snap?: Snapshot,
  dataApi?: EngineDataApi
): Promise<{
  uri: string
  filename: string
}> {
  const skeletonBytes = await loadSkeletonBytes()
  const bytes = dataApi
    ? await dataApi.exportFitnotes(skeletonBytes)
    : nativeExports.available && snap
    ? await nativeExports.fitnotes(snap, skeletonBytes)
    : await (async () => {
        if (!snap) throw new Error("Snapshot required for legacy export")
        const initSqlJs = require("sql.js/dist/sql-asm.js") as (cfg?: unknown) => Promise<SqlJsModule>
        return buildFitnotesDb(snap, { skeletonBytes, SQL: await initSqlJs() })
      })()

  const filename = timestampedFitnotesDbName()
  const uri = (FileSystem.cacheDirectory ?? "") + filename
  await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  })
  return { uri, filename }
}
