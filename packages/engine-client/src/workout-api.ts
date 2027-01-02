/** App-facing asynchronous API. All workout decisions execute in Rust. */
import type {Command} from './generated/commands'
import type {Query} from './generated/Query'
import type {Workout,WorkoutSet,Exercise,UserSettings,Category,Gym} from '@lift/core'
import {EngineClient} from './index'
export class WorkoutApi {
  private sequence=0
  constructor(readonly client:EngineClient,private prefix:string,private clock=()=>new Date()){}
  private command<T>(command:Command):Promise<T>{
    const now=this.clock();const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
    return this.client.execute<T>(`${this.prefix}:${++this.sequence}`,command,now.toISOString(),today).then(r=>r.result)
  }
  query<T>(query:Query):Promise<T>{return this.client.query<T>(query)}
  updateSettings(patch:Partial<UserSettings>){return this.command<UserSettings>({op:'update_settings',patch:{...patch}})}
  listExercises(params?:{category?:Category;q?:string;sort?:'name'|'last_performed'}){
    const today=this.clock();const date=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-')
    return this.query<Exercise[]>({kind:'exercises',q:params?.q??null,category:params?.category??null,sort:params?.sort??'name',today:date})
  }
  createExercise(input:{name:string;category:Category;kind?:string}){return this.command<Exercise>({op:'create_exercise',...input,kind:input.kind??null})}
  patchExercise(id:number,patch:{name?:string;category?:Category}){return this.command<Exercise|null>({op:'patch_exercise',id,patch})}
  async deleteExercise(id:number){await this.command({op:'delete_exercise',id})}
  getWorkoutByDate(date:string){return this.query<Workout|null>({kind:'workout_by_date',date})}
  /** Patch a workout and read nothing back: subscribed screens refresh from
   * the commit, and a read-back threw when the workout was deleted meanwhile. */
  async updateWorkout(id:number,patch:Partial<Pick<Workout,'notes'|'started_at'|'finished_at'|'gym'|'status'>>):Promise<void>{await this.command({op:'patch_workout',id,patch})}
  startPlannedWorkout(id:number){const now=this.clock().toISOString();return this.updateWorkout(id,{status:'active',started_at:now})}
  async deleteWorkout(id:number){await this.command({op:'delete_workout',id})}
  async removeExerciseFromWorkout(_workoutId:number,weId:number){await this.command({op:'remove_exercise',we_id:weId})}
  // Commands return the mutated row; query refresh supplies any historical
  // record flag changes to subscribed views.
  addSet(weId:number,input:{weight?:number|null;reps?:number|null;distance_m?:number|null;time_seconds?:number|null;note?:string;created_at?:string}){return this.command<WorkoutSet>({op:'add_set',we_id:weId,input})}
  addPlannedSet(weId:number,input:{weight?:number|null;reps?:number|null;distance_m?:number|null;time_seconds?:number|null;note?:string}){return this.command<WorkoutSet>({op:'add_set',we_id:weId,input:{...input,is_planned:true}})}
  logSet(date:string,exerciseId:number,input:{weight?:number|null;reps?:number|null;note?:string;created_at?:string}){return this.command<{workout_id:number;we_id:number;set_id:number;set:WorkoutSet}>({op:'log_set',date,exercise_id:exerciseId,input})}
  updateSet(setId:number,patch:{weight?:number;reps?:number;note?:string;created_at?:string}){return this.command<WorkoutSet>({op:'update_set',set_id:setId,patch})}
  logPlannedSet(setId:number,patch:{weight?:number;reps?:number;note?:string;created_at?:string}){return this.command<WorkoutSet>({op:'log_planned_set',set_id:setId,patch})}
  async deleteSet(id:number){await this.deleteSets([id])}
  async deleteSets(ids:number[]){await this.command({op:'delete_sets',ids})}
  setDayNote(date:string,text:string){return this.command<void>({op:'set_day_note',date,text})}
  setExerciseNote(weId:number,text:string){return this.command<void>({op:'set_exercise_note',we_id:weId,text})}
  listGyms(){return this.query<Gym[]>({kind:'gyms'})}
  createGym(name:string){return this.command<Gym>({op:'create_gym',name})}
  renameGym(id:number,name:string){return this.command<Gym|null>({op:'rename_gym',id,name})}
  async deleteGym(id:number){await this.command({op:'delete_gym',id})}
  recomputePrs(){return this.command<{recomputed:number}>({op:'recompute_prs'})}
  predictPr(exerciseId:number,weId:number,weight:number,reps:number,queued:readonly {weight:number;reps:number}[]=[]){
    return this.query<{isPr:boolean;isPosPr:boolean;position:number}>({
      kind:'predict_pr',
      exercise_id:exerciseId,
      we_id:weId,
      weight,
      reps,
      queued:Array.from(queued),
    })
  }
  counts(){return this.query<{workouts:number;sets:number;exercises:number}>({kind:'counts'})}
}
