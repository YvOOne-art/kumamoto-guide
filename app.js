import {
  TRIP_META,
  HOTELS,
  PARKING_ZONES,
  DAYS,
  HTB_GUIDE,
  TOLLS_AND_KEP,
  CHECKLIST,
} from './data.js';
import { PARK_GUIDES } from './maps.js';

// ===== Helpers =====
const TEAM_ICONS = {
  shiba: 'icons/dog.png',
  monkey: 'icons/monkey.png',
  whale: 'icons/wheel.png',
  bear: 'icons/bear.png',
};

const DAY_THEMES = {
  1: 'icons/days/0112.png',
  2: 'icons/days/0113.png',
  3: 'icons/days/0114.png',
  4: 'icons/days/0115.png',
  5: 'icons/days/0116.png',
  6: 'icons/days/0117.png',
  7: 'icons/days/0118.png',
  8: 'icons/days/0119.png',
  9: 'icons/days/0120.png',
  10: 'icons/days/0121.png',
  11: 'icons/days/0122.png',
  12: 'icons/days/0123.png',
};

// ===== Daily Weather Metadata (Live Open-Meteo 16-day + Jan Historical Fallback + Official JMA Links) =====
const DAY_WEATHER_META = {
  1: { area: '熊本市', lat: 32.803, lon: 130.708, jma: '430000', zone: 'city', refMin: 2, refMax: 11, refRain: 20, refIcon: '🌤️', refDesc: '晴時多雲' },
  2: { area: '熊本市', lat: 32.803, lon: 130.708, jma: '430000', zone: 'city', refMin: 2, refMax: 11, refRain: 20, refIcon: '🌤️', refDesc: '晴時多雲' },
  3: { area: '蘆北・八代', lat: 32.302, lon: 130.495, jma: '430000', zone: 'coast', refMin: 3, refMax: 12, refRain: 25, refIcon: '⛅', refDesc: '多雲・海風明顯' },
  4: { area: '上天草', lat: 32.517, lon: 130.422, jma: '430000', zone: 'coast', refMin: 4, refMax: 12, refRain: 25, refIcon: '⛅', refDesc: '海邊微風' },
  5: { area: '高千穗山區', lat: 32.712, lon: 131.308, jma: '450000', zone: 'mountain', refMin: 0, refMax: 8, refRain: 30, refIcon: '🌥️', refDesc: '山區偏冷' },
  6: { area: '柳川・鳥栖', lat: 33.163, lon: 130.406, jma: '400000', zone: 'river', refMin: 2, refMax: 10, refRain: 25, refIcon: '🌤️', refDesc: '水岸偏涼' },
  7: { area: '武雄・西海', lat: 33.195, lon: 130.022, jma: '410000', zone: 'coast', refMin: 3, refMax: 11, refRain: 30, refIcon: '⛅', refDesc: '多雲偏涼' },
  8: { area: '豪斯登堡', lat: 33.086, lon: 129.787, jma: '420000', zone: 'night', refMin: 4, refMax: 11, refRain: 30, refIcon: '🌤️', refDesc: '港灣夜間冷' },
  9: { area: '長崎西海', lat: 32.987, lon: 129.779, jma: '420000', zone: 'hill', refMin: 4, refMax: 11, refRain: 30, refIcon: '⛅', refDesc: '山丘微涼' },
  10: { area: '武雄・熊本', lat: 33.195, lon: 130.022, jma: '410000', zone: 'indoor', refMin: 2, refMax: 11, refRain: 25, refIcon: '🌤️', refDesc: '多雲時晴' },
  11: { area: '熊本市區', lat: 32.803, lon: 130.708, jma: '430000', zone: 'arcade', refMin: 2, refMax: 11, refRain: 25, refIcon: '🌤️', refDesc: '晴時多雲' },
  12: { area: '熊本市', lat: 32.803, lon: 130.708, jma: '430000', zone: 'city', refMin: 2, refMax: 11, refRain: 20, refIcon: '🌤️', refDesc: '晴時多雲' },
};

const weatherCache = new Map(); // key: "lat,lon" => { dateStr => { min, max, rain, code } }
const weatherFetching = new Set();

function wmoToDisplay(code) {
  if (code === 0) return { icon: '☀️', desc: '晴朗' };
  if (code <= 2) return { icon: '🌤️', desc: '晴時多雲' };
  if (code === 3) return { icon: '☁️', desc: '陰天' };
  if (code === 45 || code === 48) return { icon: '🌫️', desc: '起霧' };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { icon: '🌧️', desc: '有雨' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: '❄️', desc: '降雪' };
  if (code >= 95) return { icon: '⛈️', desc: '雷雨' };
  return { icon: '⛅', desc: '多雲' };
}

function getWeatherAdvice(minC, maxC, rainPct, zone, wmoCode) {
  const isSnow = wmoCode !== null && ((wmoCode >= 71 && wmoCode <= 77) || wmoCode === 85 || wmoCode === 86);
  let cloth = '洋蔥式＋輕羽絨（早晚涼）';
  if (isSnow || minC <= 1 || maxC <= 8 || zone === 'mountain') {
    cloth = '保暖羽絨＋發熱衣・毛帽手套';
  } else if (zone === 'night') {
    cloth = '保暖外套＋圍巾毛帽（夜間賞燈冷）';
  } else if (zone === 'coast' || zone === 'river') {
    cloth = '洋蔥式＋防風外套（海風／水岸涼）';
  } else if (zone === 'indoor' || zone === 'arcade') {
    cloth = '好穿脫洋蔥式（室內暖氣較暖）';
  } else if (maxC >= 15) {
    cloth = '薄長袖＋防風外套（早晚偏涼）';
  }

  let rain = '暫免雨具（輕便傘備用）';
  if (rainPct >= 50 || isSnow || (wmoCode !== null && wmoCode >= 51)) {
    rain = '必帶折疊傘／推車雨罩';
  } else if (rainPct >= 30) {
    rain = '建議備折疊傘';
  }
  return { cloth, rain };
}

function getDayWeatherInfo(day) {
  const meta = DAY_WEATHER_META[day.dayNumber];
  if (!meta) return null;
  const key = `${meta.lat},${meta.lon}`;
  const jmaUrl = `https://www.jma.go.jp/bosai/forecast/#area_type=offices&area_code=${meta.jma}`;

  // Trigger async live fetch once per coordinate pair
  if (!weatherCache.has(key) && !weatherFetching.has(key)) {
    fetchLiveWeatherForCoord(meta.lat, meta.lon);
  }

  const liveMap = weatherCache.get(key);
  const live = liveMap ? liveMap[day.date] : null;
  if (live) {
    const disp = wmoToDisplay(live.code);
    const advice = getWeatherAdvice(live.min, live.max, live.rain, meta.zone, live.code);
    return {
      isLive: true,
      area: meta.area,
      icon: disp.icon,
      desc: disp.desc,
      min: live.min,
      max: live.max,
      rain: live.rain,
      cloth: advice.cloth,
      rainAdvice: advice.rain,
      jmaUrl,
    };
  }

  const advice = getWeatherAdvice(meta.refMin, meta.refMax, meta.refRain, meta.zone, null);
  return {
    isLive: false,
    area: meta.area,
    icon: meta.refIcon,
    desc: meta.refDesc,
    min: meta.refMin,
    max: meta.refMax,
    rain: meta.refRain,
    cloth: advice.cloth,
    rainAdvice: advice.rain,
    jmaUrl,
  };
}

async function fetchLiveWeatherForCoord(lat, lon) {
  const key = `${lat},${lon}`;
  if (weatherFetching.has(key)) return;
  weatherFetching.add(key);

  const storageKey = `kumamoto_wx_${key}`;
  try {
    const cachedRaw = sessionStorage.getItem(storageKey);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw);
      if (Date.now() - parsed.ts < 3600 * 1000) {
        weatherCache.set(key, parsed.data);
        weatherFetching.delete(key);
        if (state.activeTab === 'itinerary') renderItinerary();
        return;
      }
    }
  } catch {
    // ignore storage errors
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FTokyo&forecast_days=16`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('wx fetch failed');
    const json = await res.json();
    const map = {};
    const times = json.daily?.time || [];
    for (let i = 0; i < times.length; i++) {
      map[times[i]] = {
        code: json.daily.weather_code?.[i] ?? 1,
        max: Math.round(json.daily.temperature_2m_max?.[i] ?? 11),
        min: Math.round(json.daily.temperature_2m_min?.[i] ?? 3),
        rain: Math.round(json.daily.precipitation_probability_max?.[i] ?? 20),
      };
    }
    weatherCache.set(key, map);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ ts: Date.now(), data: map }));
    } catch {
      // ignore
    }
    if (state.activeTab === 'itinerary') renderItinerary();
  } catch {
    weatherCache.set(key, {});
  } finally {
    weatherFetching.delete(key);
  }
}

const TYPE_LABELS = {
  flight: '✈️ 航班',
  spot: '🎡 景點',
  food: '🍽️ 餐廳美食',
  hotel: '🏨 住宿',
  shop: '🛍️ 採買',
  activity: '🚤 體驗',
  transport: '🚌 集合',
};

function teamIconHtml(teamId, small = false) {
  const src = TEAM_ICONS[teamId];
  return src ? `<img class="${small ? 'team-icon-sm' : 'team-icon'}" src="${src}" alt="" />` : '';
}

function uiIconHtml(name, small = false) {
  return `<img class="${small ? 'ui-icon-sm' : 'ui-icon'}" src="icons/${name}.png" alt="" />`;
}

function gmapsPlaceUrl(q) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

function gmapsDirUrl(q) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}&travelmode=driving`;
}

function gmapsNearbyParkingUrl(q, flatOnly = false) {
  const clean = q.replace(/\s*(駐車場|コインパーキング)\s*$/g, '').trim();
  const suffix = flatOnly ? ' コインパーキング 平面駐車場' : ' 駐車場';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(clean + suffix)}`;
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ===== JST Time Helpers =====
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

function parseJst(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr}:00+09:00`).getTime();
}

function getJstParts(ms) {
  const d = new Date(ms + JST_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hour = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  return {
    dateStr: `${year}-${month}-${day}`,
    displayDate: `${year}/${month}/${day} (${weekdays[d.getUTCDay()]})`,
    shortDisplay: `${Number(month)}/${Number(day)} ${hour}:${min}`,
    timeStr: `${hour}:${min}`,
  };
}

function shortDateNoZero(shortDate) {
  const [m, d] = shortDate.split('/');
  return `${Number(m)}/${Number(d)}`;
}

function durationText(start, end) {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) return '';
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h && m) return `約 ${h} 小時 ${m} 分`;
  if (h) return `約 ${h} 小時`;
  return `約 ${m} 分`;
}

function formatCountdown(diffMs) {
  if (diffMs <= 0) return '進行中';
  const mins = Math.ceil(diffMs / 60000);
  if (mins < 60) return `${mins} 分後`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs < 24) return rem ? `${hrs}h${rem}m 後` : `${hrs} 小時後`;
  return `${Math.floor(hrs / 24)} 天後`;
}

// ===== State =====
const state = {
  activeTab: 'itinerary', // itinerary | maps | parking | overview
  activeParkId: 'htb',
  selectedTeam: localStorage.getItem('kumamoto_team') || 'all',
  selectedDayNum: null,
  pastMode: localStorage.getItem('kumamoto_past_mode') || 'hide', // hide | dim | all
  selectedCategory: 'all', // all | spot | food
  simulatedMs: null,
  showPastInDay: false,
  parkingSubTab: 'hotels',
  parkingFilterText: '',
  htbFilter: 'all',
  checkedItems: new Set(JSON.parse(localStorage.getItem('kumamoto_checklist') || '[]')),
};

function getNowMs() {
  return state.simulatedMs !== null ? state.simulatedMs : Date.now();
}

// ===== Team Hard-Filtering =====
function getVisibleDaysForTeam(teamId) {
  return DAYS.filter((day) => teamId === 'all' || day.teamsActive.includes(teamId)).map((day) => ({
    ...day,
    items: day.items.filter((it) => teamId === 'all' || !it.onlyTeams || it.onlyTeams.includes(teamId)),
    teamEvents: (day.teamEvents || []).filter((ev) => teamId === 'all' || ev.teamId === teamId),
  }));
}

function computeScheduleStatus(nowMs, visibleDays) {
  const jstNow = getJstParts(nowMs);
  const todayStr = jstNow.dateStr;
  const dayStatusMap = new Map();
  const stopStatusMap = new Map();
  let focusDayNum = null;
  let focusStopId = null;

  for (const day of visibleDays) {
    dayStatusMap.set(day.dayNumber, day.date < todayStr ? 'past' : day.date === todayStr ? 'today' : 'upcoming');
    for (const item of day.items) {
      const startMs = parseJst(day.date, item.startTime);
      const endMs = parseJst(day.date, item.endTime);
      const status = nowMs >= endMs ? 'past' : nowMs >= startMs ? 'ongoing' : 'upcoming';
      stopStatusMap.set(item.id, { status, startMs, endMs });
      if (!focusStopId && (status === 'ongoing' || status === 'upcoming')) {
        focusStopId = item.id;
        focusDayNum = day.dayNumber;
      }
    }
  }

  if (!focusDayNum && visibleDays.length > 0) {
    focusDayNum = visibleDays[visibleDays.length - 1].dayNumber;
  }

  return { jstNow, dayStatusMap, stopStatusMap, focusDayNum, focusStopId };
}

function ensureSelectedDay(visibleDays, focusDayNum) {
  if (!visibleDays.some((d) => d.dayNumber === state.selectedDayNum)) {
    state.selectedDayNum = focusDayNum || visibleDays[0]?.dayNumber || 1;
    state.showPastInDay = false;
  }
}

// ===== Render Header Clock & Simulation Bar =====
function renderHeaderClock() {
  const jst = getJstParts(getNowMs());
  const clockBtn = document.getElementById('clockBtn');
  const simBar = document.getElementById('simBar');

  if (state.simulatedMs !== null) {
    clockBtn.classList.add('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>模擬 ${jst.shortDisplay}</span>`;
    simBar.hidden = false;
    document.getElementById('simBarText').textContent =
      `⏱️ 模擬時間中：${jst.displayDate} ${jst.timeStr}（日本時間 JST）`;
  } else {
    clockBtn.classList.remove('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>日本 ${jst.shortDisplay}</span>`;
    simBar.hidden = true;
  }
}

// ===== TAB 1: Warm-Yellow Notebook Timeline =====
function renderItinerary() {
  const nowMs = getNowMs();
  const visibleDays = getVisibleDaysForTeam(state.selectedTeam);
  const schedule = computeScheduleStatus(nowMs, visibleDays);
  ensureSelectedDay(visibleDays, schedule.focusDayNum);
  renderHeaderClock();

  // Sync team, past mode & category buttons
  document.querySelectorAll('[data-action="set-team"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.team === state.selectedTeam);
  });
  document.querySelectorAll('[data-action="set-past-mode"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.pastMode);
  });
  document.querySelectorAll('[data-action="set-category"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cat === state.selectedCategory);
  });
  const foodBtn = document.getElementById('foodOnlyBtn');
  foodBtn.classList.toggle('food-active', state.selectedCategory === 'food');

  // 1. Horizontal Connected Circle Date Timeline (NOT Sticky)
  const track = document.getElementById('dateTimelineTrack');
  track.innerHTML = visibleDays
    .map((d) => {
      const ds = schedule.dayStatusMap.get(d.dayNumber);
      const cls = [
        'dt-node',
        ds === 'past' ? 'is-past' : '',
        ds === 'today' ? 'is-today' : '',
        d.dayNumber === state.selectedDayNum ? 'selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button type="button" class="${cls}" data-action="select-day" data-day="${d.dayNumber}" role="tab" aria-selected="${d.dayNumber === state.selectedDayNum}">
          <span class="dt-circle"></span>
          <span class="dt-date">${shortDateNoZero(d.shortDate)}</span>
          <span class="dt-week">週${d.weekday}</span>
        </button>
      `;
    })
    .join('');

  const selNode = track.querySelector('.dt-node.selected');
  if (selNode) selNode.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });

  // 2. Active Day & Jump-Back Button
  const day = visibleDays.find((d) => d.dayNumber === state.selectedDayNum);
  if (!day) return;

  const jumpFocusBtn = document.getElementById('jumpFocusBtn');
  if (schedule.focusDayNum && schedule.focusDayNum !== day.dayNumber) {
    jumpFocusBtn.hidden = false;
    jumpFocusBtn.dataset.day = schedule.focusDayNum;
  } else {
    jumpFocusBtn.hidden = true;
  }

  // 3. Taped Day Summary Card (With Hotel Nav + Parking)
  const activeHotelNav =
    day.dayNumber === 11 && state.selectedTeam === 'shiba'
      ? { label: '阿蘇熊本機場（柴犬組返台）', mapQuery: '阿蘇くまもと空港', btnText: '✈️ 導航機場', isAirport: true }
      : day.hotelNav;

  const teamEventsHtml = (day.teamEvents || [])
    .map((ev) => `<span class="team-sticker ${ev.teamId}">${teamIconHtml(ev.teamId, true)} ${escapeHtml(ev.label)}</span>`)
    .join('');

  const dayIconSrc = DAY_THEMES[day.dayNumber] || `icons/days/${day.shortDate.replace('/', '')}.png`;
  const wx = getDayWeatherInfo(day);
  const weatherRowHtml = wx
    ? `<div class="taped-weather-row">
         <div class="weather-main-line">
           <span class="weather-left">
             <span>${wx.icon} ${escapeHtml(wx.area)} ${wx.min}°–${wx.max}°C · ${escapeHtml(wx.desc)} · 降雨 ${wx.rain}%</span>
             <span class="weather-src-tag ${wx.isLive ? 'live' : ''}">${wx.isLive ? '即時預報' : '1月參考'}</span>
           </span>
           <a class="weather-ext-link" href="${wx.jmaUrl}" target="_blank" rel="noopener">氣象廳預報 ↗</a>
         </div>
         <div class="weather-advice-line">
           <span>🧥 ${escapeHtml(wx.cloth)}</span>
           <span>☂️ ${escapeHtml(wx.rainAdvice)}</span>
         </div>
       </div>`
    : '';

  document.getElementById('tapedDayCard').innerHTML = `
    <div class="taped-card-wrap">
      <div class="washi-tape" aria-hidden="true"></div>
      <div class="taped-card">
        <div class="taped-top">
          <div class="day-icon-tile">
            <img src="${dayIconSrc}" alt="Day ${day.dayNumber} 插畫" width="64" height="64" />
          </div>
          <div class="taped-info">
            <div class="taped-kicker">
              <span>Day ${day.dayNumber} · ${escapeHtml(day.area)}</span>
              ${day.urgentBadge ? `<span class="tl-pill live">⏰ ${escapeHtml(day.urgentBadge)}</span>` : ''}
              ${teamEventsHtml}
            </div>
            <h2 class="taped-title">${escapeHtml(day.title)}</h2>
          </div>
        </div>
        ${weatherRowHtml}
        ${
          activeHotelNav
            ? `<div class="taped-hotel-row">
                 <span class="taped-hotel-text">${activeHotelNav.isAirport ? '✈️' : '🏨'} ${escapeHtml(activeHotelNav.label)}</span>
                 <div class="taped-hotel-btns">
                   <a class="hotel-mini-btn nav" href="${gmapsDirUrl(activeHotelNav.mapQuery)}" target="_blank" rel="noopener">🧭 導航飯店</a>
                   ${
                     activeHotelNav.parkingZoneId
                       ? `<button type="button" class="hotel-mini-btn" data-action="open-zone-modal" data-zone-id="${activeHotelNav.parkingZoneId}" aria-label="飯店周邊停車">${uiIconHtml('parking', true)} 停車</button>`
                       : activeHotelNav.parkingFree
                         ? `<span class="tl-pill" style="background:var(--free-soft);color:var(--free);border-color:var(--free);">免費停車</span>`
                         : ''
                   }
                 </div>
               </div>`
            : ''
        }
      </div>
    </div>
  `;

  // 4. Filter Items (Category)
  let items = day.items;
  if (state.selectedCategory === 'food') items = items.filter((it) => it.type === 'food');
  else if (state.selectedCategory === 'spot') items = items.filter((it) => it.type !== 'food');

  const pastItems = items.filter((it) => schedule.stopStatusMap.get(it.id)?.status === 'past');
  const activeItems = items.filter((it) => schedule.stopStatusMap.get(it.id)?.status !== 'past');
  const shouldHidePast =
    state.pastMode === 'hide' && pastItems.length > 0 && activeItems.length > 0 && !state.showPastInDay;

  document.getElementById('pastStopsBar').innerHTML =
    state.pastMode === 'hide' && pastItems.length > 0 && activeItems.length > 0
      ? `<button type="button" class="past-pill-btn" data-action="toggle-past-day">
           <span>🕰️ ${state.showPastInDay ? '隱藏' : '展開查看'}今日已結束的 ${pastItems.length} 個行程</span>
           <span>${state.showPastInDay ? '▴' : '▾'}</span>
         </button>`
      : '';

  const shown = shouldHidePast ? activeItems : items;

  // 5. Render Minimal Vertical Dotted Timeline
  const timeline = document.getElementById('vTimeline');
  if (shown.length === 0) {
    timeline.innerHTML = `<div class="nb-card" style="text-align:center;color:var(--ink-muted);">今日無符合篩選條件的行程。</div>`;
    return;
  }

  timeline.innerHTML = shown
    .map((item, idx) => {
      const meta = schedule.stopStatusMap.get(item.id);
      const isFocus = item.id === schedule.focusStopId;
      const isOngoing = meta?.status === 'ongoing';
      const isPast = meta?.status === 'past' && state.pastMode !== 'all';
      const isFood = item.type === 'food';

      let transitHtml = '';
      if (item.driveBubble && idx > 0) {
        const modeLabel = item.type === 'flight' ? '✈️ 機場移動' : '🚗 自駕';
        transitHtml = `
          <div class="tl-transit">
            <span class="tl-transit-dot" aria-hidden="true"></span>
            <div class="tl-transit-content">
              <span class="transit-badge">${modeLabel}</span>
              <span>${escapeHtml(item.driveBubble)}</span>
            </div>
          </div>
        `;
      }

      const rowCls = [
        'tl-row',
        isFood ? 'is-food' : '',
        isOngoing ? 'is-ongoing' : isFocus ? 'is-focus' : '',
        isPast ? 'is-past' : '',
      ]
        .filter(Boolean)
        .join(' ');

      const dur = durationText(item.startTime, item.endTime);
      const brief = item.highlights?.[0] || item.openHours || '';

      const cornerBtns = item.hideActions
        ? ''
        : `<div class="tl-corner-btns">
             <a class="corner-ico-btn nav" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener" data-stop-bubble="1" aria-label="Google 導航 ${escapeHtml(item.locationName)}" title="Google Maps 導航">🧭</a>
             <button type="button" class="corner-ico-btn park" data-action="open-parking-modal" data-stop-id="${item.id}" data-stop-bubble="1" aria-label="附近停車場" title="附近停車場"><img src="icons/parking.png" alt="" /></button>
             ${
               item.parkGuideId
                 ? `<button type="button" class="corner-ico-btn map" data-action="open-park-guide" data-park="${item.parkGuideId}" data-stop-bubble="1" aria-label="場內地圖" title="場內地圖"><img src="icons/map.png" alt="" /></button>`
                 : ''
             }
           </div>`;

      return `
        ${transitHtml}
        <div class="${rowCls}">
          <div class="tl-rail">
            <span class="tl-time">${escapeHtml(item.startTime)}</span>
            <span class="tl-dot" aria-hidden="true"></span>
          </div>
          <article class="tl-card" data-action="open-stop-modal" data-stop-id="${item.id}">
            <div class="tl-card-head">
              <div class="tl-card-title-wrap">
                <span class="tl-title">${escapeHtml(item.title)}</span>
              </div>
              ${cornerBtns}
            </div>
            <div class="tl-meta-line">
              ${dur ? `<span>🕒 ${dur}</span>` : ''}
              ${idx === 0 && item.driveBubble ? `<span>🚗 ${escapeHtml(item.driveBubble)}</span>` : ''}
              ${isFood ? `<span class="tl-pill food">🍽️ ${escapeHtml(item.mealSlot || '餐廳')}</span>` : ''}
              ${item.teamTag ? `<span class="team-sticker ${item.teamRef || 'shiba'}" style="padding:1px 7px;font-size:10.5px;">${teamIconHtml(item.teamRef || 'shiba', true)} ${escapeHtml(item.teamTag)}</span>` : ''}
              ${isOngoing ? `<span class="tl-pill live">🔴 進行中</span>` : isFocus ? `<span class="tl-pill next">✨ ${formatCountdown(meta.startMs - nowMs)}</span>` : ''}
              ${item.familyAlert ? `<span class="tl-pill baby">👶 親子提醒</span>` : ''}
            </div>
            ${brief ? `<p class="tl-brief">${escapeHtml(brief)}</p>` : ''}
          </article>
        </div>
      `;
    })
    .join('');
}

// ===== TAB 2: Five Park Maps, Routes & Shows (All Features Preserved!) =====
function renderParksView() {
  const switcher = document.getElementById('parkSwitcher');
  switcher.innerHTML = PARK_GUIDES.map(
    (p) => `
    <button type="button" class="park-tab-btn ${p.id === state.activeParkId ? 'active' : ''}" data-action="select-park" data-park="${p.id}">
      ${escapeHtml(p.tabLabel)}
    </button>
  `
  ).join('');

  const park = PARK_GUIDES.find((p) => p.id === state.activeParkId) || PARK_GUIDES[0];
  const content = document.getElementById('parkGuideContent');

  let htbDetailHtml = '';
  if (park.hasHtbDetail) {
    const f = state.htbFilter;
    const filterFn = (item) => f === 'all' || (item.tags && item.tags.includes(f));
    const miffyList = HTB_GUIDE.miffyCore.filter(filterFn);
    const friendlyList = HTB_GUIDE.friendlyAttractions.filter(filterFn);

    htbDetailHtml = `
      <div class="nb-card" style="margin-top:14px;">
        <h3>🐰 豪斯登堡 95cm × 米飛兔主場身高攻略</h3>
        <div class="cat-row" style="margin:8px 0 12px;">
          <button type="button" class="mini-nb-btn ${f === 'all' ? 'active' : ''}" data-action="set-htb-filter" data-filter="all">全部設施</button>
          <button type="button" class="mini-nb-btn ${f === '95cmOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="95cmOK">✅ 95cm 可玩</button>
          <button type="button" class="mini-nb-btn ${f === 'babyOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="babyOK">👶 9M 嫩嬰 OK</button>
          <button type="button" class="mini-nb-btn ${f === 'indoor' ? 'active' : ''}" data-action="set-htb-filter" data-filter="indoor">🏠 全室內暖氣</button>
        </div>
        <div class="grid-2" style="margin-bottom:14px;">
          ${miffyList
            .map(
              (m) => `
            <div class="parking-lot-card">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                  <strong style="font-size:14.5px;">${escapeHtml(m.name)}</strong>
                  <span class="tl-pill next">${escapeHtml(m.badge)}</span>
                </div>
                <div style="font-size:12px;font-weight:800;color:var(--yellow-deep);margin-bottom:4px;">限制：${escapeHtml(m.limit)}</div>
                <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(m.tip)}</p>
              </div>
              <div class="nb-btn-row" style="margin-top:4px;">
                <a class="nb-pill-btn yellow" href="${gmapsPlaceUrl(m.mapQuery)}" target="_blank" rel="noopener">📍 園內地圖</a>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="grid-2">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <strong style="font-size:14px;">🎡 搭配暢玩（95cm 友善）</strong>
            ${friendlyList
              .map(
                (a) => `
              <div class="parking-lot-card" style="padding:10px;">
                <div style="font-weight:900;font-size:13.5px;">${escapeHtml(a.name)}</div>
                <div style="font-size:12px;color:var(--nav-teal);font-weight:700;">${escapeHtml(a.limit)}</div>
                <div style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(a.tip)}</div>
              </div>
            `
              )
              .join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <strong style="font-size:14px;color:var(--coral-live);">🚫 先避雷：95cm 不能玩（大孩子分組玩）</strong>
            ${HTB_GUIDE.skipFor95cm
              .map(
                (s) => `
              <div style="padding:10px;border:1.8px solid var(--feat-list);border-radius:13px;background:var(--feat-list-soft);">
                <div style="font-weight:900;font-size:13.5px;color:var(--ink);">${escapeHtml(s.name)}</div>
                <div style="font-size:12px;font-weight:800;color:var(--coral-live);">${escapeHtml(s.limit)}</div>
                <div style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(s.tip)}</div>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  content.innerHTML = `
    <div class="nb-card" style="background:var(--yellow-pale);margin-bottom:14px;">
      <div style="font-size:12px;font-weight:800;color:var(--ink-muted);margin-bottom:3px;">${escapeHtml(park.dayTag)}</div>
      <h3 style="font-size:18px;margin-bottom:4px;">${escapeHtml(park.title)}</h3>
      <p style="font-size:13px;color:var(--ink-soft);margin-bottom:11px;">${escapeHtml(park.subtitle)}</p>
      <div class="nb-btn-row">
        <a class="nb-pill-btn sage" href="${park.officialMapUrl}" target="_blank" rel="noopener">🌐 ${escapeHtml(park.officialMapLabel)}</a>
        <a class="nb-pill-btn yellow" href="${gmapsDirUrl(park.mapQuery)}" target="_blank" rel="noopener">🧭 導航至此園區</a>
        <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(park.parkingQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 附近停車場</a>
      </div>
    </div>

    <div class="park-svg-frame">
      <div style="font-size:12.5px;font-weight:800;color:var(--ink-soft);margin:2px 6px 8px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <span>${uiIconHtml('map', true)} 園區手繪動線示意圖（照編號 ① ➔ ② ➔ ③ ➔ ④ 順遊！）</span>
        <span style="color:var(--yellow-deep);">手機可雙指縮放細看</span>
      </div>
      ${park.svgMap}
    </div>

    <div class="grid-2">
      <div class="nb-card">
        <h3>🎭 必看表演與互動時間表</h3>
        <div style="display:flex;flex-direction:column;gap:9px;margin-top:8px;">
          ${park.shows
            .map(
              (sh) => `
            <div class="show-card">
              <span class="tl-pill next" style="margin-bottom:4px;">⏰ ${escapeHtml(sh.time)}</span>
              <div style="font-weight:900;font-size:14px;margin-bottom:2px;">${escapeHtml(sh.name)}</div>
              <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(sh.note)}</p>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="nb-note-box" style="margin-top:11px;margin-bottom:0;">💡 ${escapeHtml(park.tips)}</div>
      </div>

      <div class="nb-card">
        <h3>🚶‍♂️ 15 人親子建議逛法動線</h3>
        <div style="display:flex;flex-direction:column;gap:9px;margin-top:8px;">
          ${park.routeSteps
            .map(
              (rs) => `
            <div class="route-step-card">
              <span class="route-step-num">${escapeHtml(rs.step)}</span>
              <div>
                <div style="font-weight:900;font-size:13.5px;margin-bottom:2px;">${escapeHtml(rs.title)}</div>
                <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(rs.desc)}</p>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    ${htbDetailHtml}
  `;
}

// ===== TAB 3: Parking Finder (All Features Preserved!) =====
function renderParkingView() {
  const container = document.getElementById('parkingContent');
  const queryText = state.parkingFilterText.trim().toLowerCase();

  const hotelZonesHtml = PARKING_ZONES.map((zone) => {
    const filteredLots = zone.lots.filter(
      (lot) =>
        !queryText ||
        zone.title.toLowerCase().includes(queryText) ||
        zone.hotelName.toLowerCase().includes(queryText) ||
        lot.name.toLowerCase().includes(queryText) ||
        lot.note.toLowerCase().includes(queryText)
    );
    if (queryText && filteredLots.length === 0) return '';

    return `
      <div class="nb-card" style="margin-bottom:14px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <div>
            <span class="tl-pill next" style="margin-bottom:4px;">${escapeHtml(zone.dates)}</span>
            <h3>🏨 ${escapeHtml(zone.title)} — ${escapeHtml(zone.hotelName)}</h3>
          </div>
          <div class="nb-btn-row" style="flex:0 0 auto;">
            <a class="nb-pill-btn yellow" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 搜周邊</a>
            <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 搜平面場</a>
          </div>
        </div>
        <p style="font-size:13px;color:var(--ink-soft);margin-bottom:12px;">${escapeHtml(zone.summary)}</p>
        <div class="grid-2">
          ${filteredLots
            .map(
              (lot) => `
            <div class="parking-lot-card">
              <div>
                <div style="font-weight:900;font-size:14px;">${escapeHtml(lot.name)}</div>
                <div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">📍 ${escapeHtml(lot.address)}</div>
                <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
                <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(lot.note)}</p>
              </div>
              <div class="nb-btn-row">
                <a class="nb-pill-btn" href="${gmapsPlaceUrl(lot.mapQuery)}" target="_blank" rel="noopener">📍 地圖</a>
                <a class="nb-pill-btn yellow" href="${gmapsDirUrl(lot.mapQuery)}" target="_blank" rel="noopener">🧭 導航此場</a>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  })
    .filter(Boolean)
    .join('');

  const allStops = DAYS.flatMap((day) => day.items.map((item) => ({ day, item }))).filter(({ day, item }) => {
    if (!queryText) return true;
    return (
      item.title.toLowerCase().includes(queryText) ||
      item.locationName.toLowerCase().includes(queryText) ||
      day.area.toLowerCase().includes(queryText) ||
      (item.parkingSummary || '').toLowerCase().includes(queryText)
    );
  });

  const attractionsHtml = `
    <div class="grid-2">
      ${allStops
        .map(({ day, item }) => {
          const pClass = item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';
          return `
            <div class="parking-lot-card">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                  <span class="tl-pill next">Day ${day.dayNumber}｜${day.shortDate}</span>
                  <span class="tl-pill">${TYPE_LABELS[item.type] || '📍'}</span>
                </div>
                <div style="font-weight:900;font-size:14px;margin-bottom:6px;">${escapeHtml(item.locationName)}</div>
                <div class="parking-strip ${pClass}">
                  ${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary || '點擊搜尋周邊停車場')}</span>
                </div>
              </div>
              <div class="nb-btn-row">
                <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(item.parkingQuery || item.mapQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 附近停車場</a>
                <a class="nb-pill-btn yellow" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 導航景點</a>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  document.querySelectorAll('[data-action="set-parking-tab"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.sub === state.parkingSubTab);
  });

  container.innerHTML =
    state.parkingSubTab === 'hotels'
      ? hotelZonesHtml || '<div class="nb-card">查無符合條件的停車場。</div>'
      : attractionsHtml || '<div class="nb-card">查無符合條件的景點。</div>';
}

// ===== TAB 4: Overview, Hotels, Tolls & Checklist (All Features Preserved!) =====
function renderOverviewView() {
  const container = document.getElementById('overviewContent');
  const totalCheck = CHECKLIST.reduce((acc, g) => acc + g.items.length, 0);
  const doneCheck = state.checkedItems.size;
  const pct = Math.round((doneCheck / totalCheck) * 100);

  const visibleTeams =
    state.selectedTeam === 'all'
      ? TRIP_META.teams
      : TRIP_META.teams.filter((t) => t.id === state.selectedTeam);

  container.innerHTML = `
    <div class="grid-2" style="margin-bottom:14px;">
      <div class="nb-card">
        <h3>👥 團員分批抵達與離境${state.selectedTeam !== 'all' ? '（已篩選組別）' : '（4 組 15 人）'}</h3>
        <div class="table-wrap" style="margin-top:8px;">
          <table>
            <thead><tr><th>組別</th><th>抵達</th><th>離境</th><th>備註</th></tr></thead>
            <tbody>
              ${visibleTeams
                .map(
                  (t) => `
                <tr>
                  <td><span class="team-sticker ${t.id}">${teamIconHtml(t.id)} ${escapeHtml(t.name)}</span></td>
                  <td>${escapeHtml(t.arriveLabel)}</td>
                  <td>${escapeHtml(t.departLabel)}</td>
                  <td>${escapeHtml(t.note)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="nb-card">
        <h3>✈️ 參考航班（星宇航空）</h3>
        <div style="display:flex;flex-direction:column;gap:9px;margin-top:8px;">
          ${TRIP_META.flights
            .map(
              (fl) => `
            <div class="parking-lot-card" style="padding:11px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span class="tl-pill clay">${escapeHtml(fl.direction)}</span>
                <strong style="font-family:'Plus Jakarta Sans',sans-serif;font-size:15px;">${escapeHtml(fl.code)}</strong>
              </div>
              <div style="font-size:15px;font-weight:900;">${escapeHtml(fl.route)}</div>
              <div style="font-size:13px;color:var(--ink-soft);">${escapeHtml(fl.departTime)} ➔ ${escapeHtml(fl.arriveTime)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="nb-card" style="margin-bottom:14px;">
      <h3>🏨 全程四間住宿安排</h3>
      <div class="grid-2" style="margin-top:10px;">
        ${HOTELS.map(
          (h) => `
          <div class="parking-lot-card">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                <span class="tl-pill clay">${escapeHtml(h.dates)}（${escapeHtml(h.nights)}）</span>
                <span class="tl-pill">${escapeHtml(h.region)}</span>
              </div>
              <div style="font-size:15px;font-weight:900;margin:4px 0 6px;">${escapeHtml(h.name)}</div>
              <div class="parking-strip ${h.parkingType === 'free' ? 'free' : ''}" style="margin-bottom:6px;">
                ${uiIconHtml('parking')}<span>${escapeHtml(h.parkingNote)}</span>
              </div>
              <p style="font-size:12.5px;color:var(--ink-soft);">🍳 ${escapeHtml(h.breakfastNote)}</p>
            </div>
            <div class="nb-btn-row">
              <a class="nb-pill-btn yellow" href="${gmapsDirUrl(h.mapQuery)}" target="_blank" rel="noopener">🧭 導航飯店</a>
              ${
                h.parkingZoneId
                  ? `<button type="button" class="nb-pill-btn blue" data-action="open-zone-modal" data-zone-id="${h.parkingZoneId}">${uiIconHtml('parking')} 精選停車場</button>`
                  : `<a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(h.parkingQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 飯店停車</a>`
              }
            </div>
          </div>
        `
        ).join('')}
      </div>
    </div>

    <div class="nb-card" style="margin-bottom:14px;">
      <h3>🛣️ 自駕過路費試算與 KEP 決策</h3>
      <div class="nb-note-box" style="margin:8px 0 12px;">
        <strong>💡 結論：${escapeHtml(TOLLS_AND_KEP.conclusion)}</strong>
        <ul style="margin:5px 0 0 16px;padding:0;">
          ${TOLLS_AND_KEP.details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}
        </ul>
      </div>
      <div class="table-wrap" style="margin-bottom:10px;">
        <table>
          <thead><tr><th>日期</th><th>移動路線</th><th>收費說明</th><th>單車預估</th></tr></thead>
          <tbody>
            ${TOLLS_AND_KEP.rows
              .map(
                (r) => `
              <tr>
                <td style="white-space:nowrap;font-weight:800;">${escapeHtml(r.date)}</td>
                <td>${escapeHtml(r.route)}</td>
                <td>${escapeHtml(r.note)}</td>
                <td style="white-space:nowrap;font-weight:900;color:var(--food-ink);">${escapeHtml(r.cost)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12.5px;color:var(--ink-soft);">
        <strong>自駕必做事項：</strong>
        <ul style="margin:4px 0 0 18px;padding:0;">
          ${TOLLS_AND_KEP.mustDo.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <div class="nb-card">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
        <div>
          <h3>✅ 15 人團隊出發前必辦清單</h3>
          <div style="font-size:12px;color:var(--ink-muted);font-weight:700;">已完成 ${doneCheck} / ${totalCheck} 項（${pct}%）</div>
        </div>
        <button type="button" class="mini-nb-btn" data-action="reset-checklist">重設勾選</button>
      </div>
      <div class="progress-track" style="margin-bottom:14px;">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="grid-2">
        ${CHECKLIST.map(
          (group) => `
          <div>
            <div style="font-weight:900;font-size:13.5px;margin-bottom:8px;color:var(--food-ink);">${escapeHtml(group.category)}</div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${group.items
                .map((ci) => {
                  const checked = state.checkedItems.has(ci.id);
                  return `
                    <label class="checklist-item ${checked ? 'checked' : ''}">
                      <input type="checkbox" data-action="toggle-check" data-check-id="${ci.id}" ${checked ? 'checked' : ''} />
                      <div style="flex:1;">
                        <div class="cl-text" style="font-size:13px;">${escapeHtml(ci.text)}</div>
                        ${
                          ci.mapQuery
                            ? `<a class="tl-pill next" style="margin-top:5px;" href="${gmapsPlaceUrl(ci.mapQuery)}" target="_blank" rel="noopener">📍 Google 地圖</a>`
                            : ''
                        }
                      </div>
                    </label>
                  `;
                })
                .join('')}
            </div>
          </div>
        `
        ).join('')}
      </div>
    </div>
  `;
}

// ===== Modals: Stop Details / Parking / Time Simulator =====
function openDetailModal(titleHtml, bodyHtml) {
  document.getElementById('detailModalTitle').innerHTML = titleHtml;
  document.getElementById('detailModalBody').innerHTML = bodyHtml;
  document.getElementById('detailModal').hidden = false;
}

function findStopById(stopId) {
  for (const day of DAYS) {
    const found = day.items.find((it) => it.id === stopId);
    if (found) return { day, item: found };
  }
  return null;
}

function openStopModal(stopId) {
  const found = findStopById(stopId);
  if (!found) return;
  const { item } = found;

  const altHtml =
    item.alternatives?.length
      ? `
        <div style="font-size:13px;font-weight:900;color:var(--food-ink);margin-top:4px;">🍴 備案餐廳與順遊地點</div>
        ${item.alternatives
          .map(
            (a) => `
          <div class="parking-lot-card" style="padding:10px 12px;">
            <div>
              <div style="font-weight:900;font-size:13.5px;">${escapeHtml(a.name)}</div>
              <div style="font-size:12px;color:var(--ink-soft);">${escapeHtml(a.note)}</div>
            </div>
            <div class="nb-btn-row">
              <a class="nb-pill-btn yellow" href="${gmapsDirUrl(a.mapQuery)}" target="_blank" rel="noopener">🧭 導航</a>
              <a class="nb-pill-btn" href="${gmapsPlaceUrl(a.mapQuery)}" target="_blank" rel="noopener">📍 地圖</a>
              <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(a.parkingQuery || a.mapQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking', true)} 停車</a>
            </div>
          </div>
        `
          )
          .join('')}
      `
      : '';

  openDetailModal(
    escapeHtml(item.title),
    `
      ${item.openHours ? `<div style="font-size:12.5px;font-weight:800;color:var(--ink-soft);">🕒 ${escapeHtml(item.openHours)}</div>` : ''}
      ${
        item.highlights?.length
          ? `<div class="nb-card" style="padding:12px;">
               ${item.highlights.map((h) => `<p style="font-size:13.5px;margin-bottom:5px;">• ${escapeHtml(h)}</p>`).join('')}
             </div>`
          : ''
      }
      ${item.familyAlert ? `<div class="nb-note-box" style="margin-bottom:0;">👶 <strong>親子提醒：</strong>${escapeHtml(item.familyAlert)}</div>` : ''}
      ${item.parkingSummary ? `<div class="parking-strip ${item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : ''}">${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary)}</span></div>` : ''}
      ${
        item.hideActions
          ? ''
          : `<div class="nb-btn-row">
               <a class="nb-pill-btn yellow" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 Google 導航</a>
               <a class="nb-pill-btn" href="${gmapsPlaceUrl(item.mapQuery)}" target="_blank" rel="noopener">📍 查看地點</a>
               <button type="button" class="nb-pill-btn blue" data-action="open-parking-modal" data-stop-id="${item.id}">${uiIconHtml('parking')} 附近停車場</button>
             </div>`
      }
      ${
        item.parkGuideId
          ? `<button type="button" class="nb-pill-btn yellow" data-action="open-park-guide" data-park="${item.parkGuideId}">${uiIconHtml('map')} 查看此園區場內地圖與表演</button>`
          : ''
      }
      ${altHtml}
    `
  );
}

function openParkingModalForStop(stopId) {
  const found = findStopById(stopId);
  if (!found) return;
  const { item } = found;
  const zone = item.parkingZoneId ? PARKING_ZONES.find((z) => z.id === item.parkingZoneId) : null;
  const baseQ = item.parkingQuery || item.mapQuery;

  openDetailModal(
    `${uiIconHtml('parking')} ${escapeHtml(item.locationName)} 附近停車場`,
    `
      ${item.parkingSummary ? `<div class="parking-strip ${item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : ''}">${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary)}</span></div>` : ''}
      <div class="nb-note-box" style="margin-bottom:0;">🚐 七／八人座大車限高請確認 <strong>2.0m–2.1m 以上</strong>，避開 1.55m 機械塔。</div>
      <a class="nb-pill-btn yellow" href="${gmapsNearbyParkingUrl(baseQ, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} Google Maps 搜尋「附近停車場」</a>
      <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(baseQ, true)}" target="_blank" rel="noopener">🚐 專找平面／投幣停車場</a>
      ${
        zone
          ? `<div style="font-weight:900;font-size:13.5px;margin-top:4px;">${uiIconHtml('list', true)} ${escapeHtml(zone.title)}周邊精選（${zone.lots.length} 處）</div>
             ${zone.lots
               .map(
                 (l) => `
               <div class="row-item">
                 <div style="min-width:0;flex:1;">
                   <div style="font-size:13.5px;font-weight:900;">${escapeHtml(l.name)}</div>
                   <div style="font-size:12px;color:var(--ink-soft);">${escapeHtml(l.note)}</div>
                 </div>
                 <a class="corner-ico-btn nav" href="${gmapsDirUrl(l.mapQuery)}" target="_blank" rel="noopener" aria-label="導航至 ${escapeHtml(l.name)}">🧭</a>
               </div>
             `
               )
               .join('')}`
          : ''
      }
    `
  );
}

function openParkingModalForZone(zoneId) {
  const zone = PARKING_ZONES.find((z) => z.id === zoneId);
  if (!zone) return;
  openDetailModal(
    `${uiIconHtml('parking')} ${escapeHtml(zone.title)}（${escapeHtml(zone.hotelName)}）`,
    `
      <div class="nb-note-box" style="margin-bottom:0;">🚐 ${escapeHtml(zone.summary)}</div>
      <div class="nb-btn-row">
        <a class="nb-pill-btn yellow" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 搜周邊停車場</a>
        <a class="nb-pill-btn blue" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 專找平面場</a>
      </div>
      ${zone.lots
        .map(
          (l) => `
        <div class="row-item">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13.5px;font-weight:900;">${escapeHtml(l.name)}</div>
            <div style="font-size:12px;color:var(--ink-soft);">${escapeHtml(l.note)}</div>
          </div>
          <a class="corner-ico-btn nav" href="${gmapsDirUrl(l.mapQuery)}" target="_blank" rel="noopener" aria-label="導航至 ${escapeHtml(l.name)}">🧭</a>
        </div>
      `
        )
        .join('')}
    `
  );
}

const SIM_PRESETS = [
  { label: '⚡ 恢復即時時間（目前時間）', value: null, desc: '預設' },
  { label: 'Day 3 中午（蘆北海濱公園後）', value: '2027-01-14T12:30:00+09:00', desc: '01/14 12:30' },
  { label: 'Day 6 上午（柳川暖桌船進行中）', value: '2027-01-17T11:15:00+09:00', desc: '01/17 11:15' },
  { label: 'Day 8 豪斯登堡（午休／下午場前）', value: '2027-01-19T13:10:00+09:00', desc: '01/19 13:10' },
  { label: 'Day 12 返台日（動植物園進行中）', value: '2027-01-23T14:00:00+09:00', desc: '01/23 14:00' },
];

function openSimModal() {
  document.getElementById('simPresets').innerHTML = SIM_PRESETS.map((p) => {
    const pMs = p.value ? new Date(p.value).getTime() : null;
    const isActive = state.simulatedMs === pMs;
    return `
      <button type="button" class="sim-preset-btn ${isActive ? 'active' : ''}" data-action="apply-sim-preset" data-iso="${p.value || ''}">
        <span>${escapeHtml(p.label)}</span>
        <span style="font-size:11.5px;opacity:0.8;">${escapeHtml(p.desc)}</span>
      </button>
    `;
  }).join('');

  const cur = getJstParts(getNowMs());
  document.getElementById('customSimDate').value = cur.dateStr;
  document.getElementById('customSimTime').value = cur.timeStr;
  document.getElementById('simModal').hidden = false;
}

// ===== Tab Switching =====
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.view-panel').forEach((p) => p.classList.toggle('active', p.id === `view-${tabName}`));
  document.querySelectorAll('[data-action="switch-tab"]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.getElementById('detailModal').hidden = true;

  if (tabName === 'itinerary') renderItinerary();
  else if (tabName === 'maps') renderParksView();
  else if (tabName === 'parking') renderParkingView();
  else if (tabName === 'overview') renderOverviewView();

  window.scrollTo(0, 0);
}

// ===== Event Delegation =====
function setupEvents() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('a[data-stop-bubble="1"]')) return;
    const bubbleBtn = e.target.closest('button[data-stop-bubble="1"]');
    const el = bubbleBtn || e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'switch-tab') {
      switchTab(el.dataset.tab);
    } else if (action === 'select-day') {
      const n = Number(el.dataset.day);
      if (!n) return;
      state.selectedDayNum = n;
      state.showPastInDay = false;
      renderItinerary();
    } else if (action === 'toggle-food') {
      state.selectedCategory = state.selectedCategory === 'food' ? 'all' : 'food';
      renderItinerary();
    } else if (action === 'set-category') {
      state.selectedCategory = el.dataset.cat;
      renderItinerary();
    } else if (action === 'set-team') {
      state.selectedTeam = el.dataset.team;
      localStorage.setItem('kumamoto_team', state.selectedTeam);
      state.selectedDayNum = null;
      renderItinerary();
      if (state.activeTab === 'overview') renderOverviewView();
    } else if (action === 'set-past-mode') {
      state.pastMode = el.dataset.mode;
      localStorage.setItem('kumamoto_past_mode', state.pastMode);
      state.showPastInDay = false;
      renderItinerary();
    } else if (action === 'toggle-past-day') {
      state.showPastInDay = !state.showPastInDay;
      renderItinerary();
    } else if (action === 'open-stop-modal') {
      openStopModal(el.dataset.stopId);
    } else if (action === 'open-parking-modal') {
      openParkingModalForStop(el.dataset.stopId);
    } else if (action === 'open-zone-modal') {
      openParkingModalForZone(el.dataset.zoneId);
    } else if (action === 'open-park-guide') {
      state.activeParkId = el.dataset.park;
      switchTab('maps');
    } else if (action === 'select-park') {
      state.activeParkId = el.dataset.park;
      renderParksView();
    } else if (action === 'close-modal') {
      document.getElementById(el.dataset.modal).hidden = true;
    } else if (action === 'open-sim') {
      openSimModal();
    } else if (action === 'reset-sim') {
      state.simulatedMs = null;
      state.selectedDayNum = null;
      state.showPastInDay = false;
      renderItinerary();
    } else if (action === 'apply-sim-preset') {
      const iso = el.dataset.iso;
      state.simulatedMs = iso ? new Date(iso).getTime() : null;
      state.selectedDayNum = null;
      state.showPastInDay = false;
      document.getElementById('simModal').hidden = true;
      renderItinerary();
    } else if (action === 'set-parking-tab') {
      state.parkingSubTab = el.dataset.sub;
      renderParkingView();
    } else if (action === 'set-htb-filter') {
      state.htbFilter = el.dataset.filter;
      renderParksView();
    } else if (action === 'reset-checklist') {
      state.checkedItems.clear();
      localStorage.setItem('kumamoto_checklist', '[]');
      renderOverviewView();
    }
  });

  document.getElementById('parkingFilterInput').addEventListener('input', (e) => {
    state.parkingFilterText = e.target.value;
    renderParkingView();
  });

  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-action="toggle-check"]');
    if (!el) return;
    const id = el.dataset.checkId;
    if (el.checked) state.checkedItems.add(id);
    else state.checkedItems.delete(id);
    localStorage.setItem('kumamoto_checklist', JSON.stringify([...state.checkedItems]));
    renderOverviewView();
  });

  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.hidden = true;
    });
  });

  document.getElementById('customSimForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = document.getElementById('customSimDate').value;
    const t = document.getElementById('customSimTime').value || '10:00';
    if (!d) return;
    state.simulatedMs = parseJst(d, t);
    state.selectedDayNum = null;
    state.showPastInDay = false;
    document.getElementById('simModal').hidden = true;
    renderItinerary();
  });

  document.getElementById('parkingQuickForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('parkingQuickInput').value.trim();
    if (val) window.open(gmapsNearbyParkingUrl(val, false), '_blank', 'noopener');
  });

  document.getElementById('parkingQuickFlatBtn').addEventListener('click', () => {
    const val = document.getElementById('parkingQuickInput').value.trim();
    if (val) window.open(gmapsNearbyParkingUrl(val, true), '_blank', 'noopener');
    else document.getElementById('parkingQuickInput').focus();
  });

  setInterval(() => {
    if (state.simulatedMs === null && state.activeTab === 'itinerary') renderItinerary();
    else renderHeaderClock();
  }, 30000);
}

setupEvents();
renderItinerary();
renderParksView();
renderParkingView();
renderOverviewView();
