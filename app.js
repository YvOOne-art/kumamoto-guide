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

// ===== Google Maps Helpers =====
function gmapsPlaceUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function gmapsDirUrl(query) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}&travelmode=driving`;
}

function gmapsNearbyParkingUrl(query, flatOnly = false) {
  const clean = query.replace(/\s*(駐車場|コインパーキング)\s*$/g, '').trim();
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

// ===== JST (UTC+9) Time Helpers =====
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
  const weekday = weekdays[d.getUTCDay()];
  return {
    dateStr: `${year}-${month}-${day}`,
    displayDate: `${year}/${month}/${day} (${weekday})`,
    shortDisplay: `${month}/${day} ${hour}:${min}`,
    timeStr: `${hour}:${min}`,
  };
}

function formatCountdown(diffMs) {
  if (diffMs <= 0) return '現在進行中';
  const totalMins = Math.ceil(diffMs / 60000);
  if (totalMins < 60) return `${totalMins} 分鐘後`;
  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours} 小時 ${remMins} 分後` : `${totalHours} 小時後`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days} 天 ${remHours} 小時後` : `${days} 天後`;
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

const TEAM_ICONS = {
  shiba: 'icons/dog.png',
  monkey: 'icons/monkey.png',
  whale: 'icons/wheel.png',
  bear: 'icons/bear.png',
};

function teamIconHtml(teamId, small = false) {
  const src = TEAM_ICONS[teamId];
  if (!src) return '';
  return `<img class="${small ? 'team-icon-sm' : 'team-icon'}" src="${src}" alt="" />`;
}

function uiIconHtml(name, small = false) {
  return `<img class="${small ? 'ui-icon-sm' : 'ui-icon'}" src="icons/${name}.png" alt="" />`;
}

const PARK_BTN_LABELS = {
  htb: `${uiIconHtml('map')} 豪斯登堡地圖＆95cm 攻略`,
  seadonut: `${uiIconHtml('map')} 天草水族館地圖＆摸海豚`,
  biopark: `${uiIconHtml('map')} 長崎動物園地圖＆水豚溫泉`,
  yumeginga: `${uiIconHtml('map')} 宇宙科學館 1F–3F 地圖`,
  'kumamoto-zoo': `${uiIconHtml('map')} 熊本動植物園地圖＆餵食秀`,
};

// ===== App State =====
const state = {
  activeTab: 'itinerary', // itinerary | maps | parking | overview
  activeParkId: 'htb',
  pastMode: localStorage.getItem('kumamoto_past_mode') || 'hide', // hide | dim | all
  selectedTeam: localStorage.getItem('kumamoto_team') || 'all',
  selectedCategory: 'all', // all | spot | food
  simulatedMs: null,
  showHiddenPastDays: false,
  expandedPastStopDays: new Set(),
  collapsedDays: new Set(), // Day numbers currently collapsed by user
  parkingSubTab: 'hotels',
  parkingFilterText: '',
  htbFilter: 'all',
  checkedItems: new Set(JSON.parse(localStorage.getItem('kumamoto_checklist') || '[]')),
};

function getNowMs() {
  return state.simulatedMs !== null ? state.simulatedMs : Date.now();
}

function isTabletOrDesktop() {
  return window.matchMedia('(min-width: 768px)').matches;
}

// ===== Team Hard-Filtering Logic (不相關組別直接隱藏!) =====
function getVisibleDaysForTeam(teamId) {
  return DAYS.filter((day) => teamId === 'all' || day.teamsActive.includes(teamId)).map((day) => {
    const teamItems = day.items.filter((item) => {
      if (teamId === 'all') return true;
      if (!item.onlyTeams) return true;
      return item.onlyTeams.includes(teamId);
    });
    const teamEvents = (day.teamEvents || []).filter(
      (ev) => teamId === 'all' || ev.teamId === teamId
    );
    return { ...day, items: teamItems, teamEvents };
  });
}

function filterItemsByCategory(items, category) {
  if (category === 'all') return items;
  if (category === 'food') return items.filter((it) => it.type === 'food');
  return items.filter((it) => it.type !== 'food');
}

// ===== Schedule Classification (Respects Selected Team!) =====
function computeScheduleStatus(nowMs, visibleDays) {
  const jstNow = getJstParts(nowMs);
  const todayStr = jstNow.dateStr;

  const flatStops = [];
  const dayStatusMap = new Map();
  const stopStatusMap = new Map();

  for (const day of visibleDays) {
    let dayState = 'upcoming';
    if (day.date < todayStr) dayState = 'past';
    else if (day.date === todayStr) dayState = 'today';

    let allDayStopsPast = true;
    for (const item of day.items) {
      const startMs = parseJst(day.date, item.startTime);
      const endMs = parseJst(day.date, item.endTime);
      let status = 'upcoming';
      if (nowMs >= endMs) {
        status = 'past';
      } else if (nowMs >= startMs && nowMs < endMs) {
        status = 'ongoing';
        allDayStopsPast = false;
      } else {
        status = 'upcoming';
        allDayStopsPast = false;
      }
      stopStatusMap.set(item.id, { status, startMs, endMs });
      flatStops.push({ day, item, status, startMs, endMs });
    }

    dayStatusMap.set(day.dayNumber, dayState === 'today' && allDayStopsPast ? 'today-done' : dayState);
  }

  const ongoingStop = flatStops.find((s) => s.status === 'ongoing');
  const nextUpcomingIdx = flatStops.findIndex((s) => s.status === 'upcoming');
  let focusStop = null;
  let afterFocusStop = null;

  if (ongoingStop) {
    focusStop = ongoingStop;
    const idx = flatStops.indexOf(ongoingStop);
    afterFocusStop = flatStops[idx + 1] || null;
  } else if (nextUpcomingIdx !== -1) {
    focusStop = flatStops[nextUpcomingIdx];
    afterFocusStop = flatStops[nextUpcomingIdx + 1] || null;
  }

  return {
    jstNow,
    dayStatusMap,
    stopStatusMap,
    focusStop,
    afterFocusStop,
    tripEnded: !focusStop,
  };
}

// ===== Render Header Clock & Simulation Bar =====
function renderHeaderClock() {
  const nowMs = getNowMs();
  const jst = getJstParts(nowMs);
  const clockBtn = document.getElementById('clockBtn');
  const simBar = document.getElementById('simBar');

  if (state.simulatedMs !== null) {
    clockBtn.classList.add('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>模擬 ${jst.shortDisplay}</span>`;
    simBar.hidden = false;
    document.getElementById('simBarText').textContent =
      `⏱️ 模擬時間中：${jst.displayDate} ${jst.timeStr}（日本時間 JST）— 可測試自動隱藏與即時高亮效果`;
  } else {
    clockBtn.classList.remove('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>日本 ${jst.shortDisplay}</span>`;
    simBar.hidden = true;
  }
}

// ===== Render Pinned Sticky Team + Date Jump Bar =====
function renderPinnedBar(visibleDays, schedule) {
  // Update team buttons
  document.querySelectorAll('[data-action="set-team"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.team === state.selectedTeam);
  });

  // Update Expand/Collapse All button label
  const toggleBtn = document.getElementById('toggleAllCollapseBtn');
  const allCollapsed =
    visibleDays.length > 0 && visibleDays.every((d) => state.collapsedDays.has(d.dayNumber));
  toggleBtn.textContent = allCollapsed ? '📂 全部展開' : '📁 全部收合';

  // Render pinned horizontal date jump strip (ONLY visible days for selected team!)
  const { dayStatusMap, focusStop } = schedule;
  const strip = document.getElementById('pinnedDateStrip');
  strip.innerHTML = visibleDays
    .map((day) => {
      const dState = dayStatusMap.get(day.dayNumber);
      const isPast = dState === 'past';
      const isToday = dState === 'today' || dState === 'today-done';
      const isFocusDay = focusStop && focusStop.day.dayNumber === day.dayNumber;
      const cls = [
        'date-jump-pill',
        isPast ? 'is-past' : isToday || isFocusDay ? 'is-today' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button class="${cls}" data-action="jump-day" data-day="${day.dayNumber}" title="Day ${day.dayNumber}：${escapeHtml(day.title)}">
          <span class="dj-dot"></span>
          <span>D${day.dayNumber} ${day.shortDate}(${day.weekday})</span>
        </button>
      `;
    })
    .join('');
}

// ===== Render Next-Up Hero Card =====
function renderHero(schedule) {
  const container = document.getElementById('nextHeroContainer');
  const { focusStop, afterFocusStop, tripEnded, jstNow } = schedule;
  const teamObj = TRIP_META.teams.find((t) => t.id === state.selectedTeam);
  const teamScopeLabel = teamObj ? `（${teamIconHtml(teamObj.id, true)} ${teamObj.name}專屬）` : '';

  if (tripEnded) {
    container.innerHTML = `
      <div class="next-hero">
        <div class="hero-top-row">
          <span class="hero-status-badge">🎉 旅程圓滿完成${teamScopeLabel}</span>
          <span class="hero-countdown">日本時間 ${jstNow.shortDisplay}</span>
        </div>
        <h2 class="hero-title">2027 九州熊本親子之旅圓滿結束！</h2>
        <p class="hero-desc">所有行程皆完整保留不會刪除，隨時可點選上方日期或切換「顯示全部」回顧整趟回憶。</p>
        <div class="hero-actions">
          <button class="hero-btn hero-btn-primary" data-action="set-past-mode" data-mode="all">📖 展開回顧全部行程</button>
          <button class="hero-btn hero-btn-ghost" data-action="open-sim">⏱️ 模擬旅途中時間</button>
        </div>
      </div>
    `;
    return;
  }

  const { day, item, status, startMs, endMs } = focusStop;
  const isOngoing = status === 'ongoing';
  const nowMs = getNowMs();
  const countdownText = isOngoing
    ? `⏰ 至 ${item.endTime} 結束（剩 ${formatCountdown(endMs - nowMs).replace('後', '')}）`
    : `⏳ ${formatCountdown(startMs - nowMs)}`;
  const statusLabel = isOngoing
    ? `🔴 現在進行中${teamScopeLabel}`
    : `✨ 接下來最靠近的行程${teamScopeLabel}`;
  const primaryHighlight = item.highlights?.[0] || '';

  const parkBtnHtml = item.parkGuideId
    ? `<button class="hero-btn hero-btn-mapguide" data-action="open-park-guide" data-park="${item.parkGuideId}">${PARK_BTN_LABELS[item.parkGuideId] || `${uiIconHtml('map')} 查看場內地圖`}</button>`
    : '';

  const afterHtml = afterFocusStop
    ? `<div class="hero-after-next">
         <span>下一站預告：<strong>Day ${afterFocusStop.day.dayNumber} (${afterFocusStop.day.shortDate}) ${escapeHtml(afterFocusStop.item.startTime)}・${escapeHtml(afterFocusStop.item.title)}</strong></span>
         <button style="border:none;background:none;color:var(--sunny-bright);font-weight:800;cursor:pointer;font-size:12.5px;" data-action="jump-day" data-day="${afterFocusStop.day.dayNumber}">跳至該天 ↓</button>
       </div>`
    : '';

  const heroActionsHtml = item.hideActions
    ? parkBtnHtml
      ? `<div class="hero-actions">${parkBtnHtml}</div>`
      : ''
    : `<div class="hero-actions">
        <a class="hero-btn hero-btn-nav" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 Google Maps 導航</a>
        <a class="hero-btn hero-btn-primary" href="${gmapsPlaceUrl(item.mapQuery)}" target="_blank" rel="noopener">📍 查看地點</a>
        <button class="hero-btn hero-btn-parking" data-action="open-parking-modal" data-stop-id="${item.id}">${uiIconHtml('parking')} 找附近停車場</button>
        ${parkBtnHtml}
      </div>`;

  container.innerHTML = `
    <div class="next-hero">
      <div class="hero-top-row">
        <span class="hero-status-badge ${isOngoing ? 'ongoing' : ''}">${statusLabel}</span>
        <span class="hero-countdown">${countdownText}</span>
      </div>
      <div class="hero-day-meta">Day ${day.dayNumber}｜${day.shortDate} (${day.weekday})・${escapeHtml(item.timeLabel)}・${escapeHtml(day.area)}</div>
      <h2 class="hero-title">${escapeHtml(item.title)}</h2>
      ${primaryHighlight ? `<p class="hero-desc">${escapeHtml(primaryHighlight)}</p>` : ''}
      ${item.familyAlert ? `<div class="hero-alert">👶 <strong>親子提醒：</strong>${escapeHtml(item.familyAlert)}</div>` : ''}
      ${heroActionsHtml}
      ${afterHtml}
    </div>
  `;
}

// ===== Render Itinerary View =====
function renderItinerary() {
  const nowMs = getNowMs();
  const visibleDays = getVisibleDaysForTeam(state.selectedTeam);
  const schedule = computeScheduleStatus(nowMs, visibleDays);

  renderHeaderClock();
  renderPinnedBar(visibleDays, schedule);
  renderHero(schedule);

  const { dayStatusMap, stopStatusMap, focusStop, tripEnded } = schedule;
  const effectivePastMode = tripEnded && state.pastMode === 'hide' ? 'dim' : state.pastMode;

  // Sync mode & category buttons
  document.querySelectorAll('[data-action="set-past-mode"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.pastMode);
  });
  document.querySelectorAll('[data-action="set-category"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cat === state.selectedCategory);
  });

  // Team filter notice banner
  const teamBannerEl = document.getElementById('teamFilterBanner');
  if (state.selectedTeam !== 'all') {
    const tObj = TRIP_META.teams.find((t) => t.id === state.selectedTeam);
    teamBannerEl.innerHTML = `
      <div class="past-drawer-banner" style="background:var(--storybook-blue-soft);border-color:var(--storybook-blue-border);">
        <div class="past-drawer-text" style="color:var(--storybook-blue-deep);">
          <span>${teamIconHtml(tObj.id)} 目前僅顯示 <strong>${escapeHtml(tObj.name)}</strong> 的專屬行程（${escapeHtml(tObj.arriveLabel)} – ${escapeHtml(tObj.departLabel)}，共 ${visibleDays.length} 天），其他不相關組別的日期與班機已直接隱藏！</span>
        </div>
        <button class="past-toggle-btn" data-action="set-team" data-team="all">顯示全部 15 人</button>
      </div>
    `;
  } else {
    teamBannerEl.innerHTML = '';
  }

  // Filter days by category (e.g., if 'food' only, hide days with 0 food stops)
  const categoryDays = visibleDays
    .map((d) => ({ ...d, filteredItems: filterItemsByCategory(d.items, state.selectedCategory) }))
    .filter((d) => d.filteredItems.length > 0);

  const pastDays = categoryDays.filter((d) => dayStatusMap.get(d.dayNumber) === 'past');
  const currentAndUpcomingDays = categoryDays.filter((d) => dayStatusMap.get(d.dayNumber) !== 'past');

  // Past days banner
  const pastBannerContainer = document.getElementById('pastDaysBanner');
  if (pastDays.length > 0 && effectivePastMode === 'hide') {
    const verb = state.showHiddenPastDays ? '重新隱藏過去行程' : `展開查看 ${pastDays.length} 天過去行程`;
    pastBannerContainer.innerHTML = `
      <div class="past-drawer-banner">
        <div class="past-drawer-text">
          <span>🕰️ 已自動隱藏 <strong>${pastDays.length} 天</strong>過去行程（並未刪除），最靠近的行程已優先置頂！</span>
        </div>
        <button class="past-toggle-btn" data-action="toggle-hidden-past-days">${verb}</button>
      </div>
    `;
  } else if (pastDays.length > 0 && effectivePastMode === 'dim') {
    pastBannerContainer.innerHTML = `
      <div class="past-drawer-banner">
        <div class="past-drawer-text">
          <span>🌙 最新行程已優先置頂，<strong>${pastDays.length} 天</strong>過去行程以低亮度保留於下方供隨時回查。</span>
        </div>
        <a class="past-toggle-btn" href="#past-archive">跳至過去行程 ↓</a>
      </div>
    `;
  } else {
    pastBannerContainer.innerHTML = '';
  }

  const tabletExpanded = isTabletOrDesktop();

  function renderDayCard(day) {
    const dState = dayStatusMap.get(day.dayNumber);
    const isPastDay = dState === 'past';
    const isToday = dState === 'today' || dState === 'today-done';
    const isFocusDay = focusStop && focusStop.day.dayNumber === day.dayNumber;
    const isCollapsed = state.collapsedDays.has(day.dayNumber);

    const dimDay =
      isPastDay &&
      (effectivePastMode === 'dim' || (effectivePastMode === 'hide' && state.showHiddenPastDays));

    const sectionClasses = [
      'day-section',
      isToday || isFocusDay ? 'is-today' : '',
      dimDay ? 'is-past-dim' : '',
      isCollapsed ? 'is-collapsed' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const itemsToShow = day.filteredItems;
    const pastStopsInDay = itemsToShow.filter((it) => stopStatusMap.get(it.id).status === 'past');
    const hasMixedStops =
      !isPastDay && pastStopsInDay.length > 0 && pastStopsInDay.length < itemsToShow.length;
    const hidePastStopsInThisDay =
      hasMixedStops && effectivePastMode === 'hide' && !state.expandedPastStopDays.has(day.dayNumber);

    const pastStopsDrawerHtml =
      hasMixedStops && effectivePastMode === 'hide'
        ? `<div class="past-stops-drawer">
             <span>✅ 本日已有 ${pastStopsInDay.length} 個行程結束（已自動隱藏）</span>
             <button class="past-toggle-btn" data-action="toggle-day-past-stops" data-day="${day.dayNumber}">
               ${state.expandedPastStopDays.has(day.dayNumber) ? '重新隱藏' : '展開查看'}
             </button>
           </div>`
        : '';

    const statusBadge = isToday
      ? `<span class="tag-pill today-tag">📍 今日</span>`
      : isFocusDay
        ? `<span class="tag-pill today-tag">✨ 最近</span>`
        : isPastDay
          ? `<span class="tag-pill past-tag">已結束</span>`
          : '';

    const teamEventBadgesHtml = (day.teamEvents || [])
      .map((ev) => `<span class="team-sticker ${ev.teamId}">${teamIconHtml(ev.teamId, true)} ${escapeHtml(ev.label)}</span>`)
      .join('');

    const itemsHtml = itemsToShow
      .map((item) => {
        const sMeta = stopStatusMap.get(item.id);
        const isFocus = focusStop && focusStop.item.id === item.id;
        const isStopPast = sMeta.status === 'past';
        const hideThisStop = isStopPast && hidePastStopsInThisDay;
        const dimThisStop = isStopPast && !isPastDay && effectivePastMode !== 'all';
        const isFood = item.type === 'food';

        const cardClasses = [
          'stop-card',
          isFood ? 'is-food' : '',
          isFocus ? 'is-active-highlight' : '',
          dimThisStop ? 'is-past-dim' : '',
          hideThisStop ? 'is-hidden-past' : '',
        ]
          .filter(Boolean)
          .join(' ');

        let statePill = '';
        if (sMeta.status === 'ongoing') {
          statePill = `<span class="stop-state-pill ongoing">🔴 進行中</span>`;
        } else if (isFocus) {
          statePill = `<span class="stop-state-pill next">✨ 最靠近</span>`;
        } else if (isStopPast) {
          statePill = `<span class="stop-state-pill past">已結束</span>`;
        }

        const parkingClass =
          item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';

        // Distinct restaurant ribbon
        const foodRibbonHtml = isFood
          ? `<div class="food-menu-ribbon">
               <span>🍽️ 餐廳＆美食專區｜${escapeHtml(item.mealSlot || '美食推薦')}</span>
               <span>🥄 用餐／補給</span>
             </div>`
          : '';

        // Distinct team sticker (only if item has teamTag & matches filter)
        const teamStickerHtml = item.teamTag
          ? `<span class="team-sticker ${item.teamRef || 'shiba'}">${teamIconHtml(item.teamRef || 'shiba', true)} ${escapeHtml(item.teamTag)}</span>`
          : '';

        const driveBubbleHtml = item.driveBubble
          ? `<span class="drive-bubble">🚗 ${escapeHtml(item.driveBubble)}</span>`
          : '';

        const parkMapBtnHtml = item.parkGuideId
          ? `<button class="action-btn btn-parkmap" data-action="open-park-guide" data-park="${item.parkGuideId}">${PARK_BTN_LABELS[item.parkGuideId] || `${uiIconHtml('map')} 查看園區地圖`}</button>`
          : '';

        const altHtml =
          item.alternatives && item.alternatives.length > 0
            ? `<details class="alt-details" ${tabletExpanded ? 'open' : ''}>
                 <summary>🍴 備案餐廳與順遊地點（${item.alternatives.length} 處・皆附 Google Maps）</summary>
                 <div class="alt-list">
                   ${item.alternatives
                     .map(
                       (alt) => `
                     <div class="alt-item">
                       <div class="alt-info">
                         <div class="alt-name">${escapeHtml(alt.name)}</div>
                         <div class="alt-note">${escapeHtml(alt.note)}</div>
                       </div>
                       <div class="alt-links">
                         <a class="mini-link" href="${gmapsPlaceUrl(alt.mapQuery)}" target="_blank" rel="noopener">📍 地圖</a>
                         <a class="mini-link" href="${gmapsDirUrl(alt.mapQuery)}" target="_blank" rel="noopener">🧭 導航</a>
                         <a class="mini-link p-link" href="${gmapsNearbyParkingUrl(alt.parkingQuery || alt.mapQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking', true)} 停車</a>
                       </div>
                     </div>
                   `
                     )
                     .join('')}
                 </div>
               </details>`
            : '';

        return `
          <article class="${cardClasses}" id="stop-${item.id}">
            ${foodRibbonHtml}
            <div class="stop-top">
              <div class="stop-time-row">
                <span class="stop-time-badge">${escapeHtml(item.timeLabel)}</span>
                ${!isFood ? `<span class="stop-type-badge">${TYPE_LABELS[item.type] || '📍 行程'}</span>` : ''}
                ${driveBubbleHtml}
                ${teamStickerHtml}
              </div>
              ${statePill}
            </div>
            <h4 class="stop-title">${escapeHtml(item.title)}</h4>
            ${item.openHours ? `<div class="stop-hours"><span>🕒</span><span>${escapeHtml(item.openHours)}</span></div>` : ''}
            ${
              item.highlights && item.highlights.length > 0
                ? `<ul class="stop-bullets">${item.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`
                : ''
            }
            ${
              item.familyAlert
                ? `<div class="family-callout"><span>👶</span><span>${escapeHtml(item.familyAlert)}</span></div>`
                : ''
            }
            ${
              item.parkingSummary
                ? `<div class="parking-strip ${parkingClass}">${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary)}</span></div>`
                : ''
            }
            ${
              item.hideActions
                ? parkMapBtnHtml
                  ? `<div class="stop-actions">${parkMapBtnHtml}</div>`
                  : ''
                : `<div class="stop-actions">
              <a class="action-btn btn-map" href="${gmapsPlaceUrl(item.mapQuery)}" target="_blank" rel="noopener">📍 Google 地圖</a>
              <a class="action-btn btn-dir" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 直接導航</a>
              <button class="action-btn btn-parking" data-action="open-parking-modal" data-stop-id="${item.id}">${uiIconHtml('parking')} 附近停車場</button>
              ${parkMapBtnHtml}
            </div>`
            }
            ${altHtml}
          </article>
        `;
      })
      .join('');

    const activeHotelNav =
      day.dayNumber === 11 && state.selectedTeam === 'shiba'
        ? {
            label: '阿蘇熊本機場（柴犬組返台搭機）',
            mapQuery: '阿蘇くまもと空港',
            btnText: '✈️ 導航：阿蘇熊本機場',
            isAirport: true,
          }
        : day.hotelNav;
    const activeHotelNoteHtml =
      day.dayNumber === 11 && state.selectedTeam === 'shiba'
        ? `${teamIconHtml('shiba', true)} 柴犬組 19:15 JX317 返抵台北（21:05）`
        : escapeHtml(day.hotelNote);

    const hotelNavHtml = activeHotelNav
      ? `<div class="day-hotel-strip">
           <span class="day-hotel-label">${activeHotelNav.isAirport ? '✈️' : '🏨'} ${activeHotelNoteHtml}</span>
           <div class="day-hotel-actions">
             <a class="day-hotel-nav-btn" href="${gmapsDirUrl(activeHotelNav.mapQuery)}" target="_blank" rel="noopener">${escapeHtml(activeHotelNav.btnText)}</a>
             ${
               activeHotelNav.parkingZoneId
                 ? `<button type="button" class="day-hotel-park-btn" data-action="open-zone-modal" data-zone-id="${activeHotelNav.parkingZoneId}">${uiIconHtml('parking', true)} 飯店周邊停車</button>`
                 : activeHotelNav.parkingFree
                   ? `<span class="tag-pill" style="background:var(--free-soft);color:var(--free);border:1px solid var(--free-border);">${uiIconHtml('parking', true)} 免費停車</span>`
                   : ''
             }
           </div>
         </div>`
      : '';

    return `
      <section class="${sectionClasses}" id="day-${day.dayNumber}">
        <header class="day-header">
          <button type="button" class="day-header-btn" data-action="toggle-day-collapse" data-day="${day.dayNumber}" aria-expanded="${!isCollapsed}">
            <div class="day-header-top">
              <div class="day-oat-pill">
                <span>DAY ${day.dayNumber}</span>
                <span>${day.shortDate} (${day.enWeekday}・${day.weekday})</span>
                ${statusBadge}
              </div>
              <div class="day-collapse-indicator">
                <span>${itemsToShow.length} 站</span>
                <span class="day-chevron">▾</span>
              </div>
            </div>
            <div class="day-title-row">
              <h3 class="day-title">${escapeHtml(day.title)}</h3>
              ${day.driveBubble ? `<span class="drive-bubble">🚗 ${escapeHtml(day.driveBubble)}</span>` : ''}
              ${day.urgentBadge ? `<span class="urgent-burst">⏰ ${escapeHtml(day.urgentBadge)}</span>` : ''}
              ${teamEventBadgesHtml}
            </div>
            <div class="day-meta-bar">
              <span>${uiIconHtml('map', true)} ${escapeHtml(day.area)}</span>
            </div>
          </button>
          ${hotelNavHtml}
        </header>
        <div class="day-body">
          <div class="day-items">
            ${pastStopsDrawerHtml}
            ${itemsHtml}
          </div>
        </div>
      </section>
    `;
  }

  const daysStack = document.getElementById('daysStack');
  const pastDaysSection = document.getElementById('pastDaysSection');

  if (effectivePastMode === 'all') {
    daysStack.innerHTML = categoryDays.map(renderDayCard).join('');
    pastDaysSection.innerHTML = '';
  } else {
    daysStack.innerHTML = currentAndUpcomingDays.map(renderDayCard).join('');
    const shouldRenderPast =
      pastDays.length > 0 && (effectivePastMode === 'dim' || state.showHiddenPastDays);
    if (shouldRenderPast) {
      pastDaysSection.innerHTML = `
        <div id="past-archive" style="margin-top:24px;padding-top:18px;border-top:2px dashed var(--border-strong);">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:800;color:var(--ink-soft);">🕰️ 已結束的過去行程（共 ${pastDays.length} 天・低亮度保留供查閱）</div>
            ${
              effectivePastMode === 'hide'
                ? `<button class="past-toggle-btn" data-action="toggle-hidden-past-days">收合過去行程</button>`
                : ''
            }
          </div>
          <div class="days-stack">
            ${pastDays.map(renderDayCard).join('')}
          </div>
        </div>
      `;
    } else {
      pastDaysSection.innerHTML = '';
    }
  }
}

// ===== Render Five-Park Interactive Map Hub =====
function renderParksView() {
  const switcher = document.getElementById('parkSwitcher');
  switcher.innerHTML = PARK_GUIDES.map(
    (p) => `
    <button class="park-tab-btn ${p.id === state.activeParkId ? 'active' : ''}" data-action="select-park" data-park="${p.id}">
      ${escapeHtml(p.tabLabel)}
    </button>
  `
  ).join('');

  const park = PARK_GUIDES.find((p) => p.id === state.activeParkId) || PARK_GUIDES[0];
  const content = document.getElementById('parkGuideContent');

  // Optional Huis Ten Bosch 95cm × Miffy detailed filterable block
  let htbDetailHtml = '';
  if (park.hasHtbDetail) {
    const f = state.htbFilter;
    const filterFn = (item) => f === 'all' || (item.tags && item.tags.includes(f));
    const miffyList = HTB_GUIDE.miffyCore.filter(filterFn);
    const friendlyList = HTB_GUIDE.friendlyAttractions.filter(filterFn);

    htbDetailHtml = `
      <div class="info-card" style="margin-top:16px;">
        <h3>🐰 豪斯登堡 95cm × 米飛兔主場身高攻略（可依寶貝條件篩選）</h3>
        <div class="cat-filter-row" style="margin:10px 0 14px;">
          <button class="cat-pill ${f === 'all' ? 'active' : ''}" data-action="set-htb-filter" data-filter="all">全部設施</button>
          <button class="cat-pill ${f === '95cmOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="95cmOK">✅ 95cm 可玩</button>
          <button class="cat-pill ${f === 'babyOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="babyOK">👶 9M 嫩嬰＆推車 OK</button>
          <button class="cat-pill ${f === 'indoor' ? 'active' : ''}" data-action="set-htb-filter" data-filter="indoor">🏠 全室內暖氣避寒</button>
        </div>
        <div class="grid-2" style="margin-bottom:14px;">
          ${miffyList
            .map(
              (m) => `
            <div class="parking-lot-card">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                  <strong style="font-size:15px;color:var(--miffy-orange-deep);">${escapeHtml(m.name)}</strong>
                  <span class="tag-pill" style="background:var(--sunny-soft);color:#784800;">${escapeHtml(m.badge)}</span>
                </div>
                <div style="font-size:12.5px;font-weight:800;color:var(--storybook-blue-deep);margin-bottom:5px;">限制：${escapeHtml(m.limit)}</div>
                <p style="font-size:13px;color:var(--ink-soft);">${escapeHtml(m.tip)}</p>
              </div>
              <div class="stop-actions" style="margin-top:4px;">
                <a class="action-btn btn-map" href="${gmapsPlaceUrl(m.mapQuery)}" target="_blank" rel="noopener">📍 園內地圖</a>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="grid-2">
          <div style="display:flex;flex-direction:column;gap:8px;">
            <strong style="font-size:14px;color:var(--storybook-blue-deep);">🎡 搭配暢玩（95cm 友善）</strong>
            ${friendlyList
              .map(
                (a) => `
              <div class="parking-lot-card" style="padding:11px;">
                <div style="font-weight:800;font-size:14px;">${escapeHtml(a.name)}</div>
                <div style="font-size:12px;color:var(--map);font-weight:700;">${escapeHtml(a.limit)}</div>
                <div style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(a.tip)}</div>
              </div>
            `
              )
              .join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            <strong style="font-size:14px;color:var(--kumamon-red);">🚫 先避雷：95cm 不能玩（11 歲＆7 歲分組玩）</strong>
            ${HTB_GUIDE.skipFor95cm
              .map(
                (s) => `
              <div style="padding:11px;border:1.8px solid #f5c2c7;border-radius:13px;background:var(--kumamon-red-soft);">
                <div style="font-weight:800;font-size:14px;color:var(--kumamon-red);">${escapeHtml(s.name)}</div>
                <div style="font-size:12px;font-weight:800;color:var(--ink);">${escapeHtml(s.limit)}</div>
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
    <div class="info-card" style="margin-bottom:14px;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <span class="day-oat-pill" style="font-size:12px;padding:3px 10px;">${escapeHtml(park.dayTag)}</span>
      </div>
      <h3 style="font-size:19px;color:var(--storybook-blue-deep);">${escapeHtml(park.title)}</h3>
      <p style="font-size:13.5px;color:var(--ink-soft);margin-bottom:12px;">${escapeHtml(park.subtitle)}</p>
      <div class="stop-actions" style="margin-top:0;">
        <a class="action-btn btn-parkmap" href="${park.officialMapUrl}" target="_blank" rel="noopener">🌐 ${escapeHtml(park.officialMapLabel)}</a>
        <a class="action-btn btn-dir" href="${gmapsDirUrl(park.mapQuery)}" target="_blank" rel="noopener">🧭 Google 導航至此園區</a>
        <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(park.parkingQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 找附近停車場</a>
      </div>
    </div>

    <!-- Illustrated Interactive Park Map SVG -->
    <div class="park-svg-frame">
      <div style="font-size:12.5px;font-weight:800;color:var(--ink-soft);margin:2px 6px 8px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
        <span>${uiIconHtml('map', true)} 園區手繪動線示意圖（照編號 ① ➔ ② ➔ ③ ➔ ④ 順遊最省力！）</span>
        <span style="color:var(--miffy-orange-deep);">手機可雙指縮放細看</span>
      </div>
      ${park.svgMap}
    </div>

    <div class="grid-2">
      <!-- Shows & Feeding Times -->
      <div class="info-card">
        <h3>🎭 必看表演與互動時間表</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          ${park.shows
            .map(
              (sh) => `
            <div class="show-card">
              <span class="show-time">⏰ ${escapeHtml(sh.time)}</span>
              <div style="font-weight:900;font-size:14.5px;color:var(--ink);margin-bottom:3px;">${escapeHtml(sh.name)}</div>
              <p style="font-size:13px;color:var(--ink-soft);">${escapeHtml(sh.note)}</p>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="family-callout" style="margin-top:12px;margin-bottom:0;">
          <span>💡</span><span>${escapeHtml(park.tips)}</span>
        </div>
      </div>

      <!-- Recommended Route -->
      <div class="info-card">
        <h3>🚶‍♂️ 15 人親子建議逛法動線</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          ${park.routeSteps
            .map(
              (rs) => `
            <div class="route-step-card">
              <span class="route-step-num">${escapeHtml(rs.step)}</span>
              <div>
                <div style="font-weight:900;font-size:14px;color:var(--storybook-blue-deep);margin-bottom:2px;">${escapeHtml(rs.title)}</div>
                <p style="font-size:13px;color:var(--ink-soft);">${escapeHtml(rs.desc)}</p>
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

// ===== Render Parking View =====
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
      <div class="info-card" style="margin-bottom:14px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <div>
            <span class="day-oat-pill" style="font-size:11.5px;padding:3px 10px;margin-bottom:5px;">${escapeHtml(zone.dates)}</span>
            <h3>🏨 ${escapeHtml(zone.title)} — ${escapeHtml(zone.hotelName)}</h3>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} Google 搜周邊停車場</a>
            <a class="action-btn btn-map" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 專搜平面停車場</a>
          </div>
        </div>
        <p style="font-size:13px;color:var(--ink-soft);margin-bottom:12px;">${escapeHtml(zone.summary)}</p>
        <div class="grid-2">
          ${filteredLots
            .map(
              (lot) => `
            <div class="parking-lot-card">
              <div>
                <div style="font-weight:900;font-size:14.5px;">${escapeHtml(lot.name)}</div>
                <div style="font-size:12px;color:var(--ink-muted);margin-top:2px;">📍 ${escapeHtml(lot.address)}</div>
                <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
                <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(lot.note)}</p>
              </div>
              <div class="stop-actions" style="margin-top:4px;">
                <a class="action-btn btn-map" href="${gmapsPlaceUrl(lot.mapQuery)}" target="_blank" rel="noopener">📍 查看位置</a>
                <a class="action-btn btn-dir" href="${gmapsDirUrl(lot.mapQuery)}" target="_blank" rel="noopener">🧭 導航至此場</a>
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

  const allStops = DAYS.flatMap((day) => day.items.map((item) => ({ day, item }))).filter(
    ({ day, item }) => {
      if (!queryText) return true;
      return (
        item.title.toLowerCase().includes(queryText) ||
        item.locationName.toLowerCase().includes(queryText) ||
        day.area.toLowerCase().includes(queryText) ||
        (item.parkingSummary || '').toLowerCase().includes(queryText)
      );
    }
  );

  const attractionsHtml = `
    <div class="grid-2">
      ${allStops
        .map(({ day, item }) => {
          const pClass =
            item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';
          return `
            <div class="parking-lot-card">
              <div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                  <span class="tag-pill">Day ${day.dayNumber}｜${day.shortDate}</span>
                  <span class="stop-type-badge">${TYPE_LABELS[item.type] || '📍'}</span>
                </div>
                <div style="font-weight:900;font-size:14.5px;margin-bottom:6px;">${escapeHtml(item.locationName)}</div>
                <div class="parking-strip ${pClass}" style="margin-bottom:6px;">
                  ${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary || '點擊搜尋周邊停車場')}</span>
                </div>
              </div>
              <div class="stop-actions" style="margin-top:0;">
                <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(item.parkingQuery || item.mapQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 附近停車場</a>
                <a class="action-btn btn-map" href="${gmapsNearbyParkingUrl(item.parkingQuery || item.mapQuery, true)}" target="_blank" rel="noopener">🚐 找平面場</a>
                <a class="action-btn btn-dir" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 導航景點</a>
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
      ? hotelZonesHtml || '<div class="info-card">查無符合條件的停車場，請清除篩選或使用上方即時搜尋。</div>'
      : attractionsHtml || '<div class="info-card">查無符合條件的景點。</div>';
}

// ===== Render Overview & Checklist View =====
function renderOverviewView() {
  const container = document.getElementById('overviewContent');
  const totalCheck = CHECKLIST.reduce((acc, g) => acc + g.items.length, 0);
  const doneCheck = state.checkedItems.size;
  const pct = Math.round((doneCheck / totalCheck) * 100);

  // Filter team table when a specific team is selected!
  const visibleTeams =
    state.selectedTeam === 'all'
      ? TRIP_META.teams
      : TRIP_META.teams.filter((t) => t.id === state.selectedTeam);

  container.innerHTML = `
    <div class="section-header-card">
      <div class="section-kicker">${escapeHtml(TRIP_META.dateRange)}・${escapeHtml(TRIP_META.duration)}</div>
      <h2 class="section-title">${escapeHtml(TRIP_META.title)}</h2>
      <p class="section-desc">${escapeHtml(TRIP_META.peopleSummary)}（小孩年齡：${escapeHtml(TRIP_META.kidsDetail)}）｜${escapeHtml(TRIP_META.travelStyle)}</p>
    </div>

    <div class="grid-2" style="margin-bottom:14px;">
      <div class="info-card">
        <h3>👥 團員分批抵達與離境${state.selectedTeam !== 'all' ? '（已篩選組別）' : '（4 組 15 人）'}</h3>
        <div class="table-wrap" style="margin-top:10px;">
          <table>
            <thead>
              <tr><th>組別</th><th>抵達</th><th>離境</th><th>備註</th></tr>
            </thead>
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

      <div class="info-card">
        <h3>✈️ 參考航班（星宇航空）</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          ${TRIP_META.flights
            .map(
              (fl) => `
            <div style="padding:12px;border:1.8px solid var(--border);border-radius:13px;background:var(--surface-cream);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <span class="day-oat-pill" style="font-size:11.5px;padding:2px 9px;">${escapeHtml(fl.direction)}</span>
                <strong style="font-family:'Plus Jakarta Sans',sans-serif;color:var(--miffy-orange-deep);font-size:15px;">${escapeHtml(fl.code)}</strong>
              </div>
              <div style="font-size:15.5px;font-weight:900;">${escapeHtml(fl.route)}</div>
              <div style="font-size:13px;color:var(--ink-soft);margin:3px 0 8px;">${escapeHtml(fl.departTime)} ➔ ${escapeHtml(fl.arriveTime)}</div>
              <a class="mini-link" href="${gmapsPlaceUrl(fl.mapQuery)}" target="_blank" rel="noopener">📍 阿蘇熊本機場地圖</a>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="info-card" style="margin-bottom:14px;">
      <h3>🏨 STAY・全程四間住宿安排</h3>
      <div class="grid-2" style="margin-top:12px;">
        ${HOTELS.map(
          (h) => `
          <div class="parking-lot-card">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                <span class="stop-time-badge">${escapeHtml(h.dates)}（${escapeHtml(h.nights)}）</span>
                <span class="tag-pill">${escapeHtml(h.region)}</span>
              </div>
              <div style="font-size:15px;font-weight:900;color:var(--storybook-blue-deep);margin:4px 0 6px;">${escapeHtml(h.name)}</div>
              <div class="parking-strip ${h.parkingType === 'free' ? 'free' : ''}" style="margin-bottom:6px;">
                ${uiIconHtml('parking')}<span>${escapeHtml(h.parkingNote)}</span>
              </div>
              <p style="font-size:12.5px;color:var(--ink-soft);">🍳 ${escapeHtml(h.breakfastNote)}</p>
            </div>
            <div class="stop-actions" style="margin-top:4px;">
              <a class="action-btn btn-map" href="${gmapsPlaceUrl(h.mapQuery)}" target="_blank" rel="noopener">📍 飯店地圖</a>
              <a class="action-btn btn-dir" href="${gmapsDirUrl(h.mapQuery)}" target="_blank" rel="noopener">🧭 導航飯店</a>
              ${
                h.parkingZoneId
                  ? `<button class="action-btn btn-parking" data-action="open-zone-modal" data-zone-id="${h.parkingZoneId}">${uiIconHtml('parking')} 精選停車場</button>`
                  : `<a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(h.parkingQuery)}" target="_blank" rel="noopener">${uiIconHtml('parking')} 飯店停車場</a>`
              }
            </div>
          </div>
        `
        ).join('')}
      </div>
    </div>

    <div class="info-card" style="margin-bottom:14px;">
      <h3>🛣️ 自駕過路費試算與 KEP 決策</h3>
      <div class="family-callout" style="margin:10px 0 12px;">
        <span>💡</span>
        <div>
          <strong>結論：${escapeHtml(TOLLS_AND_KEP.conclusion)}</strong>
          <ul style="margin:5px 0 0 16px;padding:0;">
            ${TOLLS_AND_KEP.details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}
          </ul>
        </div>
      </div>
      <div class="table-wrap" style="margin-bottom:12px;">
        <table>
          <thead>
            <tr><th>日期</th><th>移動路線</th><th>高速公路／收費說明</th><th>單車預估過路費</th></tr>
          </thead>
          <tbody>
            ${TOLLS_AND_KEP.rows
              .map(
                (r) => `
              <tr>
                <td style="white-space:nowrap;font-weight:800;">${escapeHtml(r.date)}</td>
                <td>${escapeHtml(r.route)}</td>
                <td>${escapeHtml(r.note)}</td>
                <td style="white-space:nowrap;font-weight:900;color:var(--miffy-orange-deep);">${escapeHtml(r.cost)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:13px;color:var(--ink-soft);">
        <strong>自駕必做事項：</strong>
        <ul style="margin:4px 0 0 18px;padding:0;">
          ${TOLLS_AND_KEP.mustDo.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <div class="info-card">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
        <div>
          <h3>✅ 15 人團隊出發前必辦清單（本機自動儲存勾選）</h3>
          <div style="font-size:12.5px;color:var(--ink-muted);font-weight:700;">已完成 ${doneCheck} / ${totalCheck} 項（${pct}%）</div>
        </div>
        <button class="past-toggle-btn" data-action="reset-checklist">重設勾選</button>
      </div>
      <div class="progress-track" style="margin-bottom:14px;">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="grid-2">
        ${CHECKLIST.map(
          (group) => `
          <div>
            <div style="font-weight:900;font-size:14px;margin-bottom:8px;color:var(--miffy-orange-deep);">${escapeHtml(group.category)}</div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${group.items
                .map((ci) => {
                  const checked = state.checkedItems.has(ci.id);
                  return `
                    <label class="checklist-item ${checked ? 'checked' : ''}">
                      <input type="checkbox" data-action="toggle-check" data-check-id="${ci.id}" ${checked ? 'checked' : ''} />
                      <div style="flex:1;">
                        <div class="cl-text" style="font-size:13.5px;">${escapeHtml(ci.text)}</div>
                        ${
                          ci.mapQuery
                            ? `<a class="mini-link" style="display:inline-block;margin-top:5px;" href="${gmapsPlaceUrl(ci.mapQuery)}" target="_blank" rel="noopener">📍 Google 地圖</a>`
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

// ===== Modals: Parking Finder & Time Simulator =====
function findStopById(stopId) {
  for (const day of DAYS) {
    for (const item of day.items) {
      if (item.id === stopId) return { day, item };
    }
  }
  return null;
}

function openParkingModalForStop(stopId) {
  const found = findStopById(stopId);
  if (!found) return;
  const { item } = found;
  const zone = item.parkingZoneId ? PARKING_ZONES.find((z) => z.id === item.parkingZoneId) : null;
  const baseQuery = item.parkingQuery || item.mapQuery;

  document.getElementById('parkingModalTitle').innerHTML = `${uiIconHtml('parking')} ${escapeHtml(item.locationName)} 附近停車場`;
  const pClass = item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';

  const zoneHtml = zone
    ? `
      <div style="font-weight:900;font-size:14px;margin-top:4px;">${uiIconHtml('list', true)} 手冊精選：${escapeHtml(zone.title)}周邊停車場（${zone.lots.length} 處）</div>
      ${zone.lots
        .map(
          (lot) => `
        <div class="parking-lot-card" style="padding:11px;">
          <div>
            <div style="font-weight:800;font-size:14px;">${escapeHtml(lot.name)}</div>
            <div style="font-size:12px;color:var(--ink-muted);">📍 ${escapeHtml(lot.address)}</div>
            <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
            <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(lot.note)}</p>
          </div>
          <div class="stop-actions" style="margin-top:4px;">
            <a class="action-btn btn-map" href="${gmapsPlaceUrl(lot.mapQuery)}" target="_blank" rel="noopener">📍 地圖</a>
            <a class="action-btn btn-dir" href="${gmapsDirUrl(lot.mapQuery)}" target="_blank" rel="noopener">🧭 導航此停車場</a>
          </div>
        </div>
      `
        )
        .join('')}
    `
    : '';

  document.getElementById('parkingModalBody').innerHTML = `
    <div class="parking-strip ${pClass}" style="margin-bottom:0;">
      ${uiIconHtml('parking')}<span>${escapeHtml(item.parkingSummary || '可使用下方按鈕直接於 Google Maps 搜尋周邊停車場')}</span>
    </div>
    <div class="family-callout" style="margin-bottom:0;">
      <span>🚐</span>
      <span>大型七／八人座廂型車（車高 1.85–1.95m）請優先挑選<strong>平面停車場</strong>或限高 <strong>2.0m–2.1m 以上</strong>之停車場，避開 1.55m 機械塔。</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <a class="action-btn btn-dir" style="background:var(--parking);" href="${gmapsNearbyParkingUrl(baseQuery, false)}" target="_blank" rel="noopener">
        ${uiIconHtml('parking')} 開啟 Google Maps 搜尋「附近停車場 (駐車場)」
      </a>
      <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(baseQuery, true)}" target="_blank" rel="noopener">
        🚐 專找大車友善「平面／投幣停車場 (コインパーキング)」
      </a>
      <a class="action-btn btn-map" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">
        🧭 直接導航至「${escapeHtml(item.locationName)}」本身
      </a>
    </div>
    ${zoneHtml}
  `;
  document.getElementById('parkingModal').classList.add('open');
}

function openParkingModalForZone(zoneId) {
  const zone = PARKING_ZONES.find((z) => z.id === zoneId);
  if (!zone) return;
  document.getElementById('parkingModalTitle').innerHTML = `${uiIconHtml('parking')} ${escapeHtml(zone.title)}（${escapeHtml(zone.hotelName)}）`;
  document.getElementById('parkingModalBody').innerHTML = `
    <p style="font-size:13.5px;color:var(--ink-soft);">${escapeHtml(zone.summary)}</p>
    <div class="stop-actions" style="margin-top:0;">
      <a class="action-btn btn-dir" style="background:var(--parking);" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">${uiIconHtml('parking')} Google 搜周邊停車場</a>
      <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 專找平面停車場</a>
    </div>
    ${zone.lots
      .map(
        (lot) => `
      <div class="parking-lot-card" style="padding:11px;">
        <div>
          <div style="font-weight:800;font-size:14px;">${escapeHtml(lot.name)}</div>
          <div style="font-size:12px;color:var(--ink-muted);">📍 ${escapeHtml(lot.address)}</div>
          <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
          <p style="font-size:12.5px;color:var(--ink-soft);">${escapeHtml(lot.note)}</p>
        </div>
        <div class="stop-actions" style="margin-top:4px;">
          <a class="action-btn btn-map" href="${gmapsPlaceUrl(lot.mapQuery)}" target="_blank" rel="noopener">📍 地圖</a>
          <a class="action-btn btn-dir" href="${gmapsDirUrl(lot.mapQuery)}" target="_blank" rel="noopener">🧭 導航此停車場</a>
        </div>
      </div>
    `
      )
      .join('')}
  `;
  document.getElementById('parkingModal').classList.add('open');
}

const SIM_PRESETS = [
  { label: '⚡ 恢復即時時間（目前時間）', value: null, desc: '預設模式' },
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
      <button class="sim-preset-btn ${isActive ? 'active' : ''}" data-action="apply-sim-preset" data-iso="${p.value || ''}">
        <span>${escapeHtml(p.label)}</span>
        <span style="font-size:11.5px;opacity:0.8;">${escapeHtml(p.desc)}</span>
      </button>
    `;
  }).join('');

  const cur = getJstParts(getNowMs());
  document.getElementById('customSimDate').value = cur.dateStr;
  document.getElementById('customSimTime').value = cur.timeStr;
  document.getElementById('simModal').classList.add('open');
}

// ===== Tab Switching =====
function switchTab(tabName, scrollTop = true) {
  state.activeTab = tabName;
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `view-${tabName}`);
  });
  document.querySelectorAll('[data-action="switch-tab"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  if (tabName === 'itinerary') renderItinerary();
  else if (tabName === 'maps') renderParksView();
  else if (tabName === 'parking') renderParkingView();
  else if (tabName === 'overview') renderOverviewView();

  if (scrollTop) {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
  }
}

// ===== Event Delegation =====
function setupEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'switch-tab') {
      switchTab(el.dataset.tab);
    } else if (action === 'open-park-guide') {
      state.activeParkId = el.dataset.park;
      switchTab('maps');
    } else if (action === 'select-park') {
      state.activeParkId = el.dataset.park;
      renderParksView();
    } else if (action === 'set-past-mode') {
      state.pastMode = el.dataset.mode;
      localStorage.setItem('kumamoto_past_mode', state.pastMode);
      state.showHiddenPastDays = false;
      state.expandedPastStopDays.clear();
      renderItinerary();
    } else if (action === 'set-category') {
      state.selectedCategory = el.dataset.cat;
      renderItinerary();
    } else if (action === 'set-team') {
      state.selectedTeam = el.dataset.team;
      localStorage.setItem('kumamoto_team', state.selectedTeam);
      renderItinerary();
      if (state.activeTab === 'overview') renderOverviewView();
    } else if (action === 'toggle-day-collapse') {
      const dayNum = Number(el.dataset.day);
      if (state.collapsedDays.has(dayNum)) state.collapsedDays.delete(dayNum);
      else state.collapsedDays.add(dayNum);
      renderItinerary();
    } else if (action === 'toggle-all-collapse') {
      const visibleDays = getVisibleDaysForTeam(state.selectedTeam);
      const allCollapsed =
        visibleDays.length > 0 && visibleDays.every((d) => state.collapsedDays.has(d.dayNumber));
      if (allCollapsed) {
        state.collapsedDays.clear();
      } else {
        visibleDays.forEach((d) => state.collapsedDays.add(d.dayNumber));
      }
      if (state.activeTab !== 'itinerary') switchTab('itinerary', false);
      else renderItinerary();
    } else if (action === 'toggle-hidden-past-days') {
      state.showHiddenPastDays = !state.showHiddenPastDays;
      renderItinerary();
    } else if (action === 'toggle-day-past-stops') {
      const dayNum = Number(el.dataset.day);
      if (state.expandedPastStopDays.has(dayNum)) state.expandedPastStopDays.delete(dayNum);
      else state.expandedPastStopDays.add(dayNum);
      renderItinerary();
    } else if (action === 'jump-day') {
      const dayNum = Number(el.dataset.day);
      // Ensure itinerary tab is active, day is expanded, category doesn't hide it, and past days shown if needed
      if (state.selectedCategory !== 'all') state.selectedCategory = 'all';
      state.collapsedDays.delete(dayNum);
      const visibleDays = getVisibleDaysForTeam(state.selectedTeam);
      const schedule = computeScheduleStatus(getNowMs(), visibleDays);
      if (
        schedule.dayStatusMap.get(dayNum) === 'past' &&
        state.pastMode === 'hide' &&
        !state.showHiddenPastDays
      ) {
        state.showHiddenPastDays = true;
      }
      if (state.activeTab !== 'itinerary') {
        switchTab('itinerary', false);
      } else {
        renderItinerary();
      }
      requestAnimationFrame(() => {
        const target = document.getElementById(`day-${dayNum}`);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else if (action === 'open-parking-modal') {
      openParkingModalForStop(el.dataset.stopId);
    } else if (action === 'open-zone-modal') {
      openParkingModalForZone(el.dataset.zoneId);
    } else if (action === 'close-modal') {
      document.getElementById(el.dataset.modal).classList.remove('open');
    } else if (action === 'open-sim') {
      openSimModal();
    } else if (action === 'reset-sim') {
      state.simulatedMs = null;
      state.showHiddenPastDays = false;
      state.expandedPastStopDays.clear();
      renderItinerary();
    } else if (action === 'apply-sim-preset') {
      const iso = el.dataset.iso;
      state.simulatedMs = iso ? new Date(iso).getTime() : null;
      state.showHiddenPastDays = false;
      state.expandedPastStopDays.clear();
      document.getElementById('simModal').classList.remove('open');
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
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  document.getElementById('customSimForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = document.getElementById('customSimDate').value;
    const t = document.getElementById('customSimTime').value || '10:00';
    if (!d) return;
    state.simulatedMs = parseJst(d, t);
    state.showHiddenPastDays = false;
    state.expandedPastStopDays.clear();
    document.getElementById('simModal').classList.remove('open');
    renderItinerary();
  });

  const parkingFilterInput = document.getElementById('parkingFilterInput');
  if (parkingFilterInput) {
    parkingFilterInput.addEventListener('input', (e) => {
      state.parkingFilterText = e.target.value;
      renderParkingView();
    });
  }

  document.getElementById('parkingQuickForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = document.getElementById('parkingQuickInput').value.trim();
    if (!val) return;
    window.open(gmapsNearbyParkingUrl(val, false), '_blank', 'noopener');
  });

  document.getElementById('parkingQuickFlatBtn').addEventListener('click', () => {
    const val = document.getElementById('parkingQuickInput').value.trim();
    if (!val) {
      document.getElementById('parkingQuickInput').focus();
      return;
    }
    window.open(gmapsNearbyParkingUrl(val, true), '_blank', 'noopener');
  });

  const mq = window.matchMedia('(min-width: 768px)');
  mq.addEventListener('change', () => {
    if (state.activeTab === 'itinerary') renderItinerary();
  });

  setInterval(() => {
    if (state.simulatedMs === null && state.activeTab === 'itinerary') {
      renderItinerary();
    } else {
      renderHeaderClock();
    }
  }, 30000);
}

// ===== Init =====
function init() {
  setupEvents();
  renderItinerary();
  renderParksView();
  renderParkingView();
  renderOverviewView();
}

init();
