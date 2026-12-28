import {SnapshotHttp,SyncConflict,type RemoteSnapshot,type SyncQuota} from './snapshot-http'
export interface UploadSnapshot {bytes:Uint8Array;generation:number;revision:number;etag:string|null;deviceId:string}
/** What this device last uploaded (the sync clock keeps it). */
export interface UploadMarker {etag:string;stamp:string;digest:string}
/** The gzip trailer (CRC-32 and length of the JSON) and the compressed length.
 * Not proof on its own: `unchanged` also needs the engine to report no edit. */
function fingerprint(bytes:Uint8Array):string{
  return bytes.length+':'+Array.from(bytes.subarray(-8),b=>b.toString(16).padStart(2,'0')).join('')
}
export interface SyncEngine {
  syncState?():Promise<Record<string,unknown>>
  prepareUpload(now:string):Promise<UploadSnapshot>
  acknowledgePush(generation:number,revision:number,expectedEtag:string|null,etag:string,now:string):Promise<void>
  replaceSnapshot(bytes:Uint8Array,generation:number,revision:number,etag:string,now:string):Promise<unknown>
}
/** Captures account credentials in SnapshotHttp at session creation. Late HTTP
 * responses cannot write through an engine that has been closed or replaced. */
export class EngineSync {
  private active=true
  private abort=new AbortController()
  private running:Promise<{quota:SyncQuota|null;uploaded?:UploadMarker}>|null=null
  constructor(private engine:SyncEngine,readonly http:SnapshotHttp,private now=()=>new Date().toISOString()){}
  get closed(){return !this.active}
  preview():Promise<RemoteSnapshot|null>{
    if(!this.active)return Promise.reject(new Error('Sync session closed.'))
    return this.http.preview(this.abort.signal).then(result=>{this.check();return result})
  }
  quota():Promise<SyncQuota>{
    if(!this.active)return Promise.reject(new Error('Sync session closed.'))
    return this.http.quota(this.abort.signal).then(result=>{this.check();return result})
  }
  /** The cloud's current ETag (null: empty), downloading the copy only when
   * HEAD does not answer. */
  async remoteEtag():Promise<string|null>{
    this.check()
    const head=await this.http.head(this.abort.signal);this.check()
    return head===undefined?(await this.preview())?.etag??null:head
  }
  /** True only when nothing was committed since the last upload, the data
   * still encodes to the same bytes (a repair or an app update changes them
   * without a commit) and the cloud still holds that version. Anything
   * unknown is false, which uploads as before. */
  async unchanged(marker:UploadMarker):Promise<boolean>{
    const clean=async()=>{
      const state=await this.engine.syncState?.()
      return this.active&&state?.dirty===false&&state.etag===marker.etag
    }
    try{
      if(!await clean())return false
      const source=await this.engine.prepareUpload(marker.stamp)
      if(fingerprint(source.bytes)!==marker.digest)return false
      if(await this.http.head(this.abort.signal)!==marker.etag)return false
      // Asked again: an edit made during the HEAD is not in the cloud.
      return await clean()
    }catch{return false}
  }
  /** `overwriteEtag` replaces the If-Match precondition (null: the cloud is
   * empty) when the user chose to overwrite a newer cloud copy. */
  push(overwriteEtag?:string|null):Promise<{quota:SyncQuota|null;uploaded?:UploadMarker}>{
    if(!this.active)return Promise.reject(new Error('Sync session closed.'))
    if(this.running){
      if(overwriteEtag===undefined)return this.running
      // An overwrite while a normal push runs. If that push lands, the cloud
      // already holds this device's data; if the cloud refused it, run the
      // overwrite. Any other failure (offline, quota) would fail again.
      return this.running.catch(error=>error instanceof SyncConflict?this.push(overwriteEtag):Promise.reject(error))
    }
    const run=(async()=>{
      const stamp=this.now()
      const source=await this.engine.prepareUpload(stamp);this.check()
      const expected=overwriteEtag===undefined?source.etag:overwriteEtag
      const result=await this.http.push(source.bytes,expected,source.deviceId,this.abort.signal);this.check()
      // Overwrite uses a refreshed remote precondition but local adoption still
      // checks the ETag that was current when the source was captured.
      await this.engine.acknowledgePush(source.generation,source.revision,source.etag,result.etag,this.now())
      return {quota:result.quota,uploaded:{etag:result.etag,stamp,digest:fingerprint(source.bytes)}}
    })()
    this.running=run.finally(()=>{this.running=null});return this.running
  }
  async applyRemote(remote:RemoteSnapshot,generation:number,revision:number):Promise<void>{
    this.check()
    if(this.running)throw new Error('Wait for the current upload before replacing data.')
    await this.engine.replaceSnapshot(remote.bytes,generation,revision,remote.etag,this.now());this.check()
  }
  close(){this.active=false;this.abort.abort()}
  private check(){if(!this.active)throw new Error('Sync session closed.')}
}
