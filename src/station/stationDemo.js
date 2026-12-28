// Development only (open /station/?demo): made-up counts to check the layout. Never shipped as real data.
import {summarize} from './stationStats.js';

const HOUR=3600e3;
function series(trackId,platform,start,perHour,hours,step=1){
 const now=Date.now()-Date.now()%HOUR;
 const rows=[];
 for(let h=hours;h>=0;h-=step)rows.push({track_id:trackId,platform,count:Math.round(start-perHour*h),counted_at:new Date(now-h*HOUR).toISOString()});
 return rows;
}
export function demoFocus(){
 const focus=[
  {track_id:'dsp-custom-mtp7hqj9',platform:'youtube',target:1000000,position:0},
  {track_id:'dsp-custom-mtp7hqj9',platform:'spotify',target:2000000,position:0},
  {track_id:'dsp-1',platform:'youtube',target:3000000,position:1},
  {track_id:'dsp-2',platform:'youtube',target:1000000,position:2},
 ];
 const counts=[
  ...series('dsp-custom-mtp7hqj9','youtube',742310,760,190),
  ...series('dsp-custom-mtp7hqj9','spotify',1204880,1300,192,24),
  ...series('dsp-1','youtube',2481002,410,190),
  ...series('dsp-2','youtube',1032540,95,190),
 ];
 return summarize(focus,counts);
}
