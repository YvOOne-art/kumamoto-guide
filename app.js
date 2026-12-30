import {
  TRIP_META,
  HOTELS,
  PARKING_ZONES,
  DAYS,
  HTB_GUIDE,
  TOLLS_AND_KEP,
  CHECKLIST,
} from './data.js';

// ===== Helpers: Google Maps & Parking URLs =====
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

// ===== Helpers: JST (UTC+9) Time Engine =====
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
  food: '🍽️ 餐飲',
  hotel: '🏨 住宿',
  shop: '🛍️ 採買',
  activity: '🚤 體驗',
  transport: '🚌 集合',
};

// ===== App State =====
const state = {
  activeTab: 'itinerary', // itinerary | parking | htb | overview
  pastMode: localStorage.getItem('kumamoto_past_mode') || 'hide', // hide | dim | all
  selectedTeam: localStorage.getItem('kumamoto_team') || 'all',
  simulatedMs: null, // null = real time
  showHiddenPastDays: false,
  expandedPastStopDays: new Set(),
  parkingSubTab: 'hotels', // hotels | attractions
  parkingFilterText: '',
  htbFilter: 'all', // all | 95cmOK | babyOK | indoor
  checkedItems: new Set(JSON.parse(localStorage.getItem('kumamoto_checklist') || '[]')),
};

function getNowMs() {
  return state.simulatedMs !== null ? state.simulatedMs : Date.now();
}

function isTabletOrDesktop() {
  return window.matchMedia('(min-width: 768px)').matches;
}

// ===== Time Classification =====
function computeScheduleStatus(nowMs) {
  const jstNow = getJstParts(nowMs);
  const todayStr = jstNow.dateStr;

  const flatStops = [];
  const dayStatusMap = new Map();
  const stopStatusMap = new Map();

  for (const day of DAYS) {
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

    // If it's today but every single stop of today has already ended, keep day as 'today'
    // so users can still glance at today's wrap-up, while marking individual stops past.
    if (dayState === 'today' && allDayStopsPast) {
      dayStatusMap.set(day.dayNumber, 'today-done');
    } else {
      dayStatusMap.set(day.dayNumber, dayState);
    }
  }

  // Determine the single primary "Focus" stop (ongoing first, else closest upcoming)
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

  const tripEnded = !focusStop;

  return {
    jstNow,
    dayStatusMap,
    stopStatusMap,
    focusStop,
    afterFocusStop,
    tripEnded,
  };
}

// ===== Render Clock & Simulation Bar =====
function renderHeaderClock() {
  const nowMs = getNowMs();
  const jst = getJstParts(nowMs);
  const clockBtn = document.getElementById('clockBtn');
  const simBar = document.getElementById('simBar');

  if (state.simulatedMs !== null) {
    clockBtn.classList.add('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>模擬 ${jst.shortDisplay} JST</span>`;
    simBar.hidden = false;
    document.getElementById('simBarText').textContent =
      `目前正在模擬時間：${jst.displayDate} ${jst.timeStr}（日本時間 JST）— 可測試自動隱藏過去行程與即時高亮效果`;
  } else {
    clockBtn.classList.remove('simulating');
    clockBtn.innerHTML = `<span class="live-dot"></span><span>日本 ${jst.shortDisplay}</span>`;
    simBar.hidden = true;
  }
}

// ===== Render Next-Up Hero Card =====
function renderHero(schedule) {
  const container = document.getElementById('nextHeroContainer');
  const { focusStop, afterFocusStop, tripEnded, jstNow } = schedule;

  if (tripEnded) {
    container.innerHTML = `
      <div class="next-hero">
        <div class="hero-top-row">
          <span class="hero-status-badge">🎉 旅程圓滿完成</span>
          <span class="hero-countdown">日本時間 ${jstNow.shortDisplay}</span>
        </div>
        <h2 class="hero-title">2027 九州熊本 12 日親子之旅圓滿結束！</h2>
        <p class="hero-desc">所有 12 天行程皆已保留，不會被刪除。您可以隨時切換下方顯示模式或點擊左側日期回顧整趟旅程與地圖資訊。</p>
        <div class="hero-actions">
          <button class="hero-btn hero-btn-primary" data-action="set-past-mode" data-mode="all">📖 展開回顧全部 12 天</button>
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
  const statusLabel = isOngoing ? '🔴 現在進行中' : '✨ 接下來最靠近的行程';
  const primaryHighlight = item.highlights?.[0] || '';

  const afterHtml = afterFocusStop
    ? `<div class="hero-after-next">
         <span>下一站預告：<strong>Day ${afterFocusStop.day.dayNumber} (${afterFocusStop.day.shortDate}) ${escapeHtml(afterFocusStop.item.startTime)}・${escapeHtml(afterFocusStop.item.title)}</strong></span>
         <a href="#stop-${afterFocusStop.item.id}" style="color:#ffd584;font-weight:700;">跳至該站 ↓</a>
       </div>`
    : '';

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
      <div class="hero-actions">
        <a class="hero-btn hero-btn-nav" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 Google Maps 導航</a>
        <a class="hero-btn hero-btn-primary" href="${gmapsPlaceUrl(item.mapQuery)}" target="_blank" rel="noopener">📍 查看地點</a>
        <button class="hero-btn hero-btn-parking" data-action="open-parking-modal" data-stop-id="${item.id}">🅿️ 找附近停車場</button>
        <a class="hero-btn hero-btn-ghost" href="#stop-${item.id}">查看完整說明 ↓</a>
      </div>
      ${afterHtml}
    </div>
  `;
}

// ===== Render Itinerary View =====
function isTeamActiveOnDay(day, teamId) {
  if (teamId === 'all') return true;
  return day.teamsActive.includes(teamId);
}

function renderItinerary() {
  const nowMs = getNowMs();
  const schedule = computeScheduleStatus(nowMs);
  renderHeaderClock();
  renderHero(schedule);

  const { dayStatusMap, stopStatusMap, focusStop, tripEnded } = schedule;
  const effectivePastMode = tripEnded && state.pastMode === 'hide' ? 'dim' : state.pastMode;

  // 1. Update segmented mode buttons
  document.querySelectorAll('[data-action="set-past-mode"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.pastMode);
  });

  // 2. Update team chips
  document.querySelectorAll('[data-action="set-team"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.team === state.selectedTeam);
  });

  // 3. Render Day Navigator Pills
  const dayNavList = document.getElementById('dayNavList');
  dayNavList.innerHTML = DAYS.map((day) => {
    const dState = dayStatusMap.get(day.dayNumber);
    const isPast = dState === 'past';
    const isToday = dState === 'today' || dState === 'today-done';
    const isFocusDay = focusStop && focusStop.day.dayNumber === day.dayNumber;
    const teamHere = isTeamActiveOnDay(day, state.selectedTeam);

    const classes = [
      'day-pill',
      isPast ? 'is-past' : isToday || isFocusDay ? 'is-today' : 'is-upcoming',
      !teamHere ? 'team-absent' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return `
      <button class="${classes}" data-action="jump-day" data-day="${day.dayNumber}">
        <span class="dp-top">
          <span>D${day.dayNumber}</span>
          <span class="status-dot"></span>
        </span>
        <span class="dp-date">${day.shortDate} (${day.weekday})</span>
        <span class="dp-title">${escapeHtml(day.title)}</span>
      </button>
    `;
  }).join('');

  // 4. Count Past Days & Render Banner
  const pastDays = DAYS.filter((d) => dayStatusMap.get(d.dayNumber) === 'past');
  const currentAndUpcomingDays = DAYS.filter((d) => dayStatusMap.get(d.dayNumber) !== 'past');

  const pastBannerContainer = document.getElementById('pastDaysBanner');
  if (pastDays.length > 0 && effectivePastMode === 'hide') {
    const verb = state.showHiddenPastDays ? '重新隱藏過去行程' : `展開查看 ${pastDays.length} 天過去行程`;
    pastBannerContainer.innerHTML = `
      <div class="past-drawer-banner">
        <div class="past-drawer-text">
          <span>🕰️ 已自動隱藏 <strong>${pastDays.length} 天</strong>過去行程（Day 1 – Day ${pastDays[pastDays.length - 1].dayNumber}，並未刪除），最靠近的行程已優先置頂！</span>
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

  // 5. Helper to render a single Day section
  const tabletExpanded = isTabletOrDesktop();
  function renderDayCard(day) {
    const dState = dayStatusMap.get(day.dayNumber);
    const isPastDay = dState === 'past';
    const isToday = dState === 'today' || dState === 'today-done';
    const isFocusDay = focusStop && focusStop.day.dayNumber === day.dayNumber;
    const teamHere = isTeamActiveOnDay(day, state.selectedTeam);

    const dimDay =
      isPastDay &&
      (effectivePastMode === 'dim' || (effectivePastMode === 'hide' && state.showHiddenPastDays));

    const sectionClasses = [
      'day-section',
      isToday || isFocusDay ? 'is-today' : '',
      dimDay ? 'is-past-dim' : '',
      !teamHere ? 'team-absent-day' : '',
    ]
      .filter(Boolean)
      .join(' ');

    // Within-day past stops (for today when some stops already passed)
    const pastStopsInDay = day.items.filter((it) => stopStatusMap.get(it.id).status === 'past');
    const hasMixedStops = !isPastDay && pastStopsInDay.length > 0 && pastStopsInDay.length < day.items.length;
    const hidePastStopsInThisDay =
      hasMixedStops && effectivePastMode === 'hide' && !state.expandedPastStopDays.has(day.dayNumber);

    const pastStopsDrawerHtml =
      hasMixedStops && effectivePastMode === 'hide'
        ? `<div class="past-stops-drawer">
             <span>✅ 本日已有 ${pastStopsInDay.length} 個過去行程（已自動隱藏，優先顯示目前與後續行程）</span>
             <button class="past-toggle-btn" data-action="toggle-day-past-stops" data-day="${day.dayNumber}">
               ${state.expandedPastStopDays.has(day.dayNumber) ? '重新隱藏' : '展開查看'}
             </button>
           </div>`
        : '';

    const teamInfoBadge = !teamHere
      ? `<span class="tag-pill past-tag">此組當日尚未抵達／已返台</span>`
      : '';

    const statusBadge = isToday
      ? `<span class="tag-pill today-tag">📍 今日行程</span>`
      : isFocusDay
        ? `<span class="tag-pill today-tag">✨ 最近行程</span>`
        : isPastDay
          ? `<span class="tag-pill past-tag">已結束</span>`
          : '';

    const itemsHtml = day.items
      .map((item) => {
        const sMeta = stopStatusMap.get(item.id);
        const isFocus = focusStop && focusStop.item.id === item.id;
        const isStopPast = sMeta.status === 'past';
        const hideThisStop = isStopPast && hidePastStopsInThisDay;
        const dimThisStop = isStopPast && !isPastDay && effectivePastMode !== 'all';

        const cardClasses = [
          'stop-card',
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
          statePill = `<span class="stop-state-pill next">✨ 接下來最靠近</span>`;
        } else if (isStopPast) {
          statePill = `<span class="stop-state-pill past">已結束</span>`;
        }

        const parkingClass =
          item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';

        const htbShortcut =
          day.dayNumber === 8 && item.id === 'd8-morning'
            ? `<button class="action-btn btn-htb" data-action="switch-tab" data-tab="htb">🐰 開啟 95cm 米飛兔完整攻略</button>`
            : '';

        const altHtml =
          item.alternatives && item.alternatives.length > 0
            ? `<details class="alt-details" ${tabletExpanded ? 'open' : ''}>
                 <summary>🍽️ 備案與周邊順遊地點（${item.alternatives.length} 處・皆附 Google Maps）</summary>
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
                         <a class="mini-link p-link" href="${gmapsNearbyParkingUrl(alt.parkingQuery || alt.mapQuery)}" target="_blank" rel="noopener">🅿️ 停車</a>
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
            <div class="stop-top">
              <div class="stop-time-row">
                <span class="stop-time-badge">${escapeHtml(item.timeLabel)}</span>
                <span class="stop-type-badge">${TYPE_LABELS[item.type] || '📍 行程'}</span>
                ${item.teamTag ? `<span class="tag-pill team-tag">${escapeHtml(item.teamTag)}</span>` : ''}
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
                ? `<div class="parking-strip ${parkingClass}"><span>🅿️</span><span>${escapeHtml(item.parkingSummary)}</span></div>`
                : ''
            }
            <div class="stop-actions">
              <a class="action-btn btn-map" href="${gmapsPlaceUrl(item.mapQuery)}" target="_blank" rel="noopener">📍 Google 地圖</a>
              <a class="action-btn btn-dir" href="${gmapsDirUrl(item.mapQuery)}" target="_blank" rel="noopener">🧭 直接導航</a>
              <button class="action-btn btn-parking" data-action="open-parking-modal" data-stop-id="${item.id}">🅿️ 找附近停車場</button>
              ${htbShortcut}
            </div>
            ${altHtml}
          </article>
        `;
      })
      .join('');

    return `
      <section class="${sectionClasses}" id="day-${day.dayNumber}">
        <header class="day-header">
          <div class="day-header-top">
            <div class="day-badge-group">
              <span class="day-num-badge">DAY ${day.dayNumber}</span>
              <span class="day-date-text">${day.shortDate} (${day.weekday})</span>
              ${statusBadge}
              ${day.teamBadges.map((b) => `<span class="tag-pill team-tag">${escapeHtml(b)}</span>`).join('')}
              ${teamInfoBadge}
            </div>
          </div>
          <h3 class="day-title">${escapeHtml(day.title)}</h3>
          <div class="day-meta-bar">
            <span class="day-meta-item">🗺️ ${escapeHtml(day.area)}</span>
            <span class="day-meta-item">🚗 ${escapeHtml(day.drivingSummary)}</span>
            <span class="day-meta-item">🏨 ${escapeHtml(day.hotelNote)}</span>
          </div>
        </header>
        <div class="day-items">
          ${pastStopsDrawerHtml}
          ${itemsHtml}
        </div>
      </section>
    `;
  }

  const daysStack = document.getElementById('daysStack');
  const pastDaysSection = document.getElementById('pastDaysSection');

  if (effectivePastMode === 'all') {
    // Full chronological order at full brightness
    daysStack.innerHTML = DAYS.map(renderDayCard).join('');
    pastDaysSection.innerHTML = '';
  } else {
    // Always put Today & Upcoming days FIRST at the top!
    daysStack.innerHTML = currentAndUpcomingDays.map(renderDayCard).join('');

    // Render Past Days below (shown in dim mode, or when expanded in hide mode)
    const shouldRenderPast =
      pastDays.length > 0 && (effectivePastMode === 'dim' || state.showHiddenPastDays);
    if (shouldRenderPast) {
      pastDaysSection.innerHTML = `
        <div id="past-archive" style="margin-top:26px;padding-top:18px;border-top:2px dashed var(--border-strong);">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:14px;">
            <div style="font-size:14px;font-weight:700;color:var(--text-secondary);">🕰️ 已結束的過去行程（共 ${pastDays.length} 天・低亮度保留供查閱）</div>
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
      <div class="info-card" style="margin-bottom:16px;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
          <div>
            <span class="tag-pill team-tag" style="margin-bottom:6px;display:inline-block;">${escapeHtml(zone.dates)}</span>
            <h3>🏨 ${escapeHtml(zone.title)} — ${escapeHtml(zone.hotelName)}</h3>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">🅿️ Google 搜周邊停車場</a>
            <a class="action-btn btn-map" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 專搜平面停車場</a>
          </div>
        </div>
        <p style="font-size:13.5px;color:var(--text-secondary);margin-bottom:14px;">${escapeHtml(zone.summary)}</p>
        <div class="grid-2">
          ${filteredLots
            .map(
              (lot) => `
            <div class="parking-lot-card">
              <div>
                <div style="font-weight:700;font-size:15px;">${escapeHtml(lot.name)}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">📍 ${escapeHtml(lot.address)}</div>
                <div class="lot-tags">
                  ${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}
                </div>
                <p style="font-size:13px;color:var(--text-secondary);">${escapeHtml(lot.note)}</p>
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

  // All 12-day attractions parking index
  const allStops = DAYS.flatMap((day) =>
    day.items.map((item) => ({ day, item }))
  ).filter(({ day, item }) => {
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
                  <span class="tag-pill">Day ${day.dayNumber}｜${day.shortDate}</span>
                  <span class="stop-type-badge">${TYPE_LABELS[item.type] || '📍'}</span>
                </div>
                <div style="font-weight:700;font-size:15px;margin-bottom:6px;">${escapeHtml(item.locationName)}</div>
                <div class="parking-strip ${pClass}" style="margin-bottom:6px;">
                  <span>🅿️</span><span>${escapeHtml(item.parkingSummary || '點擊搜尋周邊停車場')}</span>
                </div>
              </div>
              <div class="stop-actions" style="margin-top:0;">
                <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(item.parkingQuery || item.mapQuery, false)}" target="_blank" rel="noopener">🅿️ 附近停車場</a>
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

// ===== Render Huis Ten Bosch View =====
function renderHtbView() {
  const container = document.getElementById('htbContent');
  const f = state.htbFilter;

  const filterFn = (item) => {
    if (f === 'all') return true;
    return item.tags && item.tags.includes(f);
  };

  const miffyList = HTB_GUIDE.miffyCore.filter(filterFn);
  const friendlyList = HTB_GUIDE.friendlyAttractions.filter(filterFn);

  container.innerHTML = `
    <div class="section-header-card">
      <div class="section-kicker">DAY 8｜2027/01/19 (二) 專屬攻略</div>
      <h2 class="section-title">🐰 ${escapeHtml(HTB_GUIDE.title)}</h2>
      <p class="section-desc">${escapeHtml(HTB_GUIDE.openHours)}</p>
      <div class="stop-actions" style="margin-top:12px;">
        <a class="action-btn btn-map" href="${gmapsPlaceUrl(HTB_GUIDE.mapQuery)}" target="_blank" rel="noopener">📍 豪斯登堡 Google 地圖</a>
        <a class="action-btn btn-dir" href="${gmapsDirUrl(HTB_GUIDE.mapQuery)}" target="_blank" rel="noopener">🧭 導航至豪斯登堡</a>
        <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(HTB_GUIDE.mapQuery)}" target="_blank" rel="noopener">🅿️ 附近停車場</a>
      </div>
    </div>

    <div class="team-filter-row" style="margin-bottom:16px;">
      <button class="chip-btn ${f === 'all' ? 'active' : ''}" data-action="set-htb-filter" data-filter="all">全部顯示</button>
      <button class="chip-btn ${f === '95cmOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="95cmOK">✅ 95cm 可玩</button>
      <button class="chip-btn ${f === 'babyOK' ? 'active' : ''}" data-action="set-htb-filter" data-filter="babyOK">👶 9M 嫩嬰＆推車 OK</button>
      <button class="chip-btn ${f === 'indoor' ? 'active' : ''}" data-action="set-htb-filter" data-filter="indoor">🏠 全室內暖氣避寒</button>
    </div>

    <div class="info-card" style="margin-bottom:16px;">
      <h3>1. 核心主場：米飛兔夢幻小鎮（95cm 四大體驗全解鎖）</h3>
      <div class="grid-2" style="margin-top:12px;">
        ${
          miffyList.length
            ? miffyList
                .map(
                  (m) => `
                <div class="parking-lot-card">
                  <div>
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                      <strong style="font-size:15px;">${escapeHtml(m.name)}</strong>
                      <span class="tag-pill team-tag">${escapeHtml(m.badge)}</span>
                    </div>
                    <div style="font-size:12.5px;color:var(--accent);font-weight:700;margin-bottom:6px;">限制：${escapeHtml(m.limit)}</div>
                    <p style="font-size:13px;color:var(--text-secondary);">${escapeHtml(m.tip)}</p>
                  </div>
                  <div class="stop-actions" style="margin-top:4px;">
                    <a class="action-btn btn-map" href="${gmapsPlaceUrl(m.mapQuery)}" target="_blank" rel="noopener">📍 園內位置</a>
                  </div>
                </div>
              `
                )
                .join('')
            : '<p style="color:var(--text-muted);font-size:13.5px;">此篩選條件下無米飛核心設施。</p>'
        }
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:16px;">
      <div class="info-card">
        <h3>2. 搭配暢玩：95cm 親子友善設施</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          ${friendlyList
            .map(
              (a) => `
            <div style="padding:11px;border:1px solid var(--border);border-radius:11px;background:var(--surface-elevated);">
              <div style="font-weight:700;font-size:14.5px;">${escapeHtml(a.name)}</div>
              <div style="font-size:12px;color:var(--map);font-weight:700;margin:2px 0 4px;">${escapeHtml(a.limit)}</div>
              <div style="font-size:13px;color:var(--text-secondary);margin-bottom:6px;">${escapeHtml(a.tip)}</div>
              <a class="mini-link" href="${gmapsPlaceUrl(a.mapQuery)}" target="_blank" rel="noopener">📍 Google 地圖</a>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="info-card">
        <h3>3. 先避雷：95cm 不能玩（11 歲＆7 歲大孩子分組玩）</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:10px;">
          ${HTB_GUIDE.skipFor95cm
            .map(
              (s) => `
            <div style="padding:11px;border:1px solid var(--accent-border);border-radius:11px;background:var(--accent-soft);">
              <div style="font-weight:700;font-size:14.5px;color:var(--accent);">${escapeHtml(s.name)}</div>
              <div style="font-size:12.5px;font-weight:700;color:var(--text);margin:2px 0;">🚫 ${escapeHtml(s.limit)}</div>
              <div style="font-size:13px;color:var(--text-secondary);">${escapeHtml(s.tip)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="info-card">
      <h3>4. 一日順遊動線與米飛美食</h3>
      <div class="grid-2" style="margin-top:12px;">
        ${HTB_GUIDE.route
          .map(
            (r) => `
          <div class="parking-lot-card">
            <div>
              <span class="stop-time-badge">${escapeHtml(r.time)}</span>
              <div style="font-weight:700;font-size:15px;margin:6px 0 4px;">${escapeHtml(r.phase)}</div>
              <p style="font-size:13px;color:var(--text-secondary);">${escapeHtml(r.detail)}</p>
            </div>
            <div class="stop-actions" style="margin-top:4px;">
              <a class="action-btn btn-map" href="${gmapsPlaceUrl(r.mapQuery)}" target="_blank" rel="noopener">📍 查看地圖</a>
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    </div>
  `;
}

// ===== Render Overview & Checklist View =====
function renderOverviewView() {
  const container = document.getElementById('overviewContent');
  const totalCheck = CHECKLIST.reduce((acc, g) => acc + g.items.length, 0);
  const doneCheck = state.checkedItems.size;
  const pct = Math.round((doneCheck / totalCheck) * 100);

  container.innerHTML = `
    <div class="section-header-card">
      <div class="section-kicker">${escapeHtml(TRIP_META.dateRange)}・${escapeHtml(TRIP_META.duration)}</div>
      <h2 class="section-title">${escapeHtml(TRIP_META.title)}</h2>
      <p class="section-desc">${escapeHtml(TRIP_META.peopleSummary)}（小孩年齡：${escapeHtml(TRIP_META.kidsDetail)}）｜${escapeHtml(TRIP_META.travelStyle)}</p>
    </div>

    <!-- Teams & Flights -->
    <div class="grid-2" style="margin-bottom:16px;">
      <div class="info-card">
        <h3>👥 團員分批抵達與離境（4 組 15 人）</h3>
        <div class="table-wrap" style="margin-top:10px;">
          <table>
            <thead>
              <tr><th>組別</th><th>抵達</th><th>離境</th><th>備註</th></tr>
            </thead>
            <tbody>
              ${TRIP_META.teams
                .map(
                  (t) => `
                <tr>
                  <td><strong>${t.emoji} ${escapeHtml(t.name)}</strong></td>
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
            <div style="padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface-elevated);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                <span class="tag-pill team-tag">${escapeHtml(fl.direction)}</span>
                <strong style="font-family:'Plus Jakarta Sans',sans-serif;color:var(--accent);">${escapeHtml(fl.code)}</strong>
              </div>
              <div style="font-size:16px;font-weight:700;">${escapeHtml(fl.route)}</div>
              <div style="font-size:13.5px;color:var(--text-secondary);margin:3px 0 8px;">${escapeHtml(fl.departTime)} ➔ ${escapeHtml(fl.arriveTime)}</div>
              <a class="mini-link" href="${gmapsPlaceUrl(fl.mapQuery)}" target="_blank" rel="noopener">📍 阿蘇熊本機場地圖</a>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    </div>

    <!-- Hotels -->
    <div class="info-card" style="margin-bottom:16px;">
      <h3>🏨 全程四間住宿安排（皆附地圖與停車指引）</h3>
      <div class="grid-2" style="margin-top:12px;">
        ${HOTELS.map(
          (h) => `
          <div class="parking-lot-card">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                <span class="stop-time-badge">${escapeHtml(h.dates)}（${escapeHtml(h.nights)}）</span>
                <span class="tag-pill">${escapeHtml(h.region)}</span>
              </div>
              <div style="font-size:15.5px;font-weight:700;margin:4px 0 6px;">${escapeHtml(h.name)}</div>
              <div class="parking-strip ${h.parkingType === 'free' ? 'free' : ''}" style="margin-bottom:6px;">
                <span>🅿️</span><span>${escapeHtml(h.parkingNote)}</span>
              </div>
              <p style="font-size:12.5px;color:var(--text-secondary);">🍳 ${escapeHtml(h.breakfastNote)}</p>
            </div>
            <div class="stop-actions" style="margin-top:4px;">
              <a class="action-btn btn-map" href="${gmapsPlaceUrl(h.mapQuery)}" target="_blank" rel="noopener">📍 飯店地圖</a>
              <a class="action-btn btn-dir" href="${gmapsDirUrl(h.mapQuery)}" target="_blank" rel="noopener">🧭 導航飯店</a>
              ${
                h.parkingZoneId
                  ? `<button class="action-btn btn-parking" data-action="open-zone-modal" data-zone-id="${h.parkingZoneId}">🅿️ 精選停車場</button>`
                  : `<a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(h.parkingQuery)}" target="_blank" rel="noopener">🅿️ 飯店停車場</a>`
              }
            </div>
          </div>
        `
        ).join('')}
      </div>
    </div>

    <!-- Tolls & KEP -->
    <div class="info-card" style="margin-bottom:16px;">
      <h3>🛣️ 自駕過路費試算與 KEP 決策</h3>
      <div class="family-callout" style="margin:10px 0 12px;">
        <span>💡</span>
        <div>
          <strong>結論：${escapeHtml(TOLLS_AND_KEP.conclusion)}</strong>
          <ul style="margin:6px 0 0 16px;padding:0;">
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
                <td style="white-space:nowrap;font-weight:700;">${escapeHtml(r.date)}</td>
                <td>${escapeHtml(r.route)}</td>
                <td>${escapeHtml(r.note)}</td>
                <td style="white-space:nowrap;font-weight:700;color:var(--accent);">${escapeHtml(r.cost)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:13px;color:var(--text-secondary);">
        <strong>自駕必做事項：</strong>
        <ul style="margin:4px 0 0 18px;padding:0;">
          ${TOLLS_AND_KEP.mustDo.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}
        </ul>
      </div>
    </div>

    <!-- Interactive Checklist -->
    <div class="info-card">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;">
        <div>
          <h3>✅ 15 人團隊出發前必辦清單（本機自動儲存勾選進度）</h3>
          <div style="font-size:12.5px;color:var(--text-muted);">已完成 ${doneCheck} / ${totalCheck} 項（${pct}%）</div>
        </div>
        <button class="past-toggle-btn" data-action="reset-checklist">重設勾選</button>
      </div>
      <div class="progress-track" style="margin-bottom:16px;">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="grid-2">
        ${CHECKLIST.map(
          (group) => `
          <div>
            <div style="font-weight:700;font-size:14px;margin-bottom:8px;color:var(--accent);">${escapeHtml(group.category)}</div>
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

// ===== Modal: Nearby Parking Finder =====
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

  const modalTitle = document.getElementById('parkingModalTitle');
  const modalBody = document.getElementById('parkingModalBody');

  modalTitle.textContent = `🅿️ ${item.locationName} 附近停車場`;

  const pClass = item.parkingStatus === 'free' ? 'free' : item.parkingStatus === 'none' ? 'none' : '';
  const zoneHtml = zone
    ? `
      <div style="font-weight:700;font-size:14px;margin-top:4px;">📋 手冊精選：${escapeHtml(zone.title)}周邊停車場（${zone.lots.length} 處）</div>
      ${zone.lots
        .map(
          (lot) => `
        <div class="parking-lot-card" style="padding:12px;">
          <div>
            <div style="font-weight:700;font-size:14px;">${escapeHtml(lot.name)}</div>
            <div style="font-size:12px;color:var(--text-muted);">📍 ${escapeHtml(lot.address)}</div>
            <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
            <p style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(lot.note)}</p>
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

  modalBody.innerHTML = `
    <div class="parking-strip ${pClass}" style="margin-bottom:0;">
      <span>🅿️</span><span>${escapeHtml(item.parkingSummary || '可使用下方按鈕直接於 Google Maps 搜尋周邊停車場')}</span>
    </div>
    <div class="family-callout" style="margin-bottom:0;">
      <span>🚐</span>
      <span>大型七／八人座廂型車（車高 1.85–1.95m）請優先挑選<strong>平面停車場</strong>或限高 <strong>2.0m–2.1m 以上</strong>之停車場，避開 1.55m 機械塔。</span>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <a class="action-btn btn-dir" style="background:var(--parking);" href="${gmapsNearbyParkingUrl(baseQuery, false)}" target="_blank" rel="noopener">
        🅿️ 開啟 Google Maps 搜尋「附近停車場 (駐車場)」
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
  const modalTitle = document.getElementById('parkingModalTitle');
  const modalBody = document.getElementById('parkingModalBody');

  modalTitle.textContent = `🅿️ ${zone.title}（${zone.hotelName}）`;
  modalBody.innerHTML = `
    <p style="font-size:13.5px;color:var(--text-secondary);">${escapeHtml(zone.summary)}</p>
    <div class="stop-actions" style="margin-top:0;">
      <a class="action-btn btn-dir" style="background:var(--parking);" href="${gmapsNearbyParkingUrl(zone.regionQuery, false)}" target="_blank" rel="noopener">🅿️ Google 搜周邊停車場</a>
      <a class="action-btn btn-parking" href="${gmapsNearbyParkingUrl(zone.regionQuery, true)}" target="_blank" rel="noopener">🚐 專找平面停車場</a>
    </div>
    ${zone.lots
      .map(
        (lot) => `
      <div class="parking-lot-card" style="padding:12px;">
        <div>
          <div style="font-weight:700;font-size:14px;">${escapeHtml(lot.name)}</div>
          <div style="font-size:12px;color:var(--text-muted);">📍 ${escapeHtml(lot.address)}</div>
          <div class="lot-tags">${lot.tags.map((t) => `<span class="lot-tag">${escapeHtml(t)}</span>`).join('')}</div>
          <p style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(lot.note)}</p>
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

// ===== Modal: Time Simulator =====
const SIM_PRESETS = [
  { label: '⚡ 恢復即時時間（目前時間）', value: null, desc: '預設模式' },
  { label: 'Day 3 中午（蘆北海濱公園後）', value: '2027-01-14T12:30:00+09:00', desc: '01/14 12:30' },
  { label: 'Day 6 上午（柳川暖桌船進行中）', value: '2027-01-17T11:15:00+09:00', desc: '01/17 11:15' },
  { label: 'Day 8 豪斯登堡（午休／下午場前）', value: '2027-01-19T13:10:00+09:00', desc: '01/19 13:10' },
  { label: 'Day 12 返台日（動植物園進行中）', value: '2027-01-23T14:00:00+09:00', desc: '01/23 14:00' },
];

function openSimModal() {
  const presetsEl = document.getElementById('simPresets');
  presetsEl.innerHTML = SIM_PRESETS.map((p) => {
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
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `view-${tabName}`);
  });
  document.querySelectorAll('[data-action="switch-tab"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  if (tabName === 'itinerary') renderItinerary();
  else if (tabName === 'parking') renderParkingView();
  else if (tabName === 'htb') renderHtbView();
  else if (tabName === 'overview') renderOverviewView();

  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
}

// ===== Event Delegation =====
function setupEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    if (action === 'switch-tab') {
      switchTab(el.dataset.tab);
    } else if (action === 'set-past-mode') {
      state.pastMode = el.dataset.mode;
      localStorage.setItem('kumamoto_past_mode', state.pastMode);
      state.showHiddenPastDays = false;
      state.expandedPastStopDays.clear();
      renderItinerary();
    } else if (action === 'set-team') {
      state.selectedTeam = el.dataset.team;
      localStorage.setItem('kumamoto_team', state.selectedTeam);
      renderItinerary();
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
      const schedule = computeScheduleStatus(getNowMs());
      if (schedule.dayStatusMap.get(dayNum) === 'past' && state.pastMode === 'hide' && !state.showHiddenPastDays) {
        state.showHiddenPastDays = true;
        renderItinerary();
      }
      const target = document.getElementById(`day-${dayNum}`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      renderHtbView();
    } else if (action === 'reset-checklist') {
      state.checkedItems.clear();
      localStorage.setItem('kumamoto_checklist', '[]');
      renderOverviewView();
    }
  });

  // Checkbox handler
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-action="toggle-check"]');
    if (!el) return;
    const id = el.dataset.checkId;
    if (el.checked) state.checkedItems.add(id);
    else state.checkedItems.delete(id);
    localStorage.setItem('kumamoto_checklist', JSON.stringify([...state.checkedItems]));
    renderOverviewView();
  });

  // Backdrop close
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.remove('open');
    });
  });

  // Custom simulation form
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

  // Live parking filter input (persistent DOM node for smooth CJK IME composition)
  const parkingFilterInput = document.getElementById('parkingFilterInput');
  if (parkingFilterInput) {
    parkingFilterInput.addEventListener('input', (e) => {
      state.parkingFilterText = e.target.value;
      renderParkingView();
    });
  }

  // Custom Parking Google Maps Quick Finder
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

  // Expand/collapse alternative accordions cleanly when crossing tablet breakpoint
  const mq = window.matchMedia('(min-width: 768px)');
  mq.addEventListener('change', () => {
    if (state.activeTab === 'itinerary') renderItinerary();
  });

  // Refresh live time every 30s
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
  renderParkingView();
  renderHtbView();
  renderOverviewView();
}

init();
