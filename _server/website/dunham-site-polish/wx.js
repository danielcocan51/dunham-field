/* Forecast from the U.S. National Weather Service (api.weather.gov), shaped the way the page's own script reads it. */
(function(){
var LIM=12000,mem={},HR=36e5,num=function(v){return typeof v==="number"&&isFinite(v)?v:null},F=function(c){return c==null?null:c*9/5+32};
function get(u,tries){return dspFetch(u,LIM).then(function(r){if(r.ok)return r.json();var e=new Error("HTTP "+r.status);e.s=r.status;throw e}).catch(function(e){
  if(tries&&!(e.s>=400&&e.s<429))return new Promise(function(k){setTimeout(k,1200)}).then(function(){return get(u,tries-1)});throw e})}
function within(p,ms){return new Promise(function(k){var t=setTimeout(function(){k(null)},ms);p.then(function(v){clearTimeout(t);k(v)},function(){clearTimeout(t);k(null)})})}
function span(v){var a=String(v).split("/"),m=/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(a[1]||"")||[];var s=Date.parse(a[0]);return[s,s+((+m[1]||0)*24+(+m[2]||0)+(+m[3]||0)/60)*HR]}
function layer(g,k){return((g&&g.properties&&g.properties[k]&&g.properties[k].values)||[]).map(function(x){var s=span(x.validTime);return[s[0],s[1],num(x.value)]}).filter(function(x){return x[2]!==null&&isFinite(x[0])})}
var at=function(l,t){for(var i=0;i<l.length;i++)if(l[i][0]<=t&&t<l[i][1])return l[i][2];return null};
// Words and picture for a sky description from the Weather Service.
function sky(s,pop,short,night){var q=String(s||"").toLowerCase(),t=null,i;
  if(/ then /.test(q)){var h=q.split(" then "),rain=short&&(pop===null||pop>=25);if(rain)q=wet(h[0])?h[0]:h[1];else q=!short||!(wet(h[0])||/fog|frost/.test(h[0]))?h[0]:h[1]}
  if(wet(q)&&(pop===null||pop>=(short?25:15))){i=/thunder|t-storm/.test(q)?"storm":/snow|flurr|blizzard|sleet|wintry|ice/.test(q)&&!/^(slight )?chance rain|^rain/.test(q)?"snow":"rain";
    t=i==="storm"?"Thunderstorms":i==="snow"?(/shower/.test(q)?"Snow showers":"Snow"):/freezing/.test(q)?"Freezing rain":/drizzle/.test(q)?"Drizzle":/shower/.test(q)?"Rain showers":"Rain";
    if(!short&&/chance|isolated|scattered/.test(q))t="Chance of "+t.toLowerCase();return{t:t,i:i}}
  if(/fog|mist/.test(q))return{t:"Fog",i:"fog"};if(/smoke/.test(q))return{t:"Smoke",i:"fog"};if(/haze/.test(q))return{t:"Haze",i:"fog"};if(/dust|sand/.test(q))return{t:"Blowing dust",i:"fog"};
  if(/mostly cloudy/.test(q))return{t:"Mostly cloudy",i:"cloud"};if(/partly (sunny|cloudy|clear)/.test(q))return{t:/sunny/.test(q)?"Partly sunny":"Partly cloudy",i:night?"cloud":"partly"};
  if(/mostly (sunny|clear)/.test(q))return{t:/sunny/.test(q)?"Mostly sunny":"Mostly clear",i:/sunny/.test(q)?"sun":"moon"};if(/sunny|hot/.test(q))return{t:"Sunny",i:"sun"};if(/clear|cold|frost/.test(q))return{t:"Clear",i:"moon"};
  if(/wind|breezy|blustery/.test(q))return{t:"Windy",i:"wind"};return{t:"Cloudy",i:"cloud"}}
function wet(q){return/rain|shower|thunder|t-storm|drizzle|snow|flurr|blizzard|sleet|wintry|\bice\b|freezing/.test(q)}
function feels(t,w,h){if(t<=50&&w>3){var p=Math.pow(w,.16);return 35.74+.6215*t-35.75*p+.4275*t*p}
  if(t>=80&&h>=40)return-42.379+2.04901523*t+10.14333127*h-.22475541*t*h-.00683783*t*t-.05481717*h*h+.00122874*t*t*h+.00085282*t*h*h-.00000199*t*t*h*h;return t}
var pop=function(p){return p.probabilityOfPrecipitation?num(p.probabilityOfPrecipitation.value)||0:0},mph=function(s){var m=String(s||"").match(/\d+/g);return m?Math.max.apply(null,m.map(Number)):0};
function slim(l){return l.map(function(p){return{startTime:p.startTime,temperature:p.temperatureUnit==="C"?F(p.temperature):p.temperature,isDaytime:p.isDaytime,probabilityOfPrecipitation:{value:pop(p)},windSpeed:p.windSpeed,rh:p.relativeHumidity?num(p.relativeHumidity.value):null,shortForecast:p.shortForecast}})}
// raw: {h: hourly periods, p: day and night periods, g: grid layers}. Worked out again on every read, so a saved copy still starts at the present hour.
function shape(raw,now){now=now||Date.now();var H=raw.h.filter(function(x){return Date.parse(x.startTime)+HR>now});if(!H.length)throw new Error("old");
  var c=H[0],off=c.startTime.slice(19),oh=/^([+-])(\d\d):(\d\d)$/.exec(off),ms=oh?(oh[1]==="-"?-1:1)*(+oh[2]+oh[3]/60)*HR:0,day=function(t){return new Date(t+ms).toISOString().slice(0,10)},G=raw.g||{},today=c.startTime.slice(0,10),D=[],i;
  for(i=0;i<7;i++)D.push(new Date(Date.parse(today+"T12:00:00Z")+i*24*HR).toISOString().slice(0,10));
  var by={};raw.p.forEach(function(p){if(Date.parse(p.startTime)+18*HR<now)return;var k=p.startTime.slice(0,10);if(!p.isDaytime&&+p.startTime.slice(11,13)<6)k=new Date(Date.parse(k+"T12:00:00Z")-24*HR).toISOString().slice(0,10);by[k]=by[k]||{};if(!by[k][p.isDaytime?"d":"n"])by[k][p.isDaytime?"d":"n"]=p});
  var temps=function(k){return H.filter(function(x){return x.startTime.slice(0,10)===k}).map(function(x){return x.temperature})};
  var pick=function(l,k,night){var v=null;l.forEach(function(x){if(day((x[0]+x[1])/2-(night?7*HR:0))===k&&(v===null||night))v=Math.round(F(x[2]))});return v};
  var sum=function(l,k){return l.reduce(function(a,x){return a+(day(x[0])===k?x[2]/25.4:0)},0)};
  var nohi=false,out={time:[],weather_code:[],temperature_2m_max:[],temperature_2m_min:[],precipitation_probability_max:[],precipitation_sum:[],snowfall_sum:[]};
  D.forEach(function(k,j){var b=by[k]||{},T=temps(k);if(!b.d&&!b.n&&!T.length)return;
    var hi=b.d?b.d.temperature:pick(G.hi||[],k),lo=b.n?b.n.temperature:pick(G.lo||[],k,1);if(hi===null&&T.length){hi=Math.max.apply(null,T);if(j===0&&b.n)nohi=true}if(lo===null&&T.length)lo=Math.min.apply(null,T);if(hi===null||lo===null)return;
    if(j===0){hi=Math.max(hi,c.temperature)}if(lo>hi)lo=hi;
    var pd=b.d?pop(b.d):0,pn=b.n?pop(b.n):0,s=b.d?sky(b.d.shortForecast,pd,1):b.n?sky(b.n.shortForecast,pn,1,1):sky(c.shortForecast,pop(c),1,!c.isDaytime),sn=b.n&&sky(b.n.shortForecast,pn,1,1);
    if(sn&&pn>=50&&pd<25&&/rain|snow|storm/.test(sn.i))s=sn;
    out.time.push(k);out.weather_code.push(s);out.temperature_2m_max.push(hi);out.temperature_2m_min.push(lo);out.precipitation_probability_max.push(Math.max(pd,pn));out.precipitation_sum.push(0);
    out.snowfall_sum.push(G.snow?sum(G.snow,k):s.i==="snow"?1:0)});
  if(!out.time.length)throw new Error("empty");out.nohi=nohi; // the day has passed and its high isn't known: the page shows only tonight's low
  var w=mph(c.windSpeed),rh=c.rh===null||c.rh===undefined?at(G.rh||[],now):c.rh,ap=F(at(G.app||[],now)),gu=at(G.gust||[],now);if(rh===null)rh=50;
  return{current:{time:c.startTime.slice(0,16),temperature_2m:c.temperature,apparent_temperature:ap===null?feels(c.temperature,w,rh):ap,relative_humidity_2m:rh,weather_code:sky(c.shortForecast,pop(c),0,!c.isDaytime),wind_speed_10m:w,wind_gusts_10m:gu===null?w:gu*.621371,is_day:c.isDaytime?1:0},
    hourly:{time:H.map(function(x){return x.startTime.slice(0,16)}),temperature_2m:H.map(function(x){return x.temperature}),weather_code:H.map(function(x){return sky(x.shortForecast,pop(x),0,!x.isDaytime)}),precipitation_probability:H.map(pop),is_day:H.map(function(x){return x.isDaytime?1:0})},daily:out}}
window.dspNws=function(l){var q=l.lat.toFixed(4)+","+l.lon.toFixed(4),k="dspNws:"+q,old=null;try{old=JSON.parse(sessionStorage.getItem(k))}catch(e){}
  if(old&&Date.now()-old.t<6e5)try{return Promise.resolve(shape(old.r))}catch(e){}
  if(mem[q])return mem[q];
  var job=get("https://api.weather.gov/points/"+q,1).then(function(p){p=p.properties;var g=get(p.forecastGridData,1);
    return Promise.all([get(p.forecastHourly,2),get(p.forecast,2)]).then(function(a){
      var L={app:"apparentTemperature",gust:"windGust",rh:"relativeHumidity",hi:"maxTemperature",lo:"minTemperature",snow:"snowfallAmount"},made=function(g){var G=null;
        if(g){G={};for(var n in L)G[n]=layer(g,L[n]).filter(function(x){return n!=="snow"||x[2]>0})}
        return{h:slim(a[0].properties.periods),p:slim(a[1].properties.periods),g:G}},keep=function(r){try{sessionStorage.setItem(k,JSON.stringify({t:Date.now(),r:r}))}catch(e){}return shape(r)};
      // The details (gusts, snow, the high of a day that has passed) can be slow: show the forecast without them, then once more when they arrive.
      return within(g,1200).then(function(v){if(v)return keep(made(v));var f=shape(made(null));f.late=g.then(function(v){return keep(made(v))});f.late.catch(function(){keep(made(null))});return f})})},
    function(e){if(e.s===404)window.dspUS=1;throw e});
  var all=Promise.race([job,new Promise(function(_,no){setTimeout(function(){no(new Error("time"))},20000)})]).catch(function(e){if(old&&Date.now()-old.t<108e5&&!window.dspUS)return shape(old.r);throw e});
  mem[q]=all;var done=function(){delete mem[q]};all.then(done,done);return all};
// City search: the same place lookup the ZIP codes use. A city with no state is looked for in California.
var ST="alabama al alaska ak arizona az arkansas ar california ca colorado co connecticut ct delaware de florida fl georgia ga hawaii hi idaho id illinois il indiana in iowa ia kansas ks kentucky ky louisiana la maine me maryland md massachusetts ma michigan mi minnesota mn mississippi ms missouri mo montana mt nebraska ne nevada nv new_hampshire nh new_jersey nj new_mexico nm new_york ny north_carolina nc north_dakota nd ohio oh oklahoma ok oregon or pennsylvania pa rhode_island ri south_carolina sc south_dakota sd tennessee tn texas tx utah ut vermont vt virginia va washington wa west_virginia wv wisconsin wi wyoming wy".split(" "),HERE={};
"corona 33.875 -117.566;moreno valley 33.937 -117.231;eastvale 33.952 -117.585;jurupa valley 33.997 -117.485;norco 33.931 -117.549;perris 33.783 -117.229;menifee 33.697 -117.185;murrieta 33.554 -117.214;temecula 33.494 -117.148;lake elsinore 33.668 -117.327;riverside 33.981 -117.375;ontario 34.063 -117.651;rancho cucamonga 34.106 -117.593;fontana 34.092 -117.435;rialto 34.106 -117.370;san bernardino 34.108 -117.290;redlands 34.056 -117.182;chino 34.012 -117.689;chino hills 33.989 -117.733;upland 34.098 -117.648;colton 34.074 -117.314;anaheim 33.835 -117.914;santa ana 33.746 -117.868;irvine 33.684 -117.826;orange 33.788 -117.853;fullerton 33.870 -117.924;garden grove 33.774 -117.941;huntington beach 33.660 -117.999;costa mesa 33.641 -117.919;tustin 33.746 -117.826;mission viejo 33.600 -117.672;yorba linda 33.889 -117.813;brea 33.917 -117.900;los angeles 34.052 -118.244;pasadena 34.148 -118.144;glendale 34.143 -118.255;long beach 33.770 -118.194;torrance 33.836 -118.341;pomona 34.055 -117.752;west covina 34.069 -117.939;downey 33.940 -118.133;hemet 33.748 -116.972;san jacinto 33.784 -116.959;beaumont 33.929 -116.977;wildomar 33.599 -117.280;canyon lake 33.685 -117.273;grand terrace 34.034 -117.313;loma linda 34.048 -117.261;highland 34.128 -117.209;laguna niguel 33.523 -117.708;lake forest 33.647 -117.689;newport beach 33.619 -117.929".split(";").forEach(function(x){var a=x.split(" "),o=a.pop(),l=a.pop();HERE[a.join(" ")]=[+l,+o]});
function split(v){v=v.toLowerCase().replace(/[.,]+/g," ").replace(/\s+/g," ").trim();for(var i=0;i<ST.length;i+=2)for(var k=0;k<2;k++){var n=ST[i+k].replace("_"," ");if(v.length>n.length+1&&v.slice(-n.length-1)===" "+n)return[v.slice(0,-n.length-1),ST[i+1]]}return[v,"ca"]}
window.dspCity=function(v){var q=split(v),h=q[1]==="ca"&&HERE[q[0]],cap=function(x){return x.replace(/(^|[\s-])[a-z]/g,function(m){return m.toUpperCase()})};
  if(h)return Promise.resolve({results:[{name:cap(q[0]),admin1:"CA",country_code:"US",latitude:h[0],longitude:h[1]}]});
  return get("https://api.zippopotam.us/us/"+q[1]+"/"+encodeURIComponent(q[0]),0).then(function(j){var l=j.places||[],mid=function(k){var a=l.map(function(p){return+p[k]}).filter(isFinite).sort(function(x,y){return x-y});return a[a.length>>1]},a=mid("latitude"),b=mid("longitude");if(!isFinite(a)||!isFinite(b))return{results:[]};
    return{results:[{name:cap(q[0]),admin1:q[1].toUpperCase(),country_code:"US",latitude:a,longitude:b}]}},function(e){if(e.s===404)return{results:[]};throw e})};
})();
