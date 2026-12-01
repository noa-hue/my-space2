const GC=NoaGoogleCalendar;
let googleCalendar={token:'',calendars:[],selected:[],events:[],date:'',loadedAt:0,loading:false,error:'',request:0};
let googleWriteToken='';
let businessCalendar={id:'',token:''};
const businessCalendarKey='noa-business-calendar-'+CFG.ownerUid;
function rememberedBusinessCalendar(){
 try{return localStorage.getItem(businessCalendarKey)||'';}catch{return '';}
}
function googleReadToken(calendarId){
 return calendarId&&businessCalendar.id===calendarId?businessCalendar.token:googleCalendar.token;
}
async function connectBusinessCalendar(){
 if(!cloud?.auth.currentUser||CFG.mode==='demo')throw Error('יש להתחבר למרחב לפני חיבור יומן עסקי.');
 if(!googleCalendar.token)throw Error('יש לחבר קודם את יומן Google האישי.');
 const owner=cloud.auth.currentUser;
 const authApi=cloud.authApi;
 const auth=cloud.calendarAuth();
 const provider=new authApi.GoogleAuthProvider();
 provider.addScope('https://www.googleapis.com/auth/calendar.events.readonly');
 provider.addScope('https://www.googleapis.com/auth/calendar.calendarlist.readonly');
 provider.setCustomParameters({prompt:'select_account'});
 let token,email;
 try{
  const result=await authApi.signInWithPopup(auth,provider);
  token=authApi.GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  email=result.user.email;
 }finally{
  if(auth.currentUser)await authApi.signOut(auth);
 }
 const expected=rememberedBusinessCalendar();
 if(!token||!email||email.toLowerCase()===owner.email?.toLowerCase()||
    expected&&email.toLowerCase()!==expected.toLowerCase())throw Error('יש לבחור את חשבון Google העסקי.');
 if(cloud.auth.currentUser!==owner)throw Error('החשבון במרחב השתנה. התחברי מחדש.');
 const previous=businessCalendar;
 businessCalendar={id:email,token};
 try{
  const calendar=await googleGet('users/me/calendarList/primary',{}, {calendarId:email});
  if(calendar.id?.toLowerCase()!==email.toLowerCase()||calendar.accessRole!=='owner')throw Error('לא נמצא יומן ראשי בבעלות החשבון העסקי.');
  if(businessCalendar.token!==token||cloud.auth.currentUser!==owner)return;
  googleCalendar.calendars=[...googleCalendar.calendars.filter(item=>item.id!==calendar.id),{...calendar,primary:false,summary:'עסקי · '+calendar.id}];
  const primary=googleCalendar.calendars.find(item=>item.primary);
  googleCalendar.selected=[...new Set([...googleCalendar.selected,...(primary?[primary.id]:[]),calendar.id])];
  try{localStorage.setItem(businessCalendarKey,calendar.id);}catch{}
  await refreshGoogleCalendar();
  await refreshClientMeetings();
 }catch(error){
  if(businessCalendar.token===token)businessCalendar=previous;
  throw error;
 }
}
function googleCalendarStatus(){return CFG.mode==='demo'?'זמין בגרסת הענן':googleCalendar.token?'מחובר · צפייה ביומן':'דרוש חיבור ליומן';}
function googlePanel(){const g=googleCalendar;return `<section class="panel section-space"><div class="panel-head"><h2>Google Calendar</h2>${badge(googleCalendarStatus(),g.token?'':'sand')}</div><p class="small muted">פגישות Google מוצגות לצד הזמנים ששמרת כאן. התכנון מתחשב באירועים שמסומנים כעסוקים, כולל אירועי יום שלם. בחירת היומנים נשמרת בדפדפן הזה.</p><div class="toolbar">${btn(g.token?'לחדש חיבור':'לחבר את יומן Google','gcal-connect','','primary')}${btn(businessCalendar.token?'לחדש חיבור ליומן העסקי':'לחבר יומן עסקי לקריאה','gcal-business')}${g.token?btn('רענון פגישות','gcal-refresh')+btn('ניתוק מהתצוגה','gcal-disconnect'):''}</div>${g.calendars.length?`<div class="toolbar">${g.calendars.map(c=>`<label class="checkline"><input type="checkbox" data-google-calendar="${e(c.id)}" ${g.selected.includes(c.id)?'checked':''}>${e(c.summary||c.id)}</label>`).join('')}</div>`:''}<p class="small muted" role="status">${e(g.loading?'טוענת פגישות…':g.error||(!g.token?'לא מחובר. התחברי כדי לכלול פגישות Google בתכנון.':g.date===calendarDay&&g.loadedAt?'עודכן ב־'+new Intl.DateTimeFormat('he-IL',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Jerusalem'}).format(new Date(g.loadedAt)):'ממתין לטעינת היום שנבחר.'))}</p></section>`;}
async function googleGet(path,params={},{body,write=false,calendarId=''}={}){
 const url=new URL('https://www.googleapis.com/calendar/v3/'+path);for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const connection=googleCalendar,token=write?googleWriteToken:googleReadToken(calendarId);
 if(!token)throw Error('יש לחדש את החיבור לחשבון היומן.');
 const res=await fetch(url,{headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},cache:'no-store',...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 if(res.ok)return res.json();
 if(res.status===401){
  if(businessCalendar.token===token)businessCalendar={...businessCalendar,token:''};
  if(googleWriteToken===token)googleWriteToken='';
  if(connection===googleCalendar&&connection.token===token)connection.token='';
  throw Error('החיבור ליומן פג. לחצי על חיבור מחדש.');
 }
 if(write&&res.status===403&&googleWriteToken===token)googleWriteToken='';
 const message=write?'Google לא הצליחה להוסיף את הפגישה.':res.status===403?'Google לא אישרה גישה ליומן. יש לאשר הרשאת צפייה ולוודא ששירות Google Calendar API פעיל בפרויקט.':'לא ניתן לטעון פגישות Google כרגע. נסי לרענן.';
 throw Object.assign(Error(message),{httpStatus:res.status});
}
async function googlePages(path,params,options){let items=[],pageToken='';for(let n=0;n<100;n++){const data=await googleGet(path,{...params,...(pageToken?{pageToken}:{})},options);items.push(...(data.items||[]));pageToken=data.nextPageToken;if(!pageToken)return items;}throw Error('היומן גדול מדי לטעינה מלאה. התכנון נעצר כדי שלא לדלג על פגישות.');}
async function requestGoogleCalendarToken(write=false){
 if(CFG.mode==='demo'||!cloud?.auth.currentUser)throw Error('חיבור Google זמין לאחר כניסה לגרסת הענן.');
 const provider=new cloud.authApi.GoogleAuthProvider();provider.addScope(write?'https://www.googleapis.com/auth/calendar.events.owned':'https://www.googleapis.com/auth/calendar.events.readonly');provider.addScope('https://www.googleapis.com/auth/calendar.calendarlist.readonly');provider.setCustomParameters({login_hint:cloud.auth.currentUser.email});
 const result=await cloud.authApi.reauthenticateWithPopup(cloud.auth.currentUser,provider);
 const credential=cloud.authApi.GoogleAuthProvider.credentialFromResult(result);if(!credential?.accessToken)throw Error('לא התקבלה הרשאת יומן. נסי שוב.');
 return credential.accessToken;
}
async function connectGoogleCalendar(){
 googleCalendar.token=await requestGoogleCalendarToken();googleCalendar.error='';
 try{googleCalendar.calendars=(await googlePages('users/me/calendarList',{maxResults:250})).filter(c=>['owner','writer','reader'].includes(c.accessRole)&&!c.deleted);if(businessCalendar.token)googleCalendar.calendars.push({id:businessCalendar.id,summary:'עסקי · '+businessCalendar.id});let saved;try{saved=JSON.parse(localStorage.getItem('noa-google-calendars-'+CFG.ownerUid)||'null');}catch{}googleCalendar.selected=Array.isArray(saved)?saved.filter(id=>googleCalendar.calendars.some(c=>c.id===id)):googleCalendar.calendars.filter(c=>c.primary).map(c=>c.id);googleCalendar.selected=[...new Set([...googleCalendar.selected,...(businessCalendar.token?[businessCalendar.id]:[])])];await refreshGoogleCalendar();restoreClientMeetingCalendar();}catch(err){googleCalendar.error=err.message;render();throw err;}
}
async function refreshGoogleCalendar(){
 const g=googleCalendar;if(!g.token&&!businessCalendar.token)return false;const request=++g.request,day=calendarDay,selected=[...g.selected];g.loading=true;g.error='';dayPlan=null;render();
 try{const lists=await Promise.all(selected.map(async id=>{const cal=g.calendars.find(c=>c.id===id);const events=await googlePages('calendars/'+encodeURIComponent(id)+'/events',{...GC.bounds(day),singleEvents:true,orderBy:'startTime',maxResults:2500,timeZone:'Asia/Jerusalem'},{calendarId:id});return events.map(ev=>GC.normalize(ev,cal,day)).filter(Boolean);}));if(googleCalendar!==g||g.request!==request||day!==calendarDay)return false;g.events=lists.flat();g.date=day;g.loadedAt=Date.now();return true;}catch(err){if(googleCalendar===g&&g.request===request){g.events=[];g.date='';g.loadedAt=0;g.error=err.message;}return false;}finally{if(googleCalendar===g&&g.request===request){g.loading=false;if(page==='calendar')render();}}
}
function disconnectGoogleCalendar(){businessCalendar={id:'',token:''}; businessMeetingSync=null;clientMeetingSync={calendarId:'',candidates:[],loading:false,checkedAt:0,error:''};googleCalendar={token:'',calendars:[],selected:[],events:[],date:'',loadedAt:0,loading:false,error:'',request:googleCalendar.request+1};googleWriteToken='';dayPlan=null;}
function googleDayEvents(){return googleCalendar.date===calendarDay?googleCalendar.events:[];}
function planningAppointments(){const google=displayedGoogleMeetings().filter(x=>x.busy);return [...savedDayAppointments(google),...google];}
async function ensureGoogleForPlanning(){const expectedDay=calendarDay;if(rememberedBusinessCalendar()&&(!businessCalendar.token||!googleCalendar.selected.includes(businessCalendar.id)))throw Error('לתכנון עם שני היומנים יש לחבר ולסמן גם את היומן העסקי.');if(!googleCalendar.token)throw Error('יש לחבר את יומן Google לפני תכנון היום, כדי להתחשב בפגישות שלך.');if(!await refreshGoogleCalendar())throw Error(googleCalendar.error||'טעינת היומן לא הושלמה. נסי לרענן.');if(calendarDay!==expectedDay)throw Error('היום השתנה במהלך הטעינה. יש להציע תכנון מחדש.');}
function scheduleGoogleLoad(){if(page==='calendar'&&googleCalendar.token&&!googleCalendar.loading&&(googleCalendar.date!==calendarDay||Date.now()-googleCalendar.loadedAt>60000)&&!googleCalendar.error)void refreshGoogleCalendar();}
document.addEventListener('change',async ev=>{const id=ev.target.dataset?.googleCalendar;if(!id)return;const g=googleCalendar;g.selected=ev.target.checked?[...new Set([...g.selected,id])]:g.selected.filter(x=>x!==id);try{localStorage.setItem('noa-google-calendars-'+CFG.ownerUid,JSON.stringify(g.selected));}catch{}await refreshGoogleCalendar();});
setInterval(()=>{if(!document.hidden&&page==='calendar'&&!modal.open&&!busy)scheduleGoogleLoad();},60000);
