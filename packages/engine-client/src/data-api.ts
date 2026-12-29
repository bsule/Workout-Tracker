import {EngineClient,type Receipt} from './index'
import type {SyncEngine,UploadSnapshot} from './sync-client'
export interface ImportRequest {
  command_id:string;generation:number;revision:number
  format:'json'|'csv';text:string;replace:boolean;now:string;today:string
}
export interface DataTransport {
  importFile(request:ImportRequest):Promise<Receipt>
  replaceSnapshot(bytes:Uint8Array,generation:number,revision:number,etag:string|null,now:string):Promise<Receipt>
  prepareUpload(now:string):Promise<UploadSnapshot>
  acknowledgePush(generation:number,revision:number,expectedEtag:string|null,etag:string,now:string):Promise<void>
  snapshotBytes(now:string):Promise<Uint8Array>
  backupBytes(slot:string):Promise<Uint8Array|null>
  saveRestorePoint(now:string):Promise<void>
  restorePoints():Promise<Record<string,unknown>>
  syncState():Promise<Record<string,unknown>>
  parseAiPlan(raw:string):Promise<unknown>
  exportJson(username:string,now:string):Promise<string>
  exportFitnotes(skeleton:Uint8Array,now:string):Promise<Uint8Array>
}
/** Bulk operations participate in the same session queue and revision cache as
 * set edits. Hosts keep file pickers, sharing, HTTP, and credentials. */
export class EngineDataApi implements SyncEngine {
  private sequence=0
  /** generation:revision of the last restore point this session saved. */
  private lastRestorePoint:string|null=null
  private restorePointsInFlight=new Map<string,Promise<void>>()
  constructor(private client:EngineClient,private data:DataTransport,private prefix:string,private clock=()=>new Date()){}
  importFile(format:'json'|'csv',text:string,replace:boolean,commandId?:string){
    const at=this.clock()
    const now=at.toISOString(),today=[at.getFullYear(),String(at.getMonth()+1).padStart(2,'0'),String(at.getDate()).padStart(2,'0')].join('-')
    return this.client.commit(version=>this.data.importFile({command_id:commandId??`${this.prefix}:import:${++this.sequence}`,...version,format,text,replace,now,today}))
  }
  replaceSnapshot(bytes:Uint8Array,generation:number,revision:number,etag:string|null,now:string){
    return this.client.commit(version=>{
      if(version.generation!==generation||version.revision!==revision)throw new Error('Local data changed; preview the snapshot again before replacing.')
      return this.data.replaceSnapshot(bytes,generation,revision,etag,now)
    })
  }
  /** The committed version once every accepted write has landed. */
  currentVersion(){return this.client.effect(version=>Promise.resolve(version))}
  /** `savedAt` is the copy the user agreed to. A save moves the copies along,
   * so the slot may hold another one by now. */
  async restore(slot:string,generation:number,revision:number,savedAt?:string){
    return this.client.commit(async version=>{
      if(version.generation!==generation||version.revision!==revision)throw new Error('Local data changed; review the restore point again.')
      const bytes=await this.data.backupBytes(slot)
      if(!bytes)throw new Error('Restore point no longer exists.')
      if(savedAt!==undefined){
        // Read after the bytes: a save landing in between is then refused too.
        const point=(await this.data.restorePoints())[slot] as {savedAt?:unknown}|undefined
        if(point?.savedAt!==savedAt)throw new Error('The restore points just changed. Check the list and try again.')
      }
      return this.data.replaceSnapshot(bytes,generation,revision,null,this.clock().toISOString())
    })
  }
  // Captures read a copy of the committed data, so they wait for earlier
  // writes but never make a later set save wait behind their compression.
  prepareUpload(now:string){return this.client.observe(()=>this.data.prepareUpload(now))}
  syncState(){return this.client.effect(()=>this.data.syncState())}
  acknowledgePush(generation:number,revision:number,expectedEtag:string|null,etag:string,now:string){return this.client.effect(()=>this.data.acknowledgePush(generation,revision,expectedEtag,etag,now))}
  /** Skipped when nothing was committed since this session's last one. */
  saveRestorePoint(){
    return this.client.observe(async version=>{
      const key=`${version.generation}:${version.revision}`
      if(this.lastRestorePoint===key)return
      const pending=this.restorePointsInFlight.get(key)
      if(pending)return pending
      const save=this.data.saveRestorePoint(this.clock().toISOString())
      this.restorePointsInFlight.set(key,save)
      try{
        await save
        this.lastRestorePoint=key
      }finally{
        this.restorePointsInFlight.delete(key)
      }
    })
  }
  restorePoints(){return this.client.observe(()=>this.data.restorePoints())}
  exportJson(username:string){return this.client.observe(()=>this.data.exportJson(username,this.clock().toISOString()))}
  exportFitnotes(skeleton:Uint8Array){return this.client.observe(()=>this.data.exportFitnotes(skeleton,this.clock().toISOString()))}
}
