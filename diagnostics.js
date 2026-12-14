const statuses=new Set(["ack","nack","timeout","cancelled","denied","busy","legacy","unsupported","ack-drain-timeout","clock-invalid","clock-unconfirmed","habitual-disabled","invalid-replacement","commit-unverified","empty","error"]);
const stages=new Set(["probe","clock","permission","begin","chunk","commit","habitual-readback"]);
export class LocalDiagnostics {
  constructor(){this.enabled=false;this.events=[];this.sequence=0;}
  enable(value){this.enabled=value===true;this.events=[];this.sequence=0;}
  record(kind,result={}){
    if(!this.enabled||!["burst","packet","retry"].includes(kind))return;
    const event={sequence:++this.sequence,kind,status:statuses.has(result.status)?result.status:"other"};
    if(stages.has(result.stage))event.stage=result.stage;
    for(const k of ["done","total","rttMs"])if(Number.isInteger(result[k])&&result[k]>=0&&result[k]<=180000)event[k]=result[k];
    this.events.push(event);if(this.events.length>128)this.events.shift();
  }
  snapshot(){return {schema:"clioplay-diagnostics-v1",source:"link",events:this.events.map(e=>({...e}))};}
}
