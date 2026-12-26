// Kommune-panelet placeres synligt i toppen af visningen, også når
// brugeren kommer fra den lange liste med alle postnumre.
function scrollToMunicipalityPanel(){
  const panel=document.getElementById('municipalityPanel');
  if(!panel || panel.hidden)return;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const top=panel.getBoundingClientRect().top+window.scrollY-16;
    window.scrollTo({top:Math.max(0,top),behavior:'smooth'});
  }));
}

// Bilgi kartındaki Region etiketine basınca belediyenin posta kodları listesine git.
document.addEventListener('click',ev=>{
  const regionEl=ev.target.closest('#region');
  if(!regionEl)return;
  const panel=document.getElementById('municipalityPanel');
  if(panel && !panel.hidden){
    scrollToMunicipalityPanel();
  } else {
    const link=document.getElementById('communePlacesLink');
    if(link)link.click();
  }
});

const themeMode=document.getElementById('themeMode');
const brandLogo=document.getElementById('brandLogo');

function applyTheme(mode){
  const resolved=mode==='dark'?'dark':'light';
  document.documentElement.dataset.theme=resolved;

  document.documentElement.dataset.themeMode=resolved;
  if(themeMode){
    themeMode.innerHTML=resolved==='dark'
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.2 15.1A8.5 8.5 0 0 1 8.9 3.8 8.7 8.7 0 1 0 20.2 15.1Z"/></svg>';
    themeMode.setAttribute('aria-label',resolved==='dark'?'Skift til lyst tema':'Skift til mørkt tema');
    themeMode.title=resolved==='dark'?'Skift til lyst tema':'Skift til mørkt tema';
  }
  const mapEl=document.getElementById('map');
  if(mapEl)mapEl.style.background=resolved==='dark'?'#83b4c6':'#c9e6f3';
  if(window.updateMapTheme)window.updateMapTheme(resolved);
}
// Bevar brugerens senest valgte tema ved genindlæsning.
let savedTheme='light';
try{
  const storedTheme=localStorage.getItem('pn-theme-mode');
  if(storedTheme==='dark'||storedTheme==='light')savedTheme=storedTheme;
}catch(e){}
applyTheme(savedTheme);
if(themeMode)themeMode.addEventListener('click',()=>{
  const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
  try{localStorage.setItem('pn-theme-mode',next);}catch(e){}
  applyTheme(next);
});

const places=await fetch('./data/places.json').then(r=>{if(!r.ok)throw new Error('Could not load places.json');return r.json();});
// Lokale postnummerbyer vises efter to bogstaver; online-opslag sker kun ved Søg.
const qInput=document.getElementById('q');
const suggestionBox=document.getElementById('suggestions');
// Lokaliteternes alternative søgeresultater skal vises direkte under søgefeltet.
// Bevar listPanel's oprindelige placering, så almindelige lister fortsat vises som før.
const smallPlaceListPanel=document.getElementById('listPanel');
const smallPlaceListHome=smallPlaceListPanel.parentNode;
const smallPlaceListAnchor=document.createComment('listPanel original position');
smallPlaceListHome.insertBefore(smallPlaceListAnchor,smallPlaceListPanel);
function restoreSmallPlaceListPanel(){
  if(smallPlaceListAnchor.parentNode){
    smallPlaceListAnchor.parentNode.insertBefore(smallPlaceListPanel,smallPlaceListAnchor.nextSibling);
  }
}
function showSmallPlaceListUnderSearch(){
  const searchPanel=document.querySelector('.search')?.closest('.panel');
  if(!searchPanel||!smallPlaceListPanel)return;
  // Resultatlisten skal stå som selvstændigt panel umiddelbart efter søgepanelet.
  // Brug den fælles forælder direkte, så den ikke bliver liggende ved sin oprindelige
  // placering under kortet på små skærme.
  const parent=searchPanel.parentNode;
  if(parent)parent.insertBefore(smallPlaceListPanel,searchPanel.nextSibling);
}
function normalizeCity(s){return String(s||'').toLocaleLowerCase('da').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/å/g,'a').trim();}
let suggestionTimer=null, suggestionToken=0, nominatimLastRequest=0;
const smallPlaceCache=new Map();
const NOMINATIM_CACHE_TTL=30*24*60*60*1000;
// Fjern udløbne Nominatim-cacheposter fra enheden, så 30-dagesfristen også håndhæves fysisk.
try{
  const now=Date.now();
  for(let i=localStorage.length-1;i>=0;i--){
    const key=localStorage.key(i);
    if(!key||!key.startsWith('pn-nominatim:'))continue;
    try{
      const item=JSON.parse(localStorage.getItem(key)||'null');
      if(!item||!Number.isFinite(item.savedAt)||now-item.savedAt>=NOMINATIM_CACHE_TTL)localStorage.removeItem(key);
    }catch(e){localStorage.removeItem(key);}
  }
}catch(e){}
function readNominatimCache(url){
  try{
    const item=JSON.parse(localStorage.getItem('pn-nominatim:'+url)||'null');
    if(item&&Date.now()-item.savedAt<NOMINATIM_CACHE_TTL)return item.data;
  }catch(e){}
  return null;
}
function writeNominatimCache(url,data){
  try{localStorage.setItem('pn-nominatim:'+url,JSON.stringify({savedAt:Date.now(),data}));}catch(e){}
}
async function nominatimFetch(url){
  const cached=readNominatimCache(url);
  if(cached!==null)return new Response(JSON.stringify(cached),{status:200,headers:{'Content-Type':'application/json'}});
  const wait=Math.max(0,1100-(Date.now()-nominatimLastRequest));
  if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
  nominatimLastRequest=Date.now();
  const response=await fetch(url,{headers:{Accept:'application/json'}});
  if(response.ok){
    const data=await response.clone().json();
    writeNominatimCache(url,data);
  }
  return response;
}
function addSuggestion(name, detail, kind, onPick){
  const button=document.createElement('button');button.type='button';button.className='suggestion '+kind;button.setAttribute('role','option');
  button.appendChild(document.createTextNode(name));
  if(detail){const small=document.createElement('small');small.textContent=detail;button.appendChild(small);}
  button.addEventListener('click',onPick);suggestionBox.appendChild(button);
}
function cachedSmallPlaceMatches(query){
  const found=new Map();
  for(const list of smallPlaceCache.values()){
    if(!Array.isArray(list))continue;
    list.forEach(p=>{
      const name=normalizeCity(p.smallPlaceName||'');
      if(name.startsWith(query))found.set(name+'|'+p.zip,p);
    });
  }
  return [...found.values()];
}
function updateSuggestions(){
  const raw=qInput.value.trim(), query=normalizeCity(raw), token=++suggestionToken;
  if(suggestionTimer)clearTimeout(suggestionTimer);
  suggestionBox.innerHTML='';
  suggestionBox.style.display='none';
  if(query.length<2 || /^\d+$/.test(raw)){suggestionBox.style.display='none';return;}
  const unique=new Map();
  places.forEach(p=>{if(normalizeCity(p.city).includes(query) && !unique.has(p.city))unique.set(p.city,p);});
  const matches=[...unique.values()].sort((a,b)=>a.city.localeCompare(b.city,'da')).slice(0,8);
  matches.forEach(p=>addSuggestion(p.city,'','postal-city',()=>{qInput.value=p.city;suggestionBox.style.display='none';search();}));
  const localNames=new Set(matches.map(p=>normalizeCity(p.city)));
  const shownSmall=new Set();
  function showSmallPlaces(list){
    let added=0;
    list.forEach(p=>{
      const name=normalizeCity(p.smallPlaceName||'');
      const key=name+'|'+p.zip;
      if(!name || added>=6 || shownSmall.has(key) || localNames.has(name))return;
      shownSmall.add(key);
      addSuggestion(p.smallPlaceName,p.zip+' '+p.city,'small-place',()=>{
        qInput.value=p.smallPlaceName;suggestionBox.style.display='none';
        smallPlaceCache.set(normalizeCity(p.smallPlaceName),[p]);search();
      });
      added++;
    });
  }
  // Vis kun officielle postbyer i autoforslagene.
  // Mindre lokaliteter fra Nominatim vises i søgeresultaterne, ikke som orange forslag.
  suggestionBox.style.display=suggestionBox.children.length?'block':'none';
}
qInput.addEventListener('input',updateSuggestions);
qInput.addEventListener('focus',updateSuggestions);
document.addEventListener('click',e=>{if(!e.target.closest('.search')&&!e.target.closest('#suggestions'))suggestionBox.style.display='none';});

// Kun Danmark vises. Kortfladen er vektorbaseret uden vej-/byfliser eller nabolande.
// Udsnittet omfatter Jylland, øerne og Bornholm.
const denmarkBounds=L.latLngBounds([54.45,7.75],[58.15,15.35]);
const mainlandBounds=L.latLngBounds([54.55,7.85],[57.85,12.85]);
const map=L.map('map',{scrollWheelZoom:false,maxBounds:mainlandBounds,maxBoundsViscosity:1,zoomControl:false}).fitBounds(mainlandBounds.pad(-0.055),{padding:[0,0],maxZoom:10});
let zoomAnchor=map.getCenter();
map.on('click',e=>{zoomAnchor=e.latlng;});
const anchoredZoom=L.control({position:'bottomright'});
anchoredZoom.onAdd=function(){const box=L.DomUtil.create('div','leaflet-control-zoom leaflet-bar kortdk-anchored-zoom');const plus=L.DomUtil.create('a','',box);plus.href='#';plus.setAttribute('role','button');plus.setAttribute('aria-label','Zoom ind omkring valgt punkt');plus.title='Zoom ind';plus.textContent='+';const minus=L.DomUtil.create('a','',box);minus.href='#';minus.setAttribute('role','button');minus.setAttribute('aria-label','Zoom ud omkring valgt punkt');minus.title='Zoom ud';minus.textContent='−';L.DomEvent.disableClickPropagation(box);L.DomEvent.on(plus,'click',e=>{L.DomEvent.preventDefault(e);map.setZoomAround(zoomAnchor,Math.min(map.getZoom()+1,map.getMaxZoom()));});L.DomEvent.on(minus,'click',e=>{L.DomEvent.preventDefault(e);map.setZoomAround(zoomAnchor,Math.max(map.getZoom()-1,map.getMinZoom()));});return box;};
anchoredZoom.addTo(map);map.getContainer().style.background='var(--map-water)';setTimeout(()=>map.invalidateSize(),150);
let selected=null;const markers=new Map();

// Kommunegrænserne bruges også til at farve den valgte region.
// Regionens kommuner udledes af postnummerdataene, som indeholder alle 98 kommuner.

/* Resmî Datafordeler GeoJSON verileri: tek dosya kullanımına gömülüdür. */
const municipalityGeoJSONData=await fetch('./data/municipalities.geojson').then(r=>{if(!r.ok)throw new Error('Could not load municipalities.geojson');return r.json();});
const regionGeoJSONData=await fetch('./data/regions.geojson').then(r=>{if(!r.ok)throw new Error('Could not load regions.geojson');return r.json();});
const postcodeGeoJSONData=await fetch('./data/postcodes.geojson').then(r=>{if(!r.ok)throw new Error('Could not load postcodes.geojson');return r.json();});

let regionLayer=null, municipalityLayer=null, postcodeLayer=null, mapInfoControl=null;
const normalizeAreaName=value=>String(value||'').toLocaleLowerCase('da').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').replace(/æ/g,'ae').replace(/ø/g,'o').replace(/å/g,'a')
  .replace(/\bkommune\b/g,'').replace(/[^a-z0-9]/g,'');
// GeoJSON and postcode datasets use a few different historical spellings.
function canonicalAreaName(value){
  const key=normalizeAreaName(value);
  const aliases={arhus:'aarhus',aalborg:'aalborg',alborg:'aalborg',laeso:'laeso',lyngbytaarbaek:'lyngbytarbaek',vesthimmerlands:'vesthimmerland'};
  return aliases[key]||key;
}
function sameAreaName(a,b){
  return !!a&&!!b&&canonicalAreaName(a)===canonicalAreaName(b);
}
function featureMunicipality(feature){
  const props=feature&&feature.properties||{};
  const candidates=[props.label_dk,props.municipality,props.kommune,props.name,props.navn,props.lau_1];
  const names=[...new Set(places.map(p=>p.kommune).filter(Boolean))];
  for(const candidate of candidates){
    if(!candidate)continue;
    const exact=names.find(n=>sameAreaName(n,candidate));
    if(exact)return exact;
  }
  // Some GeoJSON labels include a suffix or extra administrative text.
  const values=candidates.filter(v=>typeof v==='string'&&v.trim());
  for(const value of values){
    const hit=names.filter(n=>{
      const a=canonicalAreaName(n),b=canonicalAreaName(value);
      return a.length>=5&&(b.includes(a)||a.includes(b));
    }).sort((a,b)=>b.length-a.length)[0];
    if(hit)return hit;
  }
  return values[0]||'';
}
function regionForMunicipality(name){
  const match=places.find(p=>p.kommune&&sameAreaName(p.kommune,name)&&p.region);
  return match?match.region:'';
}
function representativePostcodeForMunicipality(name){
  const related=places.filter(p=>p.kommune&&sameAreaName(p.kommune,name));
  if(!related.length)return null;
  // Municipality seats that do not have the same name as the municipality.
  // Keep these explicit so map clicks never fall back to an unrelated first postcode.
  const municipalityCenterPostcodes={
    'ringkobingskjern':'6950'
  };
  const preferredZip=municipalityCenterPostcodes[canonicalAreaName(name)];
  if(preferredZip){
    const preferred=related.find(p=>String(p.zip)===preferredZip);
    if(preferred)return preferred;
  }
  // Prefer the main town whose city name matches the municipality (e.g. Viborg 8800).
  return related.find(p=>sameAreaName(p.city,name))||
    related.find(p=>canonicalAreaName(p.city).startsWith(canonicalAreaName(name)))||
    related.slice().sort((a,b)=>String(a.zip).localeCompare(String(b.zip)))[0];
}
const regionLayersByName=new Map(), municipalityLayersByName=new Map(), postcodeLayersByZip=new Map();
let styledRegionName='',styledMunicipalityName='',styledPostcodeZip='';
window.updateMapTheme=function(theme){
  const dark=theme==='dark';
  normalRegionStyle.fillColor=dark?'#d5e0e5':'#f8fafb';
  normalRegionStyle.color=dark?'#a9c2cf':'#ffffff';
  normalRegionStyle.opacity=dark?.95:.8;
  activeRegionStyle.fillColor=selected&&selected.region?regionColor(selected.region):'#258BFF';
  activeRegionStyle.color=activeRegionStyle.fillColor;
  normalMunicipalityStyle.color='#202020';
  selectedMunicipalityStyle.color='#171717';
  selectedMunicipalityStyle.fillColor=selected&&selected.region?regionColor(selected.region):'#d93649';
  selectedMunicipalityStyle.fillOpacity=.84;
  if(regionLayer)regionLayer.eachLayer(layer=>{
    const region=normalizeAreaName(layer.feature&&layer.feature.properties&&layer.feature.properties.name);
    layer.setStyle(region&&region===styledRegionName?activeRegionStyle:normalRegionStyle);
  });
  if(postcodeLayer)postcodeLayer.setStyle(feature=>String(feature&&feature.properties&&feature.properties.postnr||'')===String(selected&&selected.zip||'')
    ?{color:'#760d1c',weight:3.4,opacity:1,fillColor:'#a90f2b',fillOpacity:.78}
    :{color:'#52758b',weight:.55,opacity:.48,fillColor:'#ffffff',fillOpacity:0});
  if(municipalityLayer)municipalityLayer.eachLayer(layer=>{
    const name=featureMunicipality(layer.feature);
    layer.setStyle(canonicalAreaName(name)===styledMunicipalityName?selectedMunicipalityStyle:normalMunicipalityStyle);
  });
};
const normalMunicipalityStyle={color:'#202020',weight:1.7,opacity:1,fillColor:'#ffffff',fillOpacity:0};
const selectedMunicipalityStyle={color:'#101010',weight:3.0,opacity:1,fillColor:'#d93649',fillOpacity:.90};
const activeRegionStyle={color:'#c77b91',weight:1.35,opacity:1,fillColor:'#e9a9bd',fillOpacity:.58};
let normalRegionStyle={color:'#ffffff',weight:0.6,opacity:0.8,fillColor:'#f8fafb',fillOpacity:1};
function updateMapLayers(){
  const nextRegion=selected&&selected.region?normalizeAreaName(selected.region):'';
  const nextMunicipality=selected&&selected.kommune?canonicalAreaName(selected.kommune):'';
  // Regionfarven opdateres kun, når valget skifter til en anden region.
  if(nextRegion!==styledRegionName){
    (regionLayersByName.get(styledRegionName)||[]).forEach(layer=>layer.setStyle(normalRegionStyle));
    (regionLayersByName.get(nextRegion)||[]).forEach(layer=>{const c=regionColor(selected.region);layer.setStyle({color:c,weight:1.8,opacity:1,fillColor:c,fillOpacity:.34});});
    styledRegionName=nextRegion;
  }
  // Kommunehighlight opdateres kun på den gamle og den nye kommune.
  if(nextMunicipality!==styledMunicipalityName){
    const previous=municipalityLayersByName.get(styledMunicipalityName)||[];
    previous.forEach(layer=>layer.setStyle(normalMunicipalityStyle));
    const current=municipalityLayersByName.get(nextMunicipality)||[];
    current.forEach(layer=>{const c=regionColor(selected.region);layer.setStyle({color:'#111111',weight:3.0,opacity:1,fillColor:c,fillOpacity:.42});});
    styledMunicipalityName=nextMunicipality;
  }
  const nextZip=String(selected&&selected.zip||'');
  if(nextZip!==styledPostcodeZip){
    const normalOpacity=map.getZoom()>=8?.48:0;
    (postcodeLayersByZip.get(styledPostcodeZip)||[]).forEach(layer=>layer.setStyle({color:'#52758b',weight:.55,opacity:normalOpacity,fillColor:'#ffffff',fillOpacity:0}));
    (postcodeLayersByZip.get(nextZip)||[]).forEach(layer=>layer.setStyle({color:'#760d1c',weight:3.6,opacity:1,fillColor:'#a90f2b',fillOpacity:.24}));
    styledPostcodeZip=nextZip;
  }
}

function refreshMapThemeStyles(){
  const dark=document.documentElement.getAttribute('data-theme')==='dark';
  normalRegionStyle={
    color:dark?'#a9c2cf':'#ffffff',
    weight:dark?0.8:0.6,
    opacity:dark?0.95:0.8,
    fillColor:dark?'#d5e0e5':'#f8fafb',
    fillOpacity:1
  };

  // Repaint all region polygons on every theme change, including the selected region.
  if(regionLayersByName){
    regionLayersByName.forEach((layers,name)=>{
      const isActive=!!(selected&&selected.region&&normalizeAreaName(selected.region)===name);
      const c=isActive?regionColor(selected.region):null;
      layers.forEach(layer=>{
        layer.setStyle(isActive
          ? {color:c,weight:1.8,opacity:1,fillColor:c,fillOpacity:dark?0.48:0.34}
          : normalRegionStyle);
      });
    });
  }

  // Repaint the selected municipality too, without waiting for another search.
  if(municipalityLayersByName){
    municipalityLayersByName.forEach((layers,name)=>{
      const isActive=!!(selected&&selected.kommune&&canonicalAreaName(selected.kommune)===name);
      const c=selected&&selected.region?regionColor(selected.region):'#d93649';
      layers.forEach(layer=>layer.setStyle(isActive
        ? {color:'#111111',weight:3,opacity:1,fillColor:c,fillOpacity:dark?0.48:0.42}
        : normalMunicipalityStyle));
    });
  }

  // Keep the map container background in sync as well as the vector layers.
  const mapEl=document.getElementById('map');
  if(mapEl)mapEl.style.background=dark?'#83b4c6':'#c9e6f3';
}
new MutationObserver(()=>refreshMapThemeStyles()).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

function createMapInfoControl(){
  mapInfoControl=L.control({position:'topleft'});
  mapInfoControl.onAdd=function(){
    this._div=L.DomUtil.create('div','map-info-card');
    L.DomEvent.disableClickPropagation(this._div);
    // Haritadaki küçük bilgi kartı, yeni "Se flere byer i kommunen" bağlantısıyla
    // aynı işlemi yapar: Kommune altındaki diğer yerleşim yerlerine kaydırır.
    L.DomEvent.on(this._div,'click',()=>{
      const target=document.getElementById('municipalityPanel');
      if(target && !target.hidden){
        target.scrollIntoView({behavior:'smooth',block:'start'});
      } else {
        const link=document.getElementById('communePlacesLink');
        if(link) link.click();
      }
    });
    this.update(null);
    return this._div;
  };
  mapInfoControl.update=function(p){
    if(!this._div)return;
    this._div.replaceChildren();
    if(!p||(!p.city&&!p.zip)){this._div.style.display='none';return;}
    this._div.style.display='block';
    const region=L.DomUtil.create('div','map-info-region',this._div);
    region.textContent=p.region||'';
    region.style.background=regionColor(p.region||'');
    region.style.color='#ffffff';
    const city=L.DomUtil.create('div','map-info-city',this._div);
    if(p.zip){const zip=L.DomUtil.create('span','map-info-postcode',city);zip.textContent=p.zip;}
    const cityName=L.DomUtil.create('span','map-info-city-name',city);cityName.textContent=p.mapAreaName||p.city||'';
    const kommune=L.DomUtil.create('div','map-info-kommune',this._div);
    kommune.textContent=p.kommune?(p.kommune+' Kommune'):'';
    const copenhagenStreetGroup=new Set(['København K','København V','Frederiksberg C']).has(p.city);
    if(copenhagenStreetGroup && Array.isArray(p.streetNames)&&p.streetNames.length){
      const streetBox=L.DomUtil.create('div','map-info-streets',this._div);
      const heading=L.DomUtil.create('strong','',streetBox);
      heading.textContent=`Gader i området (${p.streetNames.length})`;
      const ul=L.DomUtil.create('ul','',streetBox);
      p.streetNames.forEach(name=>{const li=L.DomUtil.create('li','',ul);li.textContent=name;});
    }
  };
  mapInfoControl.addTo(map);
}
createMapInfoControl();
async function loadAdministrativeLayers(){
  try{
    // Veriler HTML dosyasının içinde; content:// üzerinden açılırken fetch gerekmez.
    const kommuneGeoJSON=municipalityGeoJSONData;
    const regionGeoJSON=regionGeoJSONData;
    const postcodeGeoJSON=postcodeGeoJSONData;
    const regionPane=map.createPane('regionPane');regionPane.style.zIndex=350;regionPane.style.pointerEvents='none';
    const kommunePane=map.createPane('kommunePane');kommunePane.style.zIndex=410;
    const postcodePane=map.createPane('postcodePane');postcodePane.style.zIndex=430;
    // Kommune seçimi ülke/kommune görünümünde; posta kodu seçimi yakınlaştırınca aktif.
    const updatePostcodeClickMode=()=>{postcodePane.style.pointerEvents=map.getZoom()>=8?'auto':'none';};
    updatePostcodeClickMode();
    map.on('zoomend',updatePostcodeClickMode);
    regionLayer=L.geoJSON(regionGeoJSON,{pane:'regionPane',interactive:false,style:()=>normalRegionStyle}).addTo(map);
    regionLayer.eachLayer(layer=>{
      const region=normalizeAreaName(layer.feature&&layer.feature.properties&&layer.feature.properties.name);
      if(!region)return;
      if(!regionLayersByName.has(region))regionLayersByName.set(region,[]);
      regionLayersByName.get(region).push(layer);
    });
    municipalityLayer=L.geoJSON(kommuneGeoJSON,{pane:'kommunePane',style:()=>normalMunicipalityStyle,
      onEachFeature:(feature,layer)=>{
        const name=featureMunicipality(feature);
        if(!name)return;
        const key=canonicalAreaName(name);
        if(!municipalityLayersByName.has(key))municipalityLayersByName.set(key,[]);
        municipalityLayersByName.get(key).push(layer);
        layer.on('click',e=>{
          const pageScrollY=window.scrollY;
          if(e&&e.originalEvent){L.DomEvent.preventDefault(e.originalEvent);L.DomEvent.stopPropagation(e.originalEvent);}
          const match=representativePostcodeForMunicipality(name);
          const clickedCenter=layer.getBounds&&layer.getBounds().getCenter();if(clickedCenter)zoomAnchor=clickedCenter;
          if(match){
            document.getElementById('q').value=match.zip;
            // Haritadan seçilen kommune için ilgili posta kodlarını arama alanının
            // altında, haritanın üstünde göster. Önceki sonuç listesini kapat.
            const listPanel=document.getElementById('listPanel');
            if(listPanel)listPanel.style.display='none';
            const rows=document.getElementById('rows');
            if(rows)rows.innerHTML='';
            const count=document.getElementById('count');
            if(count)count.textContent='';
            currentItems=[];
            allMode=false;
            if(typeof updateAllListControls==='function')updateAllListControls();
            const error=document.getElementById('error');
            if(error)error.hidden=true;
            // Kommune/şehir harita alanına dokunulduğunda sayfa sabit kalsın.
            // Üstteki bilgiye geçiş yalnızca küçük map-info/region penceresine tıklanınca olur.
            select(match,true,true,true,true);
            requestAnimationFrame(()=>window.scrollTo({top:pageScrollY,left:0,behavior:'instant'}));
          }
        });
      }
    }).addTo(map);
    postcodeLayer=L.geoJSON(postcodeGeoJSON,{pane:'postcodePane',interactive:true,
      style:feature=>{
        const isSelected=String(feature&&feature.properties&&feature.properties.postnr||'')===String(selected&&selected.zip||'');
        const detailed=map.getZoom()>=8;
        if(!detailed&&!isSelected)return {color:'#52758b',weight:.55,opacity:0,fillOpacity:0};
        return isSelected
          ?{color:'#b42332',weight:2.2,opacity:1,fillColor:'#d93649',fillOpacity:.16}
          :{color:'#52758b',weight:.55,opacity:.48,fillOpacity:0};
      },
      onEachFeature:(feature,layer)=>{
        const zipKey=String(feature&&feature.properties&&feature.properties.postnr||'');
        if(zipKey){if(!postcodeLayersByZip.has(zipKey))postcodeLayersByZip.set(zipKey,[]);postcodeLayersByZip.get(zipKey).push(layer);}
        layer.on('click',e=>{
          const pageScrollY=window.scrollY;
          if(e && e.originalEvent){L.DomEvent.preventDefault(e.originalEvent);L.DomEvent.stopPropagation(e.originalEvent);}
          if(layer.bringToFront)layer.bringToFront();
          const clickedCenter=layer.getBounds&&layer.getBounds().getCenter();if(clickedCenter)zoomAnchor=clickedCenter;
          // Yakınlaştırılmış haritada küçük posta kodu alanına dokununca
          // aynı posta koduna ait mevcut uygulama kaydını seç.
          const zip=String(feature&&feature.properties&&feature.properties.postnr||'');
          if(!zip)return;
          const baseMatch=places.find(p=>String(p.zip)===zip);
          if(!baseMatch)return;
          // Valget følger det præcise postnummerområde; select() finder polygonens centrum.
          const match={...baseMatch,
            mapAreaName:feature.properties.mapAreaName||baseMatch.city||zip,
            streetNames:Array.isArray(feature.properties.streetNames)?feature.properties.streetNames:[]
          };
          const q=document.getElementById('q');
          if(q)q.value=match.city||zip;
          const listPanel=document.getElementById('listPanel');
          if(listPanel)listPanel.style.display='none';
          const rows=document.getElementById('rows');
          if(rows)rows.innerHTML='';
          const count=document.getElementById('count');
          if(count)count.textContent='';
          currentItems=[];
          allMode=false;
          if(typeof updateAllListControls==='function')updateAllListControls();
          const error=document.getElementById('error');
          if(error)error.hidden=true;
          select(match,true,true,true,true);
          requestAnimationFrame(()=>window.scrollTo({top:pageScrollY,left:0,behavior:'instant'}));
        });
      }
    }).addTo(map);
    map.on('zoomend',()=>{if(postcodeLayer)postcodeLayer.setStyle(feature=>{
      const isSelected=String(feature&&feature.properties&&feature.properties.postnr||'')===String(selected&&selected.zip||'');
      const detailed=map.getZoom()>=8;
      if(!detailed&&!isSelected)return {color:'#52758b',weight:.55,opacity:0,fillOpacity:0};
      return isSelected?{color:'#b42332',weight:2.2,opacity:1,fillColor:'#d93649',fillOpacity:.16}:{color:'#52758b',weight:.55,opacity:.48,fillOpacity:0};
    });});
    updateMapLayers();
    window.updateMapTheme(document.documentElement.dataset.theme||'light');
  }catch(error){console.warn('Kommune- og regionslag kunne ikke indlæses:',error);}
}
loadAdministrativeLayers();
const markerIcon=L.divIcon({className:'kortdk-location-marker',html:'<span class="kortdk-location-marker__halo"><span class="kortdk-location-marker__dot"></span></span>',iconSize:[28,28],iconAnchor:[14,14]});
let searchToken=0, currentItems=[], allMode=false, allSortMode='number';
function focusBornholmIfNeeded(p){const isBornholm=String(p.zip||'').startsWith('37')||/bornholm/i.test(p.kommune||'');if(isBornholm){map.setMaxBounds(denmarkBounds);}else{map.setMaxBounds(mainlandBounds);}}
function postcodePolygonCenter(zip){
  if(!postcodeLayer)return null;
  const layer=(postcodeLayersByZip.get(String(zip||''))||[])[0];
  if(!layer)return null;
  const feature=layer.feature;
  const bounds=layer.getBounds();
  if(!bounds||!bounds.isValid())return null;
  const c=bounds.getCenter();
  return {lat:c.lat,lon:c.lng,
    mapAreaName:feature&&feature.properties&&feature.properties.mapAreaName||'',
    streetNames:Array.isArray(feature&&feature.properties&&feature.properties.streetNames)?feature.properties.streetNames:[]};
}

function updateMapMarker(p,preserveMapView=false){
  // Önceki işaretçiyi tamamen kaldır; tek bir güncel kırmızı nokta kalsın.
  markers.forEach(m=>{if(map.hasLayer(m))map.removeLayer(m);});
  markers.clear();
  if(!Number.isFinite(Number(p.lat))||!Number.isFinite(Number(p.lon)))return;
  const point=L.latLng(Number(p.lat),Number(p.lon));
  zoomAnchor=point;
  const isBornholm=String(p.zip||'').startsWith('37')||/bornholm/i.test(p.kommune||'');
  focusBornholmIfNeeded(p);
  const marker=L.marker(point,{icon:markerIcon}).addTo(map);
  markers.set(String(p.zip||'selected'),marker);
  // Yeni arama farklı ve uzaktaki bir şehirse, eski yakınlaştırma seviyesinde
  // yalnızca panInside bazen maxBounds nedeniyle Odense'de kalabiliyor.
  // Merkez'i doğrudan yeni posta koduna taşı, zoom seviyesini koru.
  const targetZoom=map.getZoom();
  // Bornholm seçiminde haritayı adaya otomatik merkezleme; mevcut Danimarka görünümünü koru.
  if(!preserveMapView && !isBornholm){map.stop();map.setView(point,targetZoom,{animate:false});}
}
async function locatePlace(p){
  if(Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) &&
     p.lat!==null && p.lon!==null){
    updateMapMarker(p);return true;
  }
  // Bu posta kodları Nominatim'de bazen sonuç vermediği için şehir/sokak
  // seviyesinde yedek arama yapılır. Her cevap yalnızca hâlâ seçiliyse uygulanır.
  const zip=String(p.zip||'');
  const streetEntry=(copenhagenStreetLists[p.city]||[]).find(x=>String(x.zip)===zip);
  const queries=[];
  if(streetEntry && streetEntry.street && streetEntry.street!=='Postboks' && !streetEntry.range){
    queries.push(`${streetEntry.street}, ${p.city}, Denmark`);
  }
  queries.push(`${zip}, ${p.city}, Denmark`);
  if(p.city)queries.push(`${p.city}, Denmark`);
  if(p.smallPlaceName)queries.unshift(`${p.smallPlaceName}, ${p.city}, Denmark`);

  for(const q of [...new Set(queries)]){
    try{
      const url=`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=1&countrycodes=dk`;
      const response=await nominatimFetch(url);
      if(!response.ok)continue;
      const results=await response.json();
      if(selected!==p)return false;
      if(results.length){
        const lat=Number(results[0].lat),lon=Number(results[0].lon);
        if(Number.isFinite(lat)&&Number.isFinite(lon)){
          p.lat=lat;p.lon=lon;updateMapMarker(p);return true;
        }
      }
    }catch(e){console.warn('Kunne ikke finde kortplacering:',e);}
  }

  // Geocoding servisi cevap vermezse bilinen yer merkezlerine güvenli geri dönüş.
  if(selected!==p)return false;
  const fallback={
    'København K':[55.6810,12.5710],
    'København V':[55.6705,12.5550],
    'Frederiksberg C':[55.6790,12.5340],
    'København C':[55.6761,12.5683],
    'Valby':[55.6580,12.5160],
    'Høje Taastrup':[55.6500,12.3000]
  };
  const coords=fallback[p.city];
  if(coords){
    p.lat=coords[0];p.lon=coords[1];updateMapMarker(p);return true;
  }
  return false;
}
function renderMunicipality(p,forceShow=false){
  const panel=document.getElementById('municipalityPanel');
  const name=String(p.kommune||'').trim();
  const isCopenhagen=/^københavn$/i.test(name) || /^kobenhavn$/i.test(name);
  const isFrederiksberg=/^frederiksberg$/i.test(name);
  if(!forceShow && (isCopenhagen || isFrederiksberg)){
    panel.hidden=true;panel.style.display='none';return;
  }
  if(!name){panel.hidden=true;panel.style.display='none';return;}

  const rows=document.getElementById('municipalityRows');
  rows.innerHTML='';
  document.getElementById('municipalityTitle').textContent=(isCopenhagen?'København':name)+' Kommune';
  document.getElementById('municipalityNote').textContent='Nedenfor kan du se kommunens postnumre og tilhørende byområder.';

  const appendDistrictGroup=(city, entries)=>{
    entries=(entries||[]).filter(Boolean);
    if(!entries.length)return;
    const numbers=entries.map(e=>Number(String(e.zip).match(/\d{4}/)?.[0])).filter(Number.isFinite);
    if(!numbers.length)return;
    const first=String(Math.min(...numbers)).padStart(4,'0');
    const last=String(Math.max(...numbers)).padStart(4,'0');

    const group=document.createElement('div');group.className='range-group';
    const header=document.createElement('button');header.type='button';
    header.className='item range-toggle';header.setAttribute('aria-expanded','false');
    const label=document.createElement('span');
    const zip=document.createElement('b');zip.textContent=first+'–'+last;
    const cityLabel=document.createElement('span');cityLabel.className='city-name';cityLabel.textContent=' '+city;
    label.append(zip,cityLabel);
    const arrow=document.createElement('span');arrow.className='range-arrow';arrow.textContent='▼';
    header.append(label,arrow);

    const details=document.createElement('div');details.className='range-details';
    entries.forEach(entry=>{
      const button=document.createElement('button');button.type='button';button.className='item';
      const line=document.createElement('span');
      const code=document.createElement('b');code.textContent=entry.zip;
      line.append(code,document.createTextNode(' '+entry.street));
      if(entry.company){const company=document.createElement('small');company.textContent=entry.company;line.appendChild(company);}
      button.appendChild(line);
      const firstZip=String(entry.zip).match(/\d{4}/)?.[0];
      const found=firstZip?places.find(x=>x.zip===firstZip && x.city===city):null;
      if(found){
        button.classList.toggle('selected',found.zip===p.zip);
        button.addEventListener('click',()=>{document.getElementById('q').value=found.zip;select(found,true);requestAnimationFrame(()=>document.getElementById('map').closest('.panel').scrollIntoView({behavior:'smooth',block:'start'}));});
      }else{
        button.disabled=true;
        button.title='Dette opslag har ikke et selvstændigt postnummer i postnummerlisten.';
      }
      details.appendChild(button);
    });
    const toggle=()=>{const open=details.classList.toggle('open');header.setAttribute('aria-expanded',open?'true':'false');};
    header.addEventListener('click',toggle);
    group.append(header,details);rows.appendChild(group);
  };

  if(forceShow && isCopenhagen){
    // København Kommune viser præcis de to københavnske postdistrikter.
    // Frederiksberg C hører til sin egen kommune og vises ikke her.
    ['København K','København V'].forEach(city=>appendDistrictGroup(city,copenhagenStreetLists[city]));
  }else if(forceShow && isFrederiksberg){
    // Ved klik på Frederiksberg Kommune vises både hovedbyen Frederiksberg
    // (postnummer 2000) og det særskilte postdistrikt Frederiksberg C.
    const frederiksbergMain=places.find(x=>x.zip==='2000' && /^frederiksberg$/i.test(x.city));
    if(frederiksbergMain){
      const mainButton=document.createElement('button');
      mainButton.type='button';
      mainButton.className='item'+(p.zip===frederiksbergMain.zip?' selected':'');
      const mainLabel=document.createElement('span');
      const mainZip=document.createElement('b');mainZip.textContent=frederiksbergMain.zip;
      const mainCity=document.createElement('span');mainCity.className='city-name';mainCity.textContent=' Frederiksberg';
      mainLabel.append(mainZip,mainCity);mainButton.appendChild(mainLabel);
      mainButton.addEventListener('click',()=>{document.getElementById('q').value=frederiksbergMain.zip;select(frederiksbergMain,true);});
      rows.appendChild(mainButton);
    }
    appendDistrictGroup('Frederiksberg C',copenhagenStreetLists['Frederiksberg C']);
  }else{
    const related=places.filter(x=>x.kommune && x.kommune.toLocaleLowerCase('da')===name.toLocaleLowerCase('da')).sort((a,b)=>a.zip.localeCompare(b.zip));
    if(related.length<2){panel.hidden=true;panel.style.display='none';return;}
    related.forEach(x=>{
      const button=document.createElement('button');button.type='button';button.className='item'+(x.zip===p.zip?' selected':'');
      const label=document.createElement('span');
      const zip=document.createElement('b');zip.textContent=x.zip;
      const city=document.createElement('span');city.className='city-name';city.textContent=x.city;
      label.append(zip,city);button.appendChild(label);
      button.addEventListener('click',()=>{document.getElementById('q').value=x.zip;select(x,true);});
      rows.appendChild(button);
    });
  }
  panel.hidden=false;panel.style.display='block';
}
function updateAllListSelection(p){
  const rows=document.getElementById('rows');
  if(!rows)return;
  const selectedZip=String(p&&p.zip||'');
  rows.querySelectorAll('button.item').forEach(button=>{
    const zip=button.querySelector('b')?.textContent?.trim()||'';
    button.classList.toggle('selected',zip===selectedZip);
  });
}
function select(p,keepMunicipalityList=false,suppressAutoScroll=false,suppressStreetList=false,preserveMapView=false,suppressSmallPlaceNote=false){
  const resultStreetPanel=document.getElementById('resultStreetPanel');

  const polygonCenter=postcodePolygonCenter(p.zip);
  if(polygonCenter){p={...p,lat:polygonCenter.lat,lon:polygonCenter.lon,mapAreaName:polygonCenter.mapAreaName||p.mapAreaName,streetNames:polygonCenter.streetNames||p.streetNames};}
  selected=p;
  updateMapLayers();
  if(mapInfoControl)mapInfoControl.update(p);
  if(resultStreetPanel){
    resultStreetPanel.replaceChildren();
    const compactGroup=new Set(['København K','København V','Frederiksberg C']).has(p.city);
    const streetNames=compactGroup && Array.isArray(p.streetNames) ? [...new Set(p.streetNames.filter(Boolean))] : [];
    if(compactGroup && streetNames.length){
      const heading=document.createElement('strong');
      heading.textContent=`Gader i området (${streetNames.length})`;
      const ul=document.createElement('ul');
      streetNames.forEach(name=>{const li=document.createElement('li');li.textContent=name;ul.appendChild(li);});
      resultStreetPanel.append(heading,ul);
      resultStreetPanel.style.display='block';
      resultStreetPanel.closest('.result-layout')?.classList.add('has-streets');
    }else{
      resultStreetPanel.style.display='none';
      resultStreetPanel.closest('.result-layout')?.classList.remove('has-streets');
    }
  }
  const streetMatch=(copenhagenStreetLists[p.city]||[]).find(x=>x.zip===p.zip);
  // Kommune-panelet haritanın altındaki sabit bölümde her seçimde güncellenir.
  // Arama, harita tıklaması ve tüm liste seçimi aynı görünür yerleşimi kullanır.
  renderMunicipality(p,true);
  document.getElementById('postcode').textContent=p.zip;
  const communeLink=document.getElementById('communePlacesLink');
  if(communeLink){communeLink.setAttribute('aria-disabled', 'false'); communeLink.onclick=(ev)=>{ev.preventDefault(); scrollToMunicipalityPanel();};}

  document.getElementById('city').textContent=streetMatch?`${p.city} (${streetMatch.street})`:p.city;
  const compactStreetCity=new Set(['København K','København V','Frederiksberg C']).has(p.city);
  const kommuneLine=document.getElementById('kommuneLine');
  const resultSide=document.getElementById('resultSide');
  const resultMain=document.querySelector('.result-main');
  const smallNote=document.getElementById('smallPlaceNote');
  // Alle søgeresultater bruger samme højre informationskolonne.
  // Region øverst, Kommune nedenunder; gadelisten fyldes kun for København-grupperne.
  kommuneLine.textContent=p.kommune?(p.kommune+' Kommune'):'';
  kommuneLine.style.display=kommuneLine.textContent?'block':'none';
  const regionEl=document.getElementById('region');
  regionEl.textContent=p.region||'';
  regionEl.style.color='#fff';
  regionEl.style.backgroundColor=regionColor(p.region);
  regionEl.style.display=regionEl.textContent?'block':'none';
  regionEl.style.width='fit-content';
  regionEl.style.padding='5px 10px';
  regionEl.style.borderRadius='7px';
  regionEl.style.fontWeight='800';
  regionEl.style.lineHeight='1.25';
  const note=document.getElementById('smallPlaceNote');
  if(p.smallPlaceName && !suppressSmallPlaceNote){
    note.textContent=p.smallPlaceName+' har ikke sit eget postnummer. Områdets postnummer er: '+p.zip+' '+p.city+'.';
    note.style.display='block';
  }else{note.textContent='';note.style.display='none';}
  document.getElementById('result').style.display='block';
  document.getElementById('error').hidden=true;
  document.getElementById('q').value=p.smallPlaceName||p.zip;
  document.getElementById('resultSide').style.display='block';
  document.getElementById('result').querySelector('.result-layout').classList.toggle('has-streets',compactStreetCity);
  if(compactStreetCity && !allMode && !suppressStreetList){
    renderStreetSearch([p.city]);
    document.getElementById('listHint').textContent=p.city+' – gader og lokalområder med postnumre.';
  }else if(allMode){
    // Undgå at genopbygge alle 1.193 rækker, hver gang brugeren vælger et postnummer.
    updateAllListSelection(p);
  }else{
    renderRows(currentItems.length?currentItems:[p]);
  }
  // Ved valg direkte på kortet skal sidens scrollposition bevares.
  // Almindelige søgninger beholder den eksisterende automatiske rulning.
  if(!suppressAutoScroll){
    requestAnimationFrame(()=>{
      const target=document.getElementById('result');
      target.scrollIntoView({behavior:'smooth',block:'start'});
      if(allMode)setTimeout(()=>map.invalidateSize(true),350);
    });
  }
  if(p.lat!==null&&p.lon!==null)updateMapMarker(p,preserveMapView);else locatePlace(p);
}
// Gade- og virksomhedsoplysninger for de tre områder er indlæst fra brugerens PDF (13 sider).
const copenhagenStreetLists={"København K":[{"zip":"1000","street":"Købmagergade 33","company":"Købmagergades Postkontor"},{"zip":"1001–1026","street":"Postboks","range":true},,,,,,,,,,,,,,{"zip":"1045","street":"Ufrankerede svarforsendelser"},{"zip":"1050","street":"Kongens Nytorv"},{"zip":"1051","street":"Nyhavn"},{"zip":"1052","street":"Herluf Trolles Gade"},{"zip":"1053","street":"Cort Adelers Gade"},{"zip":"1054","street":"Peder Skrams Gade"},{"zip":"1055","street":"Tordenskjoldsgade"},{"zip":"1055","street":"August Bournonvilles Passage"},{"zip":"1056","street":"Heibergsgade"},{"zip":"1057","street":"Holbergsgade"},{"zip":"1058","street":"Havnegade"},{"zip":"1059","street":"Niels Juels Gade"},{"zip":"1060","street":"Holmens Kanal"},{"zip":"1061","street":"Ved Stranden"},{"zip":"1062","street":"Boldhusgade"},{"zip":"1063","street":"Laksegade"},{"zip":"1064","street":"Asylgade"},{"zip":"1065","street":"Fortunstræde"},{"zip":"1066","street":"Admiralgade"},{"zip":"1067","street":"Nikolaj Plads"},{"zip":"1068","street":"Nikolajgade"},{"zip":"1069","street":"Bremerholm"},{"zip":"1070","street":"Vingårdstræde"},{"zip":"1071","street":"Dybensgade"},{"zip":"1072","street":"Lille Kirkestræde"},{"zip":"1073","street":"Store Kirkestræde"},{"zip":"1074","street":"Lille Kongensgade"},{"zip":"1092","street":"Holmens Kanal 2-12","company":"Danske Bank A/S"},{"zip":"1093","street":"Havnegade 5","company":"Danmarks Nationalbank"},{"zip":"1095","street":"Kongens Nytorv 13","company":"Magasin du Nord"},{"zip":"1098","street":"Esplanaden 50","company":"A.P. Møller"},{"zip":"1100","street":"Østergade"},{"zip":"1101","street":"Ny Østergade"},{"zip":"1102","street":"Pistolstræde"},{"zip":"1103","street":"Hovedvagtsgade"},{"zip":"1104","street":"Ny Adelgade"},{"zip":"1105","street":"Kristen Bernikows Gade"},{"zip":"1106","street":"Antonigade"},{"zip":"1107","street":"Grønnegade"},{"zip":"1110","street":"Store Regnegade"},{"zip":"1111","street":"Christian IX's Gade"},{"zip":"1112","street":"Pilestræde"},{"zip":"1113","street":"Silkegade"},{"zip":"1114","street":"Kronprinsensgade"},{"zip":"1115","street":"Klareboderne"},{"zip":"1116","street":"Møntergade"},{"zip":"1117","street":"Gammel Mønt"},{"zip":"1118","street":"Sværtegade"},{"zip":"1119","street":"Landemærket"},{"zip":"1120","street":"Vognmagergade"},{"zip":"1121","street":"Lønporten"},{"zip":"1122","street":"Sjæleboderne"},{"zip":"1123","street":"Gothersgade"},{"zip":"1124","street":"Åbenrå"},{"zip":"1125","street":"Suhmsgade"},{"zip":"1126","street":"Pustervig"},{"zip":"1127","street":"Hauser Plads"},{"zip":"1128","street":"Hausergade"},{"zip":"1129","street":"Sankt Gertruds Stræde"},{"zip":"1130","street":"Rosenborggade"},{"zip":"1131","street":"Tornebuskegade"},{"zip":"1140","street":"Møntergade 19","company":"Dagbladet Børsen"},{"zip":"1147","street":"Pilestræde 34","company":"Berlingske Tidende"},{"zip":"1148","street":"Vognmagergade 11","company":"Gutenberghus"},{"zip":"1150","street":"Købmagergade"},{"zip":"1151","street":"Valkendorfsgade"},{"zip":"1152","street":"Løvstræde"},{"zip":"1153","street":"Niels Hemmingsens Gade"},{"zip":"1154","street":"Gråbrødretorv"},{"zip":"1155","street":"Kejsergade"},{"zip":"1156","street":"Gråbrødrestræde"},{"zip":"1157","street":"Klosterstræde"},{"zip":"1158","street":"Skoubogade"},{"zip":"1159","street":"Skindergade"},{"zip":"1160","street":"Amagertorv"},{"zip":"1161","street":"Vimmelskaftet"},{"zip":"1162","street":"Jorcks Passage"},{"zip":"1163","street":"Klostergården"},{"zip":"1164","street":"Nygade"},{"zip":"1165","street":"Nørregade"},{"zip":"1166","street":"Dyrkøb"},{"zip":"1167","street":"Bispetorvet"},{"zip":"1168","street":"Frue Plads"},{"zip":"1169","street":"Store Kannikestræde"},{"zip":"1170","street":"Lille Kannikestræde"},{"zip":"1171","street":"Fiolstræde"},{"zip":"1172","street":"Krystalgade"},{"zip":"1173","street":"Peder Hvitfeldts Stræde"},{"zip":"1174","street":"Rosengården"},{"zip":"1175","street":"Kultorvet"},{"zip":"1200","street":"Højbro Plads"},{"zip":"1201","street":"Læderstræde"},{"zip":"1202","street":"Gammel Strand"},{"zip":"1203","street":"Nybrogade"},{"zip":"1204","street":"Magstræde"},{"zip":"1205","street":"Snaregade"},{"zip":"1206","street":"Naboløs"},{"zip":"1207","street":"Hyskenstræde"},{"zip":"1208","street":"Kompagnistræde"},{"zip":"1209","street":"Badstuestræde"},{"zip":"1210","street":"Knabrostræde"},{"zip":"1211","street":"Brolæggerstræde"},{"zip":"1212","street":"Vindebrogade"},{"zip":"1213","street":"Bertel Thorvaldsens Plads"},{"zip":"1214","street":"Søren Kierkegaards Plads"},{"zip":"1214","street":"Tøjhusgade"},{"zip":"1215","street":"Børsgade"},{"zip":"1216","street":"Slotsholmsgade"},{"zip":"1217","street":"Børsen"},{"zip":"1218","street":"Rigsdagsgården"},{"zip":"1218","street":"Proviantpassagen"},{"zip":"1218","street":"Prins Jørgens Gård"},{"zip":"1218","street":"Christiansborg Ridebane"},{"zip":"1218","street":"Christiansborg Slotsplads"},{"zip":"1218","street":"Christiansborg"},{"zip":"1219","street":"Christians Brygge ulige nr. + 2-22"},{"zip":"1220","street":"Frederiksholms Kanal"},{"zip":"1240","street":"Christiansborg","company":"Folketinget"},{"zip":"1250","street":"Sankt Annæ Plads"},{"zip":"1251","street":"Kvæsthusgade"},{"zip":"1252","street":"Kvæsthusbroen"},{"zip":"1253","street":"Toldbodgade"},{"zip":"1254","street":"Lille Strandstræde"},{"zip":"1255","street":"Store Strandstræde"},{"zip":"1256","street":"Amaliegade"},{"zip":"1257","street":"Amalienborg"},{"zip":"1258","street":"Larsens Plads"},{"zip":"1259","street":"Nordre Toldbod"},{"zip":"1259","street":"Trekroner"},{"zip":"1260","street":"Bredgade"},{"zip":"1261","street":"Palægade"},{"zip":"1263","street":"Churchillparken"},{"zip":"1263","street":"Esplanaden"},{"zip":"1264","street":"Store Kongensgade"},{"zip":"1265","street":"Frederiksgade"},{"zip":"1266","street":"Bornholmsgade"},{"zip":"1267","street":"Hammerensgade"},{"zip":"1268","street":"Jens Kofods Gade"},{"zip":"1270","street":"Grønningen"},{"zip":"1271","street":"Poul Ankers Gade"},{"zip":"1291","street":"Sankt Annæ Plads 26-28","company":"J. Lauritzen A/S"},{"zip":"1300","street":"Borgergade"},{"zip":"1301","street":"Landgreven"},{"zip":"1302","street":"Dronningens Tværgade"},{"zip":"1303","street":"Hindegade"},{"zip":"1304","street":"Adelgade"},{"zip":"1306","street":"Kronprinsessegade"},{"zip":"1307","street":"Sølvgade"},{"zip":"1307","street":"Georg Brandes Plads"},{"zip":"1308","street":"Klerkegade"},{"zip":"1309","street":"Rosengade"},{"zip":"1310","street":"Fredericiagade"},{"zip":"1311","street":"Olfert Fischers Gade"},{"zip":"1312","street":"Gammelvagt"},{"zip":"1313","street":"Sankt Pauls Gade"},{"zip":"1314","street":"Sankt Pauls Plads"},{"zip":"1315","street":"Rævegade"},{"zip":"1316","street":"Rigensgade"},{"zip":"1317","street":"Stokhusgade"},{"zip":"1318","street":"Krusemyntegade"},{"zip":"1319","street":"Gernersgade"},{"zip":"1320","street":"Haregade"},{"zip":"1321","street":"Tigergade"},{"zip":"1322","street":"Suensonsgade"},{"zip":"1323","street":"Hjertensfrydsgade"},{"zip":"1324","street":"Elsdyrsgade"},{"zip":"1325","street":"Delfingade"},{"zip":"1326","street":"Krokodillegade"},{"zip":"1327","street":"Vildandegade"},{"zip":"1328","street":"Svanegade"},{"zip":"1329","street":"Timiansgade"},{"zip":"1349","street":"Sølvgade 40","company":"DSB"},{"zip":"1350","street":"Øster Voldgade"},{"zip":"1352","street":"Rørholmsgade"},{"zip":"1353","street":"Øster Farimagsgade 1-19 + 2-2D"},{"zip":"1354","street":"Ole Suhrs Gade"},{"zip":"1355","street":"Gammeltoftsgade"},{"zip":"1356","street":"Bartholinsgade"},{"zip":"1357","street":"Øster Søgade 1 - 36"},{"zip":"1358","street":"Nørre Voldgade"},{"zip":"1359","street":"Ahlefeldtsgade"},{"zip":"1360","street":"Frederiksborggade"},{"zip":"1361","street":"Israels Plads"},{"zip":"1361","street":"Linnésgade"},{"zip":"1362","street":"Rømersgade"},{"zip":"1363","street":"Vendersgade"},{"zip":"1364","street":"Nørre Farimagsgade"},{"zip":"1365","street":"Schacksgade"},{"zip":"1366","street":"Nansensgade"},{"zip":"1367","street":"Kjeld Langes Gade"},{"zip":"1368","street":"Turesensgade"},{"zip":"1369","street":"Gyldenløvesgade Lige nr"},{"zip":"1370","street":"Nørre Søgade"},{"zip":"1371","street":"Søtorvet"},{"zip":"1400","street":"Torvegade"},{"zip":"1400","street":"Knippelsbro"},{"zip":"1401","street":"Strandgade"},{"zip":"1402","street":"Johan Semps Gade"},{"zip":"1402","street":"Asiatisk Plads"},{"zip":"1402","street":"David Balfours Gade"},{"zip":"1402","street":"Hammershøi Kaj"},{"zip":"1402","street":"Nicolai Eigtveds Gade"},{"zip":"1403","street":"Wilders Plads"},{"zip":"1404","street":"Krøyers Plads"},{"zip":"1405","street":"Grønlandske Handels Plads"},{"zip":"1406","street":"Christianshavns Kanal"},{"zip":"1407","street":"Bådsmandsstræde"},{"zip":"1408","street":"Wildersgade"},{"zip":"1409","street":"Knippelsbrogade"},{"zip":"1410","street":"Christianshavns Torv"},{"zip":"1411","street":"Langebrogade"},{"zip":"1411","street":"Applebys Plads"},{"zip":"1412","street":"Voldgården"},{"zip":"1413","street":"Ved Kanalen"},{"zip":"1414","street":"Overgaden neden Vandet"},{"zip":"1415","street":"Overgaden oven Vandet"},{"zip":"1416","street":"Sankt Annæ Gade"},{"zip":"1417","street":"Mikkel Vibes Gade"},{"zip":"1418","street":"Sofiegade"},{"zip":"1419","street":"Store Søndervoldstræde"},{"zip":"1420","street":"Dronningensgade"},{"zip":"1421","street":"Lille Søndervoldstræde"},{"zip":"1422","street":"Prinsessegade"},{"zip":"1423","street":"Amagergade"},{"zip":"1424","street":"Christianshavns Voldgade"},{"zip":"1425","street":"Ved Volden"},{"zip":"1426","street":"Voldboligerne"},{"zip":"1427","street":"Brobergsgade"},{"zip":"1428","street":"Andreas Bjørns Gade"},{"zip":"1429","street":"Burmeistersgade"},{"zip":"1430","street":"Bodenhoffs Plads"},{"zip":"1431","street":"Islands Plads"},{"zip":"1432","street":"William Wains Gade"},{"zip":"1432","street":"Margretheholmsvej"},{"zip":"1432","street":"Refshalevej"},{"zip":"1433","street":"Christiansholms Ø"},{"zip":"1433","street":"Quintus"},{"zip":"1433","street":"Flakfortet"},{"zip":"1433","street":"Lynetten"},{"zip":"1433","street":"Margretheholm"},{"zip":"1433","street":"Refshaleøen"},{"zip":"1433","street":"Middelgrundsfortet"},{"zip":"1434","street":"Danneskiold-Samsøes Allé"},{"zip":"1435","street":"Philip de Langes Allé"},{"zip":"1436","street":"Halvtolv"},{"zip":"1436","street":"Kuglegården"},{"zip":"1436","street":"Værftsbroen"},{"zip":"1436","street":"Trangravsvej"},{"zip":"1436","street":"Arsenalvej"},{"zip":"1436","street":"Kuglegårdsvej"},{"zip":"1436","street":"Søartillerivej"},{"zip":"1437","street":"Kanonbådsvej"},{"zip":"1437","street":"Masteskursvej"},{"zip":"1437","street":"Bohlendachvej"},{"zip":"1437","street":"Stibolts Kvarter"},{"zip":"1437","street":"Takkelloftsvej"},{"zip":"1437","street":"Theodor Christensens Plads"},{"zip":"1437","street":"Hohlenbergs Kvarter"},{"zip":"1437","street":"Krabbes Kvarter"},{"zip":"1437","street":"Eik Skaløes Plads"},{"zip":"1437","street":"Leo Mathisens Vej"},{"zip":"1437","street":"Schifters Kvarter"},{"zip":"1437","street":"Per Knutzons Vej"},{"zip":"1437","street":"Fabrikmestervej"},{"zip":"1437","street":"Galionsvej"},{"zip":"1438","street":"Judichærs Kvarter"},{"zip":"1438","street":"Benstrups Kvarter"},{"zip":"1438","street":"Dokøvej"},{"zip":"1438","street":"Judichærs Plads"},{"zip":"1438","street":"Ekvipagemestervej"},{"zip":"1438","street":"Orlogsværftvej"},{"zip":"1439","street":"Kongebrovej"},{"zip":"1439","street":"H.C. Sneedorffs Allé"},{"zip":"1439","street":"A.H. Vedels Plads"},{"zip":"1439","street":"Henrik Spans Vej"},{"zip":"1439","street":"Takkeladsvej"},{"zip":"1439","street":"Spanteloftvej"},{"zip":"1439","street":"Henrik Gerners Plads"},{"zip":"1439","street":"Krudtløbsvej"},{"zip":"1439","street":"Bradbænken"},{"zip":"1439","street":"Elefanten"},{"zip":"1439","street":"Eskadrevej"},{"zip":"1439","street":"P. Løvenørns Vej"},{"zip":"1440","street":"Blå Karamel"},{"zip":"1440","street":"Mælkevejen"},{"zip":"1440","street":"Sydområdet"},{"zip":"1440","street":"Psyak"},{"zip":"1440","street":"Løvehuset"},{"zip":"1440","street":"Tinghuset"},{"zip":"1440","street":"Fredens Ark"},{"zip":"1440","street":"Bjørnekloen"},{"zip":"1440","street":"Fabriksområdet"},{"zip":"1440","street":"Nordområdet"},{"zip":"1440","street":"Mælkebøtten"},{"zip":"1441","street":"Norddyssen"},{"zip":"1441","street":"Midtdyssen"},{"zip":"1441","street":"Syddyssen"},{"zip":"1448","street":"Asiatisk Plads 2","company":"Udenrigsministeriet"},{"zip":"1450","street":"Nytorv"},{"zip":"1451","street":"Larslejsstræde"},{"zip":"1452","street":"Teglgårdstræde"},{"zip":"1453","street":"Sankt Peders Stræde"},{"zip":"1454","street":"Larsbjørnsstræde"},{"zip":"1455","street":"Studiestræde 1-49 + 2-42"},{"zip":"1456","street":"Vestergade"},{"zip":"1457","street":"Gammeltorv"},{"zip":"1458","street":"Kattesundet"},{"zip":"1459","street":"Frederiksberggade"},{"zip":"1460","street":"Mikkel Bryggers Gade"},{"zip":"1461","street":"Slutterigade"},{"zip":"1462","street":"Lavendelstræde"},{"zip":"1463","street":"Farvergade"},{"zip":"1464","street":"Hestemøllestræde"},{"zip":"1465","street":"Gåsegade"},{"zip":"1466","street":"Rådhusstræde"},{"zip":"1467","street":"Vandkunsten"},{"zip":"1468","street":"Løngangstræde"},{"zip":"1470","street":"Stormgade 2-16"},{"zip":"1471","street":"Ny Vestergade"},{"zip":"1472","street":"Ny Kongensgade, til 17 + til 16"},{"zip":"1473","street":"Bryghusgade"}]};
const vEntries=[{"zip":"1500","street":"Bernstorffsgade 40","company":"Vesterbro Postkontor"},{"zip":"1501–1510","street":"Postboks","range":true},{"zip":"1532","street":"Kystvejen 26, 2770 Kastrup","company":"Internationalt Postcenter, returforsendelser + consignment"},{"zip":"1533","street":"Kystvejen 26, 2770 Kastrup","company":"Internationalt Postcenter"},{"zip":"1550","street":"Rådhuspladsen"},{"zip":"1550","street":"Bag Rådhuset"},{"zip":"1551","street":"Jarmers Plads"},{"zip":"1552","street":"Vester Voldgade"},{"zip":"1553","street":"Langebro"},{"zip":"1553","street":"H.C. Andersens Boulevard"},{"zip":"1554","street":"Studiestræde 51-69 + 46-54"},{"zip":"1555","street":"Stormgade Ulige nr + 18-20"},{"zip":"1556","street":"Dantes Plads"},{"zip":"1557","street":"Ny Kongensgade, fra 18 + fra 19"},{"zip":"1558","street":"Christiansborggade"},{"zip":"1559","street":"Christians Brygge 24 - 30"},{"zip":"1560","street":"Kalvebod Brygge"},{"zip":"1561","street":"Kalvebod Pladsvej"},{"zip":"1561","street":"Fisketorvet"},{"zip":"1562","street":"Hambrosgade"},{"zip":"1563","street":"Otto Mønsteds Plads"},{"zip":"1564","street":"Rysensteensgade"},{"zip":"1566","street":"Tietgensgade 37","company":"Post Danmark A/S"},{"zip":"1567","street":"Polititorvet"},{"zip":"1568","street":"Mitchellsgade"},{"zip":"1569","street":"Edvard Falcks Gade"},{"zip":"1570","street":"Københavns Hovedbanegård"},{"zip":"1570","street":"Banegårdspladsen"},{"zip":"1571","street":"Otto Mønsteds Gade"},{"zip":"1572","street":"Anker Heegaards Gade"},{"zip":"1573","street":"Puggaardsgade"},{"zip":"1574","street":"Niels Brocks Gade"},{"zip":"1575","street":"Ved Glyptoteket"},{"zip":"1576","street":"Stoltenbergsgade"},{"zip":"1577","street":"Bernstorffsgade"},{"zip":"1592","street":"Bernstorffsgade 17-19","company":"Københavns Socialdirektorat"},{"zip":"1599","street":"Rådhuspladsen 1","company":"Københavns Rådhus"},{"zip":"1600","street":"Gyldenløvesgade Ulige nr."},{"zip":"1601","street":"Vester Søgade"},{"zip":"1602","street":"Nyropsgade"},{"zip":"1603","street":"Dahlerupsgade"},{"zip":"1604","street":"Kampmannsgade"},{"zip":"1605","street":"Herholdtsgade"},{"zip":"1606","street":"Vester Farimagsgade"},{"zip":"1607","street":"Staunings Plads"},{"zip":"1608","street":"Jernbanegade"},{"zip":"1609","street":"Axeltorv"},{"zip":"1610","street":"Gammel Kongevej 1-51 + 2-10"},{"zip":"1611","street":"Hammerichsgade"},{"zip":"1612","street":"Ved Vesterport"},{"zip":"1613","street":"Meldahlsgade"},{"zip":"1614","street":"Trommesalen"},{"zip":"1615","street":"Sankt Jørgens Allé"},{"zip":"1616","street":"Stenosgade"},{"zip":"1617","street":"Bagerstræde"},{"zip":"1618","street":"Tullinsgade"},{"zip":"1619","street":"Værnedamsvej Lige nr."},{"zip":"1620","street":"Vesterbros Torv"},{"zip":"1620","street":"Vesterbrogade 1-151 + 2-150"},{"zip":"1621","street":"Frederiksberg Allé 1 - 13B"},{"zip":"1622","street":"Boyesgade Ulige nr"},{"zip":"1623","street":"Kingosgade 1-9 + 2-6"},{"zip":"1624","street":"Brorsonsgade"},{"zip":"1630","street":"Vesterbrogade 3","company":"Tivoli A/S"},{"zip":"1631","street":"Herman Triers Plads"},{"zip":"1632","street":"Julius Thomsens Gade Lige nr"},{"zip":"1633","street":"Kleinsgade"},{"zip":"1634","street":"Rosenørns Allé 2-18"},{"zip":"1635","street":"Åboulevard 1-13"},{"zip":"1640","street":"Dahlerupsgade 6","company":"Københavns Folkeregister"},{"zip":"1650","street":"Istedgade"},{"zip":"1651","street":"Reventlowsgade"},{"zip":"1652","street":"Colbjørnsensgade"},{"zip":"1653","street":"Helgolandsgade"},{"zip":"1654","street":"Abel Cathrines Gade"},{"zip":"1655","street":"Viktoriagade"},{"zip":"1656","street":"Gasværksvej"},{"zip":"1657","street":"Eskildsgade"},{"zip":"1658","street":"Absalonsgade"},{"zip":"1659","street":"Svendsgade"},{"zip":"1660","street":"Dannebrogsgade"},{"zip":"1660","street":"Otto Krabbes Plads"},{"zip":"1661","street":"Westend"},{"zip":"1662","street":"Saxogade"},{"zip":"1663","street":"Oehlenschlægersgade"},{"zip":"1664","street":"Kaalundsgade"},{"zip":"1665","street":"Valdemarsgade"},{"zip":"1666","street":"Matthæusgade"},{"zip":"1667","street":"Frederiksstadsgade"},{"zip":"1668","street":"Mysundegade"},{"zip":"1669","street":"Flensborggade"},{"zip":"1670","street":"Enghave Plads"},{"zip":"1671","street":"Tove Ditlevsens Plads"},{"zip":"1671","street":"Haderslevgade"},{"zip":"1672","street":"Broagergade"},{"zip":"1673","street":"Ullerupgade"},{"zip":"1674","street":"Enghavevej, til 79 + til 78"},{"zip":"1675","street":"Kongshøjgade"},{"zip":"1676","street":"Sankelmarksgade"},{"zip":"1677","street":"Gråstensgade"},{"zip":"1699","street":"Staldgade"},{"zip":"1700","street":"Halmtorvet"},{"zip":"1701","street":"Reverdilsgade"},{"zip":"1702","street":"Stampesgade"},{"zip":"1703","street":"Lille Colbjørnsensgade"},{"zip":"1704","street":"Tietgensgade"},{"zip":"1705","street":"Ingerslevsgade"},{"zip":"1706","street":"Lille Istedgade"},{"zip":"1707","street":"Maria Kirkeplads"},{"zip":"1708","street":"Eriksgade"},{"zip":"1709","street":"Skydebanegade"},{"zip":"1710","street":"Kvægtorvsgade"},{"zip":"1711","street":"Flæsketorvet"},{"zip":"1712","street":"Høkerboderne"},{"zip":"1713","street":"Kvægtorvet"},{"zip":"1714","street":"Kødboderne"},{"zip":"1715","street":"Slagtehusgade"},{"zip":"1716","street":"Slagterboderne"},{"zip":"1717","street":"Skelbækgade"},{"zip":"1718","street":"Sommerstedgade"},{"zip":"1719","street":"Krusågade"},{"zip":"1720","street":"Sønder Boulevard"},{"zip":"1721","street":"Dybbølsgade"},{"zip":"1722","street":"Godsbanegade"},{"zip":"1723","street":"Letlandsgade"},{"zip":"1724","street":"Estlandsgade"},{"zip":"1725","street":"Esbern Snares Gade"},{"zip":"1726","street":"Arkonagade"},{"zip":"1727","street":"Asger Rygs Gade"},{"zip":"1728","street":"Skjalm Hvides Gade"},{"zip":"1729","street":"Sigerstedgade"},{"zip":"1730","street":"Knud Lavards Gade"},{"zip":"1731","street":"Erik Ejegods Gade"},{"zip":"1732","street":"Bodilsgade"},{"zip":"1733","street":"Palnatokesgade"},{"zip":"1734","street":"Heilsgade"},{"zip":"1735","street":"Røddinggade"},{"zip":"1736","street":"Bevtoftgade"},{"zip":"1737","street":"Bustrupgade"},{"zip":"1738","street":"Stenderupgade"},{"zip":"1739","street":"Enghave Passage"},{"zip":"1748","street":"Kammasvej 2"},{"zip":"1749","street":"Rahbeks Allé 3-15"},{"zip":"1750","street":"Vesterfælledvej"},{"zip":"1751","street":"Sundevedsgade"},{"zip":"1752","street":"Tøndergade"},{"zip":"1753","street":"Ballumgade"},{"zip":"1754","street":"Hedebygade"},{"zip":"1755","street":"Møgeltøndergade"},{"zip":"1756","street":"Amerikavej"},{"zip":"1757","street":"Trøjborggade"},{"zip":"1758","street":"Lyrskovgade"},{"zip":"1759","street":"Rejsbygade"},{"zip":"1760","street":"Ny Carlsberg Vej"},{"zip":"1761","street":"Ejderstedgade"},{"zip":"1762","street":"Slesvigsgade"},{"zip":"1763","street":"Dannevirkegade"},{"zip":"1764","street":"Alsgade"},{"zip":"1765","street":"Angelgade"},{"zip":"1766","street":"Slien"},{"zip":"1770","street":"Carstensgade"},{"zip":"1771","street":"Lundbyesgade"},{"zip":"1772","street":"Ernst Meyers Gade"},{"zip":"1773","street":"Bissensgade"},{"zip":"1774","street":"Küchlersgade"},{"zip":"1775","street":"Freundsgade"},{"zip":"1777","street":"Jerichausgade"},{"zip":"1778","street":"Pasteursvej"},{"zip":"1780","street":"Erhvervskunder"},{"zip":"1782","street":"Ufrankerede svarforsendelser"},{"zip":"1784","street":"Gerdasgade 37","company":"Forlagsgruppen (ufrankerede svarforsendelser)"},{"zip":"1785","street":"Rådhuspladsen 33 og 37","company":"Politiken og Ekstra Bladet"},{"zip":"1786","street":"Vesterbrogade 8","company":"Nordea"},{"zip":"1787","street":"H.C. Andersens Boulevard 18","company":"Dansk Industri"},{"zip":"1789","street":"H.C. Andersens Boulevard 12","company":"Star Tour A/S"},{"zip":"1790","street":"Erhvervskunder"},{"zip":"1795","street":"Gerdasgade 35-37","company":"Bogklubforlag"},{"zip":"1799","street":"Vester Fælledvej 100","company":"Carlsberg"}];
copenhagenStreetLists["København V"]=vEntries;
const fbEntries=[{"zip":"1800","street":"Vesterbrogade, fra 152 og 153"},{"zip":"1801","street":"Rahbeks Allé 2-36 + 17-23"},{"zip":"1802","street":"Halls Allé"},{"zip":"1803","street":"Brøndsteds Allé"},{"zip":"1804","street":"Bakkegårds Allé"},{"zip":"1805","street":"Kammasvej 1-3 + 4"},{"zip":"1806","street":"Jacobys Allé"},{"zip":"1807","street":"Schlegels Allé"},{"zip":"1808","street":"Asmussens Allé"},{"zip":"1809","street":"Frydendalsvej"},{"zip":"1810","street":"Platanvej"},{"zip":"1811","street":"Asgårdsvej"},{"zip":"1812","street":"Kochsvej"},{"zip":"1813","street":"Henrik Ibsens Vej"},{"zip":"1814","street":"Carit Etlars Vej"},{"zip":"1815","street":"Paludan Müllers Vej"},{"zip":"1816","street":"Engtoftevej"},{"zip":"1817","street":"Carl Bernhards Vej"},{"zip":"1818","street":"Kingosgade 8-12 + 11-17"},{"zip":"1819","street":"Værnedamsvej Ulige nr."},{"zip":"1820","street":"Frederiksberg Allé 15-65 + 2-104"},{"zip":"1822","street":"Boyesgade Lige nr"},{"zip":"1823","street":"Haveselskabetsvej"},{"zip":"1824","street":"Sankt Thomas Allé"},{"zip":"1825","street":"Hauchsvej"},{"zip":"1826","street":"Alhambravej"},{"zip":"1827","street":"Mynstersvej"},{"zip":"1828","street":"Martensens Allé"},{"zip":"1829","street":"Madvigs Allé"},{"zip":"1835","street":"Postboks","company":"Inkl. Frederiksberg C Postkontor"},{"zip":"1850","street":"Gammel Kongevej 85-179 + 60-178"},{"zip":"1851","street":"Nyvej"},{"zip":"1852","street":"Amicisvej"},{"zip":"1853","street":"Maglekildevej"},{"zip":"1854","street":"Dr. Priemes Vej"},{"zip":"1855","street":"Hollændervej"},{"zip":"1856","street":"Edisonsvej"},{"zip":"1857","street":"Hortensiavej"},{"zip":"1860","street":"Christian Winthers Vej"},{"zip":"1861","street":"Sagasvej"},{"zip":"1862","street":"Rathsacksvej"},{"zip":"1863","street":"Ceresvej"},{"zip":"1864","street":"Grundtvigsvej"},{"zip":"1865","street":"Grundtvigs Sidevej"},{"zip":"1866","street":"Henrik Steffens Vej"},{"zip":"1867","street":"Acaciavej"},{"zip":"1868","street":"Bianco Lunos Allé"},{"zip":"1870","street":"Bülowsvej"},{"zip":"1871","street":"Thorvaldsensvej"},{"zip":"1872","street":"Bomhoffs Have"},{"zip":"1873","street":"Helenevej"},{"zip":"1874","street":"Harsdorffsvej"},{"zip":"1875","street":"Amalievej"},{"zip":"1876","street":"Kastanievej"},{"zip":"1877","street":"Lindevej"},{"zip":"1878","street":"Uraniavej"},{"zip":"1879","street":"H.C. Ørsteds Vej"},{"zip":"1900","street":"Vodroffsvej"},{"zip":"1901","street":"Tårnborgvej"},{"zip":"1902","street":"Lykkesholms Allé"},{"zip":"1903","street":"Sankt Knuds Vej"},{"zip":"1904","street":"Forhåbningsholms Allé"},{"zip":"1905","street":"Svanholmsvej"},{"zip":"1906","street":"Schønbergsgade"},{"zip":"1908","street":"Prinsesse Maries Allé"},{"zip":"1909","street":"Vodroffs Tværgade"},{"zip":"1910","street":"Danasvej"},{"zip":"1911","street":"Niels Ebbesens Vej"},{"zip":"1912","street":"Svend Trøsts Vej"},{"zip":"1913","street":"Carl Plougs Vej"},{"zip":"1914","street":"Vodroffslund"},{"zip":"1915","street":"Danas Plads"},{"zip":"1916","street":"Norsvej"},{"zip":"1917","street":"Sveasvej"},{"zip":"1920","street":"Forchhammersvej"},{"zip":"1921","street":"Sankt Markus Plads"},{"zip":"1922","street":"Sankt Markus Allé"},{"zip":"1923","street":"Johnstrups Allé"},{"zip":"1924","street":"Steenstrups Allé"},{"zip":"1925","street":"Julius Thomsens Plads"},{"zip":"1926","street":"Martinsvej"},{"zip":"1927","street":"Suomisvej"},{"zip":"1928","street":"Filippavej"},{"zip":"1931","street":"Ufrankerede svarforsendelser"},{"zip":"1950","street":"Hostrupsvej"},{"zip":"1951","street":"Christian Richardts Vej"},{"zip":"1952","street":"Falkonervænget"},{"zip":"1953","street":"Sankt Nikolaj Vej"},{"zip":"1954","street":"Hostrups Have"},{"zip":"1955","street":"Dr. Abildgaards Allé"},{"zip":"1956","street":"L.I. Brandes Allé"},{"zip":"1957","street":"N.J. Fjords Allé"},{"zip":"1958","street":"Rolighedsvej"},{"zip":"1959","street":"Falkonergårdsvej"},{"zip":"1960","street":"Åboulevard 15-55"},{"zip":"1961","street":"J.M. Thieles Vej"},{"zip":"1962","street":"Fuglevangsvej"},{"zip":"1963","street":"Bille Brahes Vej"},{"zip":"1964","street":"Ingemannsvej"},{"zip":"1965","street":"Erik Menveds Vej"},{"zip":"1966","street":"Steenwinkelsvej"},{"zip":"1967","street":"Svanemosegårdsvej"},{"zip":"1970","street":"Rosenørns Allé 1-65 + 20-70"},{"zip":"1971","street":"Adolph Steens Allé"},{"zip":"1972","street":"Worsaaesvej"},{"zip":"1973","street":"Jakob Dannefærds Vej"},{"zip":"1974","street":"Julius Thomsens Gade Ulige nr"},{"zip":"1999","street":"Rosenørns Allé 22","company":"Danmarks Radio"}];
copenhagenStreetLists["Frederiksberg C"]=fbEntries;
// Fjern eventuelle tomme pladser i de redigerede gadelister.
Object.keys(copenhagenStreetLists).forEach(k=>{copenhagenStreetLists[k]=copenhagenStreetLists[k].filter(Boolean);});
const REGION_PALETTE={
  hovedstaden:{color:'#B45CFF',fill:'#B45CFF'},
  midtjylland:{color:'#FF304F',fill:'#FF304F'},
  nordjylland:{color:'#20C878',fill:'#20C878'},
  sjaelland:{color:'#FFC928',fill:'#FFC928'},
  syddanmark:{color:'#258BFF',fill:'#258BFF'}
};
function regionKey(region){
  const n=String(region||'').toLocaleLowerCase('da');
  if(n.includes('hovedstaden'))return 'hovedstaden';
  if(n.includes('sjælland')||n.includes('sjaelland'))return 'sjaelland';
  if(n.includes('syddanmark'))return 'syddanmark';
  if(n.includes('midtjylland'))return 'midtjylland';
  if(n.includes('nordjylland'))return 'nordjylland';
  return '';
}
function regionColor(region){const k=regionKey(region);return REGION_PALETTE[k]?.color||'#718096';}
function regionInfo(p){
  const box=document.createElement('span');box.className='region-info';
  const r=document.createElement('strong');r.textContent=p.region||'Region ikke angivet';r.style.backgroundColor=regionColor(p.region);r.style.color='#fff';r.style.display='inline-block';r.style.padding='3px 7px';r.style.borderRadius='5px';r.style.lineHeight='1.25';
  const k=document.createElement('small');k.textContent=p.kommune?(p.kommune+' Kommune'):'Kommune ikke angivet';
  box.append(r,k);return box;
}
function regionDot(region){
  const dot=document.createElement('span');
  const name=String(region||'').toLocaleLowerCase('da');
  let key='unknown';
  if(name.includes('hovedstaden'))key='hovedstaden';
  else if(name.includes('sjælland')||name.includes('sjaelland'))key='sjaelland';
  else if(name.includes('syddanmark'))key='syddanmark';
  else if(name.includes('midtjylland'))key='midtjylland';
  else if(name.includes('nordjylland'))key='nordjylland';
  dot.className='region-dot region-'+key;
  dot.title=region||'Region ikke angivet';
  dot.setAttribute('aria-label',region||'Region ikke angivet');
  return dot;
}
function renderRows(items){
  const rows=document.getElementById('rows');
  rows.classList.remove('street-search-grid');
  rows.innerHTML='';
  if(allMode && allSortMode==='kommune'){
    const kommunes=new Map();
    items.forEach(p=>{
      const kommune=p.kommune||'Kommune ikke angivet';
      if(!kommunes.has(kommune))kommunes.set(kommune,[]);
      kommunes.get(kommune).push(p);
    });
    [...kommunes.keys()].sort((a,b)=>a.localeCompare(b,'da',{sensitivity:'base'})).forEach(kommune=>{
      const group=document.createElement('section');
      group.className='kommune-list-group';
      const heading=document.createElement('div');
      heading.className='kommune-heading';
      heading.textContent=kommune+' Kommune';
      group.appendChild(heading);
      const kommuneItems=kommunes.get(kommune).slice().sort((a,b)=>Number(a.zip)-Number(b.zip));
      const specialCities=new Set(['København K','København V','Frederiksberg C']);
      const handled=new Set();
      kommuneItems.forEach(p=>{
        if(specialCities.has(p.city)){
          if(handled.has(p.city))return;
          handled.add(p.city);
          const cityItems=kommuneItems.filter(item=>item.city===p.city);
          const streetEntries=copenhagenStreetLists[p.city]||[];
          const firstZip=streetEntries.length?streetEntries[0].zip:cityItems[0].zip;
          const lastZip=streetEntries.length?streetEntries[streetEntries.length-1].zip:cityItems[cityItems.length-1].zip;
          const range=document.createElement('div');range.className='range-group kommune-range-group';
          const header=document.createElement('button');header.type='button';header.className='item copenhagen-range range-toggle kommune-range-toggle';header.setAttribute('aria-expanded','false');
          const label=document.createElement('span');const zip=document.createElement('b');zip.textContent=firstZip+'–'+lastZip;
          const city=document.createElement('span');city.className='city-name';city.textContent=' '+p.city;
          const more=document.createElement('span');more.className='range-more';more.textContent='...';label.append(zip,city,more);
          const arrow=document.createElement('span');arrow.className='range-arrow';arrow.textContent='⌄';
          header.append(label,arrow,regionInfo(p));
          const details=document.createElement('div');details.className='range-details';
          if(streetEntries.length){streetEntries.forEach(street=>{
            const detail=document.createElement('button');detail.type='button';detail.className='item';
            const detailLabel=document.createElement('span');const detailZip=document.createElement('b');detailZip.textContent=street.zip;
            detailLabel.append(detailZip,document.createTextNode(' '+street.street));
            if(street.company){const company=document.createElement('small');company.textContent=street.company;detailLabel.appendChild(company);}
            const first=street.zip.split(/[–-]/)[0].trim();const found=places.find(x=>x.zip===first&&x.city===p.city);
            detail.append(detailLabel);if(found)detail.append(regionInfo(found));
            detail.addEventListener('click',()=>{if(found){document.getElementById('q').value=first;select(found);}});
            details.appendChild(detail);
          });}else{cityItems.forEach(item=>{const detail=document.createElement('button');detail.type='button';detail.className='item';const detailLabel=document.createElement('span');const detailZip=document.createElement('b');detailZip.textContent=item.zip;const detailCity=document.createElement('span');detailCity.className='city-name';detailCity.textContent=item.city;detailLabel.append(detailZip,detailCity);detail.append(detailLabel,regionInfo(item));detail.addEventListener('click',()=>{document.getElementById('q').value=item.zip;select(item);});details.appendChild(detail);});}
          const toggle=()=>{const open=details.classList.toggle('open');header.setAttribute('aria-expanded',open?'true':'false');};header.addEventListener('click',toggle);
          range.append(header,details);group.appendChild(range);
          return;
        }
        const button=document.createElement('button');button.type='button';
        button.className='item kommune-list-item'+(selected&&selected.zip===p.zip?' selected':'');
        const label=document.createElement('span');const zip=document.createElement('b');zip.textContent=p.zip;
        const city=document.createElement('span');city.className='city-name';city.textContent=p.city;
        label.append(zip,city);button.append(label,regionInfo(p));
        button.addEventListener('click',()=>{document.getElementById('q').value=p.zip;select(p);});
        group.appendChild(button);
      });
      rows.appendChild(group);
    });
    document.getElementById('count').textContent=`${items.length} postnumre · sorteret efter kommune`;
    document.getElementById('listTitle').textContent='Alle postnumre';
    return;
  }
  if(allMode && allSortMode==='area'){
    const regions=new Map();
    items.forEach(p=>{
      const region=p.region||'Region ikke angivet';
      const kommune=p.kommune||'Kommune ikke angivet';
      if(!regions.has(region))regions.set(region,new Map());
      const kommunes=regions.get(region);
      if(!kommunes.has(kommune))kommunes.set(kommune,[]);
      kommunes.get(kommune).push(p);
    });
    const specialCities=new Set(['København K','København V','Frederiksberg C']);
    [...regions.keys()].sort((a,b)=>a.localeCompare(b,'da',{sensitivity:'base'})).forEach(region=>{
      const regionHeading=document.createElement('div');
      regionHeading.className='area-heading';regionHeading.textContent=region;regionHeading.style.background=`linear-gradient(110deg,${regionColor(region)},${regionColor(region)}cc)`;rows.appendChild(regionHeading);
      const kommunes=regions.get(region);
      [...kommunes.keys()].sort((a,b)=>a.localeCompare(b,'da',{sensitivity:'base'})).forEach(kommune=>{
        const kommuneHeading=document.createElement('div');
        kommuneHeading.className='kommune-heading';kommuneHeading.textContent=kommune+' Kommune';kommuneHeading.style.borderColor=regionColor(region);kommuneHeading.style.borderLeftColor=regionColor(region);kommuneHeading.style.boxShadow=`inset 0 0 0 1px ${regionColor(region)}22`;rows.appendChild(kommuneHeading);
        const kommuneItems=kommunes.get(kommune).slice().sort((a,b)=>Number(a.zip)-Number(b.zip));
        const groupedSpecial=new Map();
        kommuneItems.forEach(p=>{if(specialCities.has(p.city)){if(!groupedSpecial.has(p.city))groupedSpecial.set(p.city,[]);groupedSpecial.get(p.city).push(p);}});
        const handled=new Set();
        kommuneItems.forEach(p=>{
          if(specialCities.has(p.city)){
            if(handled.has(p.city))return;
            handled.add(p.city);
            const cityItems=groupedSpecial.get(p.city);
            const streetEntries=copenhagenStreetLists[p.city]||[];
            const firstZip=streetEntries.length?streetEntries[0].zip:cityItems[0].zip;
            const lastZip=streetEntries.length?streetEntries[streetEntries.length-1].zip:cityItems[cityItems.length-1].zip;
            const group=document.createElement('div');group.className='range-group';
            const header=document.createElement('button');header.type='button';header.className='item copenhagen-range range-toggle';header.setAttribute('aria-expanded','false');
            const label=document.createElement('span');const zip=document.createElement('b');zip.textContent=firstZip+'–'+lastZip;
            const city=document.createElement('span');city.className='city-name';city.textContent=' '+p.city;label.append(zip,city);const more=document.createElement('span');more.className='range-more';more.textContent='...';label.appendChild(more);
            const meta=document.createElement('small');meta.textContent=[p.kommune,p.region].filter(Boolean).join(' · ');label.appendChild(meta);
            const arrow=document.createElement('span');arrow.className='range-arrow';arrow.textContent='▼';header.append(label,arrow,regionInfo(p));
            const details=document.createElement('div');details.className='range-details';
            if(streetEntries.length){streetEntries.forEach(street=>{
              if(street.range){const d=document.createElement('button');d.type='button';d.className='item';const l=document.createElement('span');const z=document.createElement('b');z.textContent=street.zip;l.append(z,document.createTextNode(' '+street.street));const first=street.zip.split(/[–-]/)[0].trim();const found=places.find(x=>x.zip===first&&x.city===p.city);d.append(l);if(found)d.append(regionInfo(found));d.addEventListener('click',()=>{if(found){document.getElementById('q').value=first;select(found);}});details.appendChild(d);return;}
              const d=document.createElement('button');d.type='button';d.className='item';const l=document.createElement('span');const z=document.createElement('b');z.textContent=street.zip;l.append(z,document.createTextNode(' '+street.street));
              if(street.company){const c=document.createElement('small');c.textContent=street.company;l.appendChild(c);}const found=places.find(x=>x.zip===street.zip&&x.city===p.city);d.append(l);if(found)d.append(regionInfo(found));
              d.addEventListener('click',()=>{if(found){document.getElementById('q').value=street.zip;select(found);}});details.appendChild(d);
            });}else{cityItems.forEach(item=>{const d=document.createElement('button');d.type='button';d.className='item';d.innerHTML=`<b>${item.zip}</b><span class="city-name">${item.city}</span>`;d.addEventListener('click',()=>{document.getElementById('q').value=item.zip;select(item);});details.appendChild(d);});}
            const toggle=()=>{const open=details.classList.toggle('open');header.setAttribute('aria-expanded',open?'true':'false');};header.addEventListener('click',toggle);group.append(header,details);rows.appendChild(group);
          }else{
            const button=document.createElement('button');button.type='button';button.className='item'+(selected&&selected.zip===p.zip?' selected':'');
            const label=document.createElement('span');const zip=document.createElement('b');zip.textContent=p.zip;const city=document.createElement('span');city.className='city-name';city.textContent=p.city;label.append(zip,city);
            button.append(label,regionInfo(p));button.addEventListener('click',()=>{document.getElementById('q').value=p.zip;select(p);});rows.appendChild(button);
          }
        });
      });
    });
    document.getElementById('count').textContent=`${items.length} postnumre · sorteret efter region og kommune`;
    document.getElementById('listTitle').textContent='Alle postnumre';
    return;
  }
  const compactCopenhagenResults=items.some(p=>['København K','København V','Frederiksberg C'].includes(p.city));
  // Søgninger viser altid den almindelige, ryddelige resultatliste.
  // De kompakte grupper bruges kun i 'Vis alle postnumre'.
  if(allMode){
    const copenhagenCities=new Set(['København K','København V','Frederiksberg C']);
    const grouped=new Map();
    const ordinary=[];
    items.forEach(p=>{
      if(copenhagenCities.has(p.city)){
        if(!grouped.has(p.city))grouped.set(p.city,[]);
        grouped.get(p.city).push(p);
      }else{
        ordinary.push(p);
      }
    });
    const display=[];
    grouped.forEach((list,city)=>{
      list.sort((a,b)=>Number(a.zip)-Number(b.zip));
      // København K skal vise de konkrete gade/postnummer-poster fra brugerens gadeliste,
      // ikke den generiske række af alle postnumre fra 1000 og opefter.
      const streetList=copenhagenStreetLists[city];
      if(city==='København K' && streetList && streetList.length){
        const streetFirst=streetList.reduce((a,b)=>Number(a.zip)<Number(b.zip)?a:b);
        const streetLast=streetList.reduce((a,b)=>Number(a.zip)>Number(b.zip)?a:b);
        display.push({type:'range',city,first:{...list[0],zip:streetFirst.zip},last:{...list[list.length-1],zip:streetLast.zip},items:list});
      }else{
        display.push({type:'range',city,first:list[0],last:list[list.length-1],items:list});
      }
    });
    ordinary.forEach(p=>display.push({type:'single',item:p}));
    display.sort((a,b)=>{
      if(allSortMode==='alphabetical'){
        const cityA=a.type==='range'?a.city:a.item.city;
        const cityB=b.type==='range'?b.city:b.item.city;
        return cityA.localeCompare(cityB,'da',{sensitivity:'base',numeric:true}) ||
          Number(a.type==='range'?a.first.zip:a.item.zip)-Number(b.type==='range'?b.first.zip:b.item.zip);
      }
      const za=a.type==='range'?Number(a.first.zip):Number(a.item.zip);
      const zb=b.type==='range'?Number(b.first.zip):Number(b.item.zip);
      return za-zb;
    });
    display.forEach(entry=>{
      if(entry.type==='range'){
        const group=document.createElement('div');
        group.className='range-group';
        const b=document.createElement('button');
        b.type='button';b.className='item copenhagen-range range-toggle';
        b.setAttribute('aria-expanded','false');
        const label=document.createElement('span');
        const zip=document.createElement('b');zip.textContent=entry.first.zip+'–'+entry.last.zip;
        const city=document.createElement('span');city.className='city-name';city.textContent=' '+entry.city;
        label.append(zip,city);const more=document.createElement('span');more.className='range-more';more.textContent='...';label.appendChild(more);
        const arrow=document.createElement('span');arrow.className='range-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='▼';
        b.append(label,arrow,regionInfo(entry.first));
        const details=document.createElement('div');details.className='range-details';
        const streetKey=Object.keys(copenhagenStreetLists).find(k=>k.trim()===String(entry.city||'').trim());
        const streetEntries=streetKey?copenhagenStreetLists[streetKey]:null;
        if(streetEntries){
          streetEntries.forEach(street=>{
            if(street.range){
              const detail=document.createElement('button');detail.type='button';detail.className='item';
              const detailLabel=document.createElement('span');
              const zipLabel=document.createElement('b');zipLabel.textContent=street.zip;
              detailLabel.append(zipLabel,document.createTextNode(' '+street.street));
              const first=street.zip.split(/[–-]/)[0].trim();const found=places.find(x=>x.zip===first&&x.city===entry.city);
              detail.append(detailLabel);if(found)detail.append(regionInfo(found));
              detail.addEventListener('click',()=>{if(found){document.getElementById('q').value=first;select(found);}});
              details.appendChild(detail);return;
            }
            const detail=document.createElement('button');detail.type='button';
            detail.className='item'+(selected&&selected.zip===street.zip?' selected':'');
            const detailLabel=document.createElement('span');
            const zipLabel=document.createElement('b');zipLabel.textContent=street.zip;
            detailLabel.append(zipLabel,document.createTextNode(' '+street.street));
            if(street.company){const companyLabel=document.createElement('small');companyLabel.textContent=street.company;detailLabel.appendChild(companyLabel);}
            const found=places.find(x=>x.zip===street.zip&&x.city===entry.city);
            detail.append(detailLabel);if(found)detail.append(regionInfo(found));
            detail.addEventListener('click',()=>{
              document.getElementById('q').value=street.zip;
              if(found)select(found);
            });
            details.appendChild(detail);
          });
        }else{
          entry.items.forEach(p=>{
            const detail=document.createElement('button');detail.type='button';
            detail.className='item'+(selected&&selected.zip===p.zip?' selected':'');
            const detailLabel=document.createElement('span');
            detailLabel.innerHTML=`<b>${p.zip}</b><span class="city-name">${p.city}</span>`;
            detail.append(detailLabel,regionInfo(p));
            detail.addEventListener('click',()=>{document.getElementById('q').value=p.zip;select(p);});
            details.appendChild(detail);
          });
        }
        const toggle=()=>{
          const open=details.classList.toggle('open');
          b.setAttribute('aria-expanded',open?'true':'false');
        };
        b.addEventListener('click',toggle);
        group.append(b,details);rows.appendChild(group);
      }else{
        const p=entry.item;
        const b=document.createElement('div');
        b.className='item'+(selected&&selected.zip===p.zip?' selected':'');
        b.setAttribute('role','button');b.tabIndex=0;
        const label=document.createElement('span');
        label.innerHTML=`<b>${p.zip}</b><span class="city-name">${p.city}</span>`;
        b.append(label);
        if(allMode)b.append(regionInfo(p));
        b.addEventListener('click',()=>select(p));
        b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p);}});
        rows.appendChild(b);
      }
    });
    document.getElementById('count').textContent=`${display.length} viste rækker · ${items.length} postnumre`;
  }else{
    items.forEach(p=>{
      const b=document.createElement('div');
      b.className='item'+(p.noPostcode?' small-place':(selected&&selected.zip===p.zip?' selected':''));
      if(!p.noPostcode){b.setAttribute('role','button');b.tabIndex=0;}
      const label=document.createElement('span');
      if(p.smallPlaceName){
        const name=document.createElement('span');
        name.className='city-name';
        name.textContent=p.smallPlaceName;
        const detail=document.createElement('span');
        detail.className='small-place-detail';
        detail.textContent=p.noPostcode?' (Postnummer ikke fundet)':` (${p.zip} ${p.city})`;
        label.append(name,detail);
      }else{
        const zip=document.createElement('b');
        zip.textContent=p.noPostcode?'—':p.zip;
        const city=document.createElement('span');
        city.className='city-name';
        city.textContent=p.city;
        label.append(zip,city);
        if(p.noPostcode){
          const missing=document.createElement('small');
          missing.textContent='Postnummer ikke fundet';
          label.appendChild(missing);
        }
      }
      b.appendChild(label);
      if(!p.noPostcode){
        b.addEventListener('click',()=>select(p));
        b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(p)}});
      }
      rows.appendChild(b);
    });
    document.getElementById('count').textContent=items.length?`${items.length} resultater`:'';
  }
  document.getElementById('listTitle').textContent=allMode?'Alle postnumre':'Søgeresultater';
}
async function reversePostcode(lat,lon){
  const url=`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
  const response=await nominatimFetch(url);
  if(!response.ok)return null;
  const data=await response.json();
  const postcode=String(data.address?.postcode||'').match(/\b\d{4}\b/)?.[0];
  return postcode||null;
}
async function searchSmallPlace(name){
  // Kendte lokaliteter med verificeret postnummer; virker også offline.
  const known=normalizeCity(name);
  if(known==='taulov'){
    const base=places.find(x=>x.zip==='7000');
    if(base)return [{...base,lat:55.54056,lon:9.61111,smallPlaceName:'Taulov',smallPlaceDetail:'7000 Fredericia'}];
  }
  const url='https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=dk&limit=10&q='+encodeURIComponent(name+', Denmark');
  const response=await nominatimFetch(url);
  if(!response.ok)throw new Error('Søgning efter mindre lokaliteter er ikke tilgængelig lige nu.');
  const results=await response.json(), found=new Map();
  let reverseLookupUsed=false;
  for(const r of results){
    if(r.address?.country_code && r.address.country_code.toLowerCase()!=='dk')continue;
    const candidates=[r.address?.village,r.address?.hamlet,r.address?.suburb,r.address?.neighbourhood,r.address?.quarter,r.name].filter(Boolean);
    const smallName=candidates.find(x=>normalizeCity(x).includes(normalizeCity(name)))||r.name||name;
    if(!smallName)continue;
    let postcode=String(r.address?.postcode||'').match(/\b\d{4}\b/)?.[0]||null;
    // En enkelt omvendt forespørgsel højst pr. søgning, hvis første relevante resultat mangler postnummer.
    if(!postcode && !reverseLookupUsed && r.lat && r.lon){
      reverseLookupUsed=true;
      try{postcode=await reversePostcode(r.lat,r.lon);}catch(e){console.warn('Postnummer kunne ikke findes via omvendt opslag:',e);}
    }
    if(postcode){
      const base=places.find(x=>x.zip===postcode);
      if(base && normalizeCity(smallName)!==normalizeCity(base.city)){
        const key=normalizeCity(smallName)+'|'+postcode;
        if(!found.has(key))found.set(key,{...base,smallPlaceName:smallName,smallPlaceDetail:postcode+' '+base.city,lat:Number(r.lat)||null,lon:Number(r.lon)||null,navigationAddress:(r.address?.house_number && (r.address?.road||r.address?.pedestrian)) ? `${r.address.road||r.address.pedestrian} ${r.address.house_number}, ${r.address.postcode||postcode} ${r.address.city||r.address.town||r.address.village||base.city}, Denmark` : (r.addresstype==='house' ? (r.display_name||'') : '')});
        continue;
      }
    }
    // Postnummer kan mangle i Nominatim. Vis stadig lokaliteten som et orange søgeresultat.
    const key=normalizeCity(smallName)+'|no-postcode';
    if(!found.has(key))found.set(key,{
      zip:'—',city:smallName,kommune:r.address?.municipality||r.address?.city_district||'',
      region:r.address?.state||'',lat:Number(r.lat)||null,lon:Number(r.lon)||null,
      smallPlaceName:smallName,noPostcode:true,
      navigationAddress:(r.address?.house_number && (r.address?.road||r.address?.pedestrian)) ? `${r.address.road||r.address.pedestrian} ${r.address.house_number}, ${r.address.postcode||''} ${r.address.city||r.address.town||r.address.village||''}, Denmark` : (r.addresstype==='house' ? (r.display_name||'') : ''),
      smallPlaceDetail:'Postnummer ikke fundet'
    });
  }
  return [...found.values()];
}

function renderStreetSearch(cityNames){
  const rows=document.getElementById('rows'); rows.innerHTML=''; rows.classList.add('street-search-grid');
  const entries=[];
  cityNames.forEach(city=>{
    const list=copenhagenStreetLists[city]||[];
    list.forEach(x=>entries.push({...x,city}));
  });
  const seen=new Set();
  entries.sort((a,b)=>Number(a.zip.split(/[–-]/)[0])-Number(b.zip.split(/[–-]/)[0])||a.street.localeCompare(b.street,'da'));
  entries.forEach(x=>{
    const key=x.zip+'|'+x.street;
    if(seen.has(key))return; seen.add(key);
    const p=places.find(z=>z.zip===x.zip&&z.city===x.city)||places.find(z=>z.city===x.city);
    const card=document.createElement('button');card.type='button';card.className='item';
    const label=document.createElement('span');
    const zip=document.createElement('b');zip.textContent=x.zip;
    const street=document.createElement('span');street.className='city-name';street.textContent=' '+x.street;
    label.append(zip,street);
    if(x.company){const c=document.createElement('small');c.textContent=x.company;label.append(c);}
    card.append(label);
    card.addEventListener('click',()=>{if(p){document.getElementById('q').value=x.zip.split(/[–-]/)[0];select(p);requestAnimationFrame(()=>document.getElementById('map').closest('.panel').scrollIntoView({behavior:'smooth',block:'start'}));}});
    rows.appendChild(card);
  });
  document.getElementById('listPanel').style.display='block';refreshBackToTopVisibility();
  document.getElementById('listHint').textContent=entries.length+' gade- og lokalområder fundet.';
  document.getElementById('count').textContent=seen.size+' poster';
  // Keep the all-postcodes panel in its original DOM position, after the Kommune panel.
}
function cleanedPostcodeInput(raw){
  const digits=String(raw||'').replace(/\D/g,'');
  if(digits.length<4)return null;
  const candidates=[];
  for(let i=0;i<=digits.length-4;i++) candidates.push(digits.slice(i,i+4));
  const exact=candidates.find(d=>places.some(p=>p.zip===d));
  if(exact)return exact;
  const known=[...new Set(places.map(p=>p.zip))];
  const distance=(a,b)=>{let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const cur=[i];for(let j=1;j<=b.length;j++)cur[j]=Math.min(cur[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=cur;}return prev[b.length];};
  let best=null,score=99;
  candidates.forEach(c=>known.forEach(z=>{const d=distance(c,z);if(d<score){score=d;best=z;}}));
  return score<=1?best:null;
}
async function search(){
  let v=document.getElementById('q').value.trim();if(!v)return;
  const normalizedPostcode=cleanedPostcodeInput(v);
  if(normalizedPostcode && /\d/.test(v)) v=normalizedPostcode;
  const token=++searchToken;
  // Önceki küçük-yer sonuç listesini varsayılan konumuna geri al.
  restoreSmallPlaceListPanel();
  // Yeni arama başlarken önceki aramanın bütün görünür sonuçlarını temizle.
  selected=null;
  currentItems=[];allMode=false;updateAllListControls();
  if(mapInfoControl)mapInfoControl.update(null);
  document.getElementById('result').style.display='none';
  const streetPanel=document.getElementById('resultStreetPanel');if(streetPanel){streetPanel.replaceChildren();streetPanel.style.display='none';}
  document.getElementById('municipalityPanel').hidden=true;
  document.getElementById('municipalityPanel').style.display='none';
  document.getElementById('listPanel').style.display='none';refreshBackToTopVisibility();
  document.getElementById('rows').innerHTML='';
  document.getElementById('count').textContent='';
  document.getElementById('postcode').textContent='';
  document.getElementById('city').textContent='';
  document.getElementById('kommuneLine').textContent='';
  document.getElementById('region').textContent='';
  document.getElementById('smallPlaceNote').textContent='';
  document.getElementById('smallPlaceNote').style.display='none';
  document.getElementById('error').hidden=true;
  document.getElementById('listHint').textContent='Listen er lukket.';
  const query=normalizeCity(v);
  if(query==='kobenhavn' || query==='koebenhavn' || query==='københavn'){
    document.getElementById('result').style.display='none';
    renderStreetSearch(['København K','København V']);
    document.getElementById('listHint').textContent='København – gader og lokalområder med postnumre.';
    return;
  }
  if(query==='kobenhavn k' || query==='koebenhavn k' || query==='københavn k'){
    document.getElementById('result').style.display='none';
    renderStreetSearch(['København K']);
    return;
  }
  if(query==='kobenhavn v' || query==='koebenhavn v' || query==='københavn v'){
    document.getElementById('result').style.display='none';
    renderStreetSearch(['København V']);
    return;
  }
  if(query==='frederiksberg' || query==='frederiksberg c'){
    document.getElementById('result').style.display='none';
    renderStreetSearch(['Frederiksberg C']);
    document.getElementById('listHint').textContent='Frederiksberg – gader og lokalområder med postnumre.';
    return;
  }
  const matches=places.filter(x=>x.zip===v||normalizeCity(x.city)===query||normalizeCity(x.city).startsWith(query+' '));
  currentItems=matches;allMode=false;updateAllListControls();document.getElementById('listPanel').style.display='none';refreshBackToTopVisibility();document.getElementById('postcode').textContent='';document.getElementById('smallPlaceNote').style.display='none';

  if(matches.length){
    document.getElementById('error').hidden=true;
    let displayMatches=matches.slice();
    // Şehir zaten ana veri tabanında bulunsa bile, ona bağlı küçük yerleşimleri
    // ayrıca ara. Önceki sürümde erken return nedeniyle bu adım atlanıyordu.
    if(!/^\d{4}$/.test(v)){
      try{
        const smallMatches=smallPlaceCache.get(query)||await searchSmallPlace(v);
        if(token!==searchToken)return;
        smallPlaceCache.set(query,smallMatches);
        const seen=new Set(displayMatches.map(x=>normalizeCity(x.city)+'|'+x.zip));
        smallMatches.forEach(item=>{
          const name=normalizeCity(item.smallPlaceName||item.city);
          const key=name+'|'+item.zip;
          if(name && !seen.has(key) && !displayMatches.some(x=>normalizeCity(x.city)===name)){
            displayMatches.push(item);seen.add(key);
          }
        });
      }catch(e){console.warn('Tilknyttede lokaliteter kunne ikke hentes:',e);}
    }
    currentItems=displayMatches;
    document.getElementById('listHint').textContent=displayMatches.length+' steder/postnumre fundet. Tryk på et resultat for at vise det på kortet. Der vises højst 10 forslag.';
    renderRows(displayMatches);
    // Byen og tilknyttede lokaliteter vises OVER kortet.
    // Keep the results list after the map and Kommune section.
    listPanel.style.display='none';
    const p=places.find(x=>x.zip===v)||matches[0];select(p,false,false,true,false,true);
    return;
  }
  // Kommune adı doğrudan arandığında, Nominatim'e gitmeden mevcut resmî posta kodu
  // verisinden belediyenin tüm yerleşimlerini göster. Favrskov için Hadsten
  // temsilci şehir olarak seçilir; diğer posta kodları alttaki belediye listesinde kalır.
  const municipalityMatches=places.filter(x=>x.kommune && normalizeCity(x.kommune)===query);
  if(municipalityMatches.length){
    const municipalityName=municipalityMatches[0].kommune;
    const representative=municipalityMatches.find(x=>normalizeCity(x.city)==='hadsten')||municipalityMatches[0];
    currentItems=municipalityMatches;allMode=false;updateAllListControls();
    document.getElementById('listPanel').style.display='none';refreshBackToTopVisibility();
    document.getElementById('error').hidden=true;
    select(representative);
    document.getElementById('q').value=v;
    document.getElementById('municipalityTitle').textContent=municipalityName+' Kommune';
    document.getElementById('municipalityNote').textContent='Nedenfor kan du se kommunens postnumre og tilhørende byområder.';
    document.getElementById('municipalityPanel').hidden=false;
    document.getElementById('municipalityPanel').style.display='block';
    return;
  }

  // Et firecifret input er et postnummer, ikke et stednavn.
  // Hvis det ikke findes i datasættet, vises en tydelig fejl uden ekstra opslag.
  if(/^\d{4}$/.test(v)){
    document.getElementById('rows').innerHTML='';
    document.getElementById('count').textContent='';
    document.getElementById('error').hidden=false;
    document.getElementById('result').style.display='none';
    document.getElementById('municipalityPanel').hidden=true;
    document.getElementById('municipalityPanel').style.display='none';
    document.getElementById('smallPlaceNote').style.display='none';
    document.getElementById('listHint').textContent='Postnummeret findes ikke i listen over danske postnumre. Kontrollér nummeret, og prøv igen.';
    return;
  }
  try{
    const cached=smallPlaceCache.get(query);
    const smallMatches=cached||await searchSmallPlace(v);
    if(token!==searchToken)return;
    smallPlaceCache.set(query,smallMatches);
    if(document.activeElement===qInput)updateSuggestions();
    if(smallMatches.length){
      currentItems=smallMatches;document.getElementById('error').hidden=true;
      document.getElementById('listPanel').style.display='block';refreshBackToTopVisibility();
      document.getElementById('listHint').textContent=smallMatches.some(p=>p.noPostcode)?'Lokaliteten vises også, selvom Nominatim ikke har et postnummer.':'Lokaliteten blev fundet. Den tilhørende postby og postnummer vises.';
      renderRows(smallMatches);
      if(smallMatches.length===1 && !smallMatches[0].noPostcode){select(smallMatches[0]);}
      else if(smallMatches.length===1 && smallMatches[0].noPostcode){
        const p=smallMatches[0];
        document.getElementById('result').style.display='block';
        document.getElementById('postcode').textContent='Intet postnummer';
        document.getElementById('city').textContent=p.smallPlaceName||p.city;
        document.getElementById('kommuneLine').textContent=p.kommune?(p.kommune+' Kommune'):'';
  const regionEl=document.getElementById('region');
  regionEl.textContent=p.region||'';
  regionEl.style.color='#fff';
  regionEl.style.backgroundColor=regionColor(p.region);
  regionEl.style.display=regionEl.textContent?(compactStreetCity?'block':'inline-block'):'none';
  regionEl.style.width='fit-content';
  regionEl.style.padding='5px 10px';
  regionEl.style.borderRadius='7px';
  regionEl.style.fontWeight='800';
  regionEl.style.lineHeight='1.25';
        const note=document.getElementById('smallPlaceNote');note.textContent='Lokaliteten blev fundet, men der er ikke registreret et postnummer for stedet.';note.style.display='block';
        document.getElementById('municipalityPanel').hidden=true;document.getElementById('municipalityPanel').style.display='none';
      }else if(smallMatches.every(p=>p.noPostcode)){
        showSmallPlaceListUnderSearch();
        document.getElementById('result').style.display='block';
        document.getElementById('postcode').textContent='Intet postnummer';
        document.getElementById('city').textContent=smallMatches.length+' lokaliteter fundet';
        document.getElementById('region').textContent='Nominatim har ikke registreret postnummer for disse steder.';
        const note=document.getElementById('smallPlaceNote');note.textContent='Lokaliteterne vises nedenfor med orange markering, selvom postnummer mangler.';note.style.display='block';
        document.getElementById('municipalityPanel').hidden=true;document.getElementById('municipalityPanel').style.display='none';
      }else{
        // Flere mindre lokaliteter: vis selve resultatlisten med det samme.
        // Undgå den misvisende kommune-meddelelse, da et sted uden eget postnummer
        // ikke betyder, at kommunen mangler et samlet postnummer.
        document.getElementById('result').style.display='none';
        document.getElementById('municipalityPanel').hidden=true;
        document.getElementById('municipalityPanel').style.display='none';
        document.getElementById('smallPlaceNote').style.display='none';
        showSmallPlaceListUnderSearch();
        document.getElementById('listPanel').style.display='block';refreshBackToTopVisibility();
        document.getElementById('listHint').textContent='Flere steder fundet. Vælg det rigtige sted på listen for at se det på kortet. Der vises højst 10 forslag.';
        // Keep the results list after the map and Kommune section.
      }
      return;
    }
  }catch(e){console.warn('Søgning efter mindre lokaliteter mislykkedes:',e);}
  document.getElementById('rows').innerHTML='';document.getElementById('count').textContent='';
  document.getElementById('error').hidden=false;document.getElementById('result').style.display='none';
  document.getElementById('municipalityPanel').hidden=true;document.getElementById('municipalityPanel').style.display='none';document.getElementById('smallPlaceNote').style.display='none';
  document.getElementById('listHint').textContent='Der blev ikke fundet et postnummer til dette sted. Der er ikke gættet på et postnummer.';
}
function refreshBackToTopVisibility(){
  const panel=document.getElementById('listPanel');
  const button=document.getElementById('backToTop');
  if(button) button.style.display=(allMode || (panel && panel.style.display!=='none'))?'block':'none';
}
async function findMyPostcode(){
  const button=document.getElementById('findMyPostcode');
  const status=document.getElementById('gpsStatus');
  if(!navigator.geolocation){status.textContent='GPS understøttes ikke i denne browser. Åbn appen i en opdateret browser.';return;}
  button.disabled=true;button.textContent='⌖';
  status.textContent='Venter på GPS-tilladelse og præcis placering…';
  navigator.geolocation.getCurrentPosition(async position=>{
    try{
      const {latitude,longitude,accuracy}=position.coords;
      status.textContent='Placeringen er fundet. Finder postnummer…';
      const postcode=await reversePostcode(latitude,longitude);
      if(!postcode){status.textContent='GPS fandt din placering, men der kunne ikke findes et sikkert postnummer dér. Prøv igen et andet sted.';return;}
      const base=places.find(x=>x.zip===postcode);
      if(!base){status.textContent='GPS fandt postnummeret '+postcode+', men det findes ikke i appens postnummerliste.';return;}
      currentItems=[base];allMode=false;updateAllListControls();document.getElementById('listPanel').style.display='block';refreshBackToTopVisibility();
      document.getElementById('listHint').textContent='Postnummer fundet ud fra din aktuelle GPS-placering.';
      select(base);
      // Markér den faktiske GPS-position uden at zoome ind på kortet.
      markers.forEach(m=>map.removeLayer(m));markers.clear();
      const gpsPoint=L.latLng(latitude,longitude);
      const gpsMarker=L.marker(gpsPoint,{icon:markerIcon,keyboard:false,title:'Din GPS-placering',alt:'Din GPS-placering'}).addTo(map);
      markers.set('gps',gpsMarker);
      if(Number.isFinite(accuracy)&&accuracy>0){
        const accuracyCircle=L.circle(gpsPoint,{radius:accuracy,color:'#c8102e',weight:1.5,opacity:.65,fillColor:'#e3263f',fillOpacity:.13,interactive:false}).addTo(map);
        markers.set('gps-accuracy',accuracyCircle);
      }
      document.getElementById('q').value=base.zip;
      const accuracyText=Number.isFinite(accuracy)?' GPS-nøjagtighed cirka '+Math.round(accuracy)+' meter.':'';
      status.textContent='Fundet: '+base.zip+' – '+base.city+'.'+accuracyText;
    }catch(error){
      console.warn('GPS-postnummeropslag mislykkedes:',error);
      status.textContent='Postnummeropslaget kunne ikke gennemføres. Kontrollér internetforbindelsen, og prøv igen.';
    }finally{
      button.disabled=false;button.textContent='⌖';
    }
  },error=>{
    const messages={1:'Du har ikke givet tilladelse til placering. Tillad placering for appen/browseren, og prøv igen.',2:'Din placering kunne ikke bestemmes. Kontrollér, at GPS er slået til.',3:'Det tog for lang tid at finde din placering. Prøv igen.'};
    status.textContent=messages[error.code]||'GPS kunne ikke finde din placering. Prøv igen.';
    button.disabled=false;button.textContent='⌖';
  },{enableHighAccuracy:true,timeout:25000,maximumAge:0});
}
// Android/App Inventor handles the actual location permission.
// Skip the extra in-app Danish permission dialog.
function updateAllListControls(){
  const controls=document.getElementById('sortControls');
  const back=document.getElementById('backToTop');
  const listPanel=document.getElementById('listPanel');
  controls.style.display=allMode?'flex':'none';
  back.style.display=(allMode || (listPanel && listPanel.style.display!=='none'))?'block':'none';
  document.getElementById('sortByNumber').className=allSortMode==='number'?'btn':'btn secondary';
  document.getElementById('sortAlphabetically').className=allSortMode==='alphabetical'?'btn':'btn secondary';
  document.getElementById('sortByArea').className=allSortMode==='area'?'btn':'btn secondary';
  document.getElementById('sortByKommune').className=allSortMode==='kommune'?'btn':'btn secondary';
  document.getElementById('sortByNumber').setAttribute('aria-pressed',allSortMode==='number'?'true':'false');
  document.getElementById('sortAlphabetically').setAttribute('aria-pressed',allSortMode==='alphabetical'?'true':'false');
  document.getElementById('sortByArea').setAttribute('aria-pressed',allSortMode==='area'?'true':'false');
  document.getElementById('sortByKommune').setAttribute('aria-pressed',allSortMode==='kommune'?'true':'false');
}
document.getElementById('findMyPostcode').addEventListener('click',findMyPostcode);
document.getElementById('search').addEventListener('click',search);
document.getElementById('q').addEventListener('keydown',e=>{if(e.key==='Enter')search()});
document.getElementById('all').addEventListener('click',()=>{
  allMode=!allMode;if(allMode)allSortMode='number';currentItems=allMode?places:[];
  // Denne knap styrer kun den landsdækkende postnummerliste. Kommune-panelet
  // og dets egne postnumre forbliver uafhængige og urørte.
  if(allMode){updateMapLayers();if(mapInfoControl)mapInfoControl.update(selected); }
  // The list panel stays after the Kommune section in the document order.
  const listPanel=document.getElementById('listPanel');
  listPanel.style.display=allMode?'block':'none';
  document.getElementById('rows').innerHTML='';
  document.getElementById('count').textContent='';
  document.getElementById('listTitle').textContent=allMode?'Alle postnumre':'Søgeresultater';
  document.getElementById('all').textContent=allMode?'Skjul alle postnumre':'Vis alle postnumre i Danmark';
  document.getElementById('listHint').textContent=allMode?`Alle ${places.length} postnumre i Danmark vises.`:'Listen er lukket.';
  updateAllListControls();renderRows(currentItems);
  if(allMode){requestAnimationFrame(()=>document.getElementById('listPanel').scrollIntoView({behavior:'smooth',block:'start'}));}
});

document.getElementById('sortByNumber').addEventListener('click',()=>{allSortMode='number';updateAllListControls();renderRows(currentItems);});
document.getElementById('sortAlphabetically').addEventListener('click',()=>{allSortMode='alphabetical';updateAllListControls();renderRows(currentItems);});
document.getElementById('sortByArea').addEventListener('click',()=>{allSortMode='area';updateAllListControls();renderRows(currentItems);});
document.getElementById('sortByKommune').addEventListener('click',()=>{allSortMode='kommune';updateAllListControls();renderRows(currentItems);});

// Logo: uygulamayı ilk açılış durumuna döndür.
function resetKortDKHome(){
  document.getElementById('clear').click();
  document.getElementById('q').value='';
  document.getElementById('suggestions').style.display='none';
  document.getElementById('error').hidden=true;
  window.scrollTo({top:0,behavior:'smooth'});
  setTimeout(()=>{ if(map) map.invalidateSize(true); },350);
}
const brand=document.getElementById('brand');
if(brand){
  brand.addEventListener('click',resetKortDKHome);
  brand.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();resetKortDKHome();}});
}

document.getElementById('backToTop').addEventListener('click',()=>{window.scrollTo({top:0,behavior:'smooth'});});
document.getElementById('navigate').addEventListener('click',()=>{
  if(!selected)return;
  // Tam adres bulunduysa navigasyona ev numarasını içeren adresi gönder.
  // Normal posta kodu sonuçlarında mevcut davranış korunur.
  const target=selected.navigationAddress || `${selected.zip} ${selected.city}, Denmark`;
  const destination=`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}&travelmode=driving`;
  if(window.AppInventor && window.AppInventor.setWebViewString){
    window.AppInventor.setWebViewString(destination);
  }else{
    // Android WebView: navigate the current WebView so the native client can
    // hand the Google Maps URL to the external Maps/browser app.
    window.location.href = destination;
  }
});
document.getElementById('clear').addEventListener('click',()=>{
  document.getElementById('q').value='';document.getElementById('result').style.display='none';const streetPanel=document.getElementById('resultStreetPanel');if(streetPanel){streetPanel.replaceChildren();streetPanel.style.display='none';}document.getElementById('municipalityPanel').hidden=true;document.getElementById('municipalityPanel').style.display='none';document.getElementById('smallPlaceNote').style.display='none';
  document.getElementById('error').hidden=true;selected=null;currentItems=[];allMode=false;updateAllListControls();
  document.getElementById('rows').innerHTML='';document.getElementById('count').textContent='';
  document.getElementById('listTitle').textContent='Alle postnumre';document.getElementById('listPanel').style.display='none';refreshBackToTopVisibility();
  document.getElementById('all').textContent='Vis alle postnumre i Danmark';
  document.getElementById('listHint').textContent='Listen er lukket, indtil du søger eller vælger “Vis alle postnumre i Danmark”.';
  markers.forEach(m=>map.removeLayer(m));markers.clear();updateMapLayers();if(mapInfoControl)mapInfoControl.update(null);map.setMaxBounds(mainlandBounds);map.fitBounds(mainlandBounds.pad(-0.055),{padding:[0,0],maxZoom:10});
});

// Direkte SEO-links: /postnummer/8000 åbner automatisk postnummeret.
function kortdkApplyPageMetadata(post){
  document.title=post?`${post.zip} ${post.city} – postnummer, kommune og region | Kort DK`:'Kort DK – Danmarks postnumre';
  const meta=document.querySelector('meta[name="description"]');
  if(meta)meta.content=post?`Find postnummer ${post.zip} for ${post.city}. Se kommune ${post.kommune||''}, region ${post.region||''} og placeringen på Kort DK.`:'Find danske postnumre, postbyer, kommuner og regioner på Kort DK.';
  const canonical=document.getElementById('kortdkCanonical');
  if(canonical)canonical.href=post?`https://kortdk.dk/postnummer/${post.zip}`:'https://kortdk.dk/';
}
function kortdkLoadDirectPostcode(){
  // Direct city/search links: /?search=Aarhus opens the existing KortDK search UI.
  const querySearch=new URLSearchParams(location.search).get('search');
  if(querySearch && querySearch.trim()){
    const searchField=document.getElementById('q');
    searchField.value=querySearch.trim();
    search().then(()=>{if(map)setTimeout(()=>map.invalidateSize(true),250);})
      .catch(e=>console.warn('Direkte søgning kunne ikke indlæses:',e));
    return;
  }
  const pathMatch=location.pathname.match(/^\/postnummer\/(\d{4})\/?$/);
  const queryZip=new URLSearchParams(location.search).get('postnummer');
  const zip=(pathMatch&&pathMatch[1])||(queryZip&&/^\d{4}$/.test(queryZip)?queryZip:null);
  if(!zip)return;
  const post=places.find(x=>String(x.zip)===zip);
  if(!post)return;
  document.getElementById('q').value=zip;
  search().then(()=>{
    const exact=places.find(x=>String(x.zip)===zip);
    if(!exact)return;
    select(exact,false,false,true);
    document.getElementById('q').value=zip;
    kortdkApplyPageMetadata(exact);
    if(map)setTimeout(()=>map.invalidateSize(true),250);
  }).catch(e=>console.warn('Direkte postnummer kunne ikke indlæses:',e));
}
window.addEventListener('popstate',kortdkLoadDirectPostcode);
kortdkApplyPageMetadata(null);
kortdkLoadDirectPostcode();
