const modal = document.getElementById('modal');
const form = document.getElementById('addForm');
const toast = document.getElementById('toast');
const appShell = document.getElementById('appShell');
const authGate = document.getElementById('authGate');
const loginForm = document.getElementById('loginForm');
const authMessage = document.getElementById('authMessage');
const dataError = document.getElementById('dataError');
const addHeaderButton = document.getElementById('addFromHeader');
const liveStatus = document.getElementById('liveStatus');
const signOutButton = document.getElementById('signOutBtn');
const DEMO_STORAGE_KEY = 'gridshield-demo-state';
let transformerCache = {};
let alarmCache = {};
let transformerMap;
let transformerMarkerLayer;
let firebaseTransformerRef;
let firebaseAlarmRef;
let selectedRegion = 'all';
let selectedDistrict = 'all';
const openModal = () => modal.classList.add('open');
const closeModal = () => modal.classList.remove('open');

function removePresentationArtifacts() {
  document.querySelector('.sidebar')?.replaceChildren();
  document.querySelector('.hero-strip')?.replaceChildren(document.createTextNode('Enhanced Vandalism And Theft Detection System'));
  document.querySelectorAll('.stat-card').forEach(card => card.querySelectorAll('.stat-icon, .spark, small').forEach(element => element.remove()));
  document.querySelector('#viewAll')?.remove();
  document.querySelector('#exportLogs')?.replaceChildren(document.createTextNode('Export to Excel'));
  document.querySelectorAll('.activity-icon, .sensor-symbol, .pulse, .maintenance-status-dot').forEach(element => element.remove());
  document.querySelector('.sensor-panel h3')?.replaceChildren(document.createTextNode('Sensor status'));
  document.querySelector('.sensor-panel .panel-kicker')?.replaceChildren(document.createTextNode('LIVE TELEMETRY'));
  document.querySelector('.map-footer')?.replaceChildren();
  const mapButton = document.querySelector('#addFromMap');
  if (mapButton) mapButton.textContent = 'Add transformer';
  const closeButton = document.querySelector('#closeModal');
  if (closeButton) closeButton.textContent = 'Close';
  document.querySelectorAll('.primary-btn span').forEach(element => element.remove());
  document.querySelector('.toast > span')?.remove();
}

document.addEventListener('change', event => {
  if (event.target.id === 'assetSelect') {
    const kicker = document.querySelector('.sensor-panel .panel-kicker');
    if (kicker) {
      kicker.textContent = 'LIVE TELEMETRY';
      kicker.style.color = '';
    }
  }
});

const defaultDemoState = {
  transformers: {
    'TX-001': {
      online: true,
      site: 'Blantyre CBD Substation',
      coordinates: { latitude: -15.7861, longitude: 35.0058 },
      installedOn: '2024-02-11',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-002': {
      online: true,
      site: 'Limbe Feeder',
      coordinates: { latitude: -15.8188, longitude: 35.0644 },
      installedOn: '2024-03-15',
      sensors: { pirMotion: true, earthWireIntact: false, buzzerActive: true }
    },
    'TX-003': {
      online: true,
      site: 'Chileka Feeder',
      coordinates: { latitude: -15.6792, longitude: 34.9741 },
      installedOn: '2024-04-04',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-004': {
      online: false,
      site: 'Queen Elizabeth Central Hospital',
      region: 'Southern',
      district: 'Blantyre',
      coordinates: { latitude: -15.7936, longitude: 35.0063 },
      installedOn: '2024-06-19',
      sensors: { pirMotion: true, earthWireIntact: true, buzzerActive: false }
    },
    'TX-006': {
      online: true,
      site: 'Mzuzu Substation',
      region: 'Northern',
      district: 'Mzimba',
      coordinates: { latitude: -11.4583, longitude: 34.0151 },
      installedOn: '2024-08-07',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-007': {
      online: true,
      site: 'Karonga Feeder',
      region: 'Northern',
      district: 'Karonga',
      coordinates: { latitude: -9.9333, longitude: 33.9333 },
      installedOn: '2024-08-21',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-008': {
      online: true,
      site: 'Lilongwe City Feeder',
      region: 'Central',
      district: 'Lilongwe',
      coordinates: { latitude: -13.9626, longitude: 33.7741 },
      installedOn: '2024-09-03',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-009': {
      online: true,
      site: 'Salima Feeder',
      region: 'Central',
      district: 'Salima',
      coordinates: { latitude: -13.7803, longitude: 34.4586 },
      installedOn: '2024-09-17',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-010': {
      online: true,
      site: 'Blantyre Polytechnic Transformer',
      region: 'Southern',
      district: 'Blantyre',
      coordinates: { latitude: -15.7867, longitude: 35.0014 },
      installedOn: '2024-10-02',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    },
    'TX-011': {
      online: true,
      site: 'Zomba Feeder',
      region: 'Southern',
      district: 'Zomba',
      coordinates: { latitude: -15.3875, longitude: 35.3188 },
      installedOn: '2024-10-16',
      sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
    }
  },
  alarms: {
    'alarm-101': {
      active: true,
      createdAt: Date.now() - 1000 * 60 * 12,
      severity: 'HIGH',
      transformerId: 'TX-002',
      message: 'Earth wire continuity lost',
      type: 'earth-wire'
    },
    'alarm-102': {
      active: true,
      createdAt: Date.now() - 1000 * 60 * 38,
      severity: 'MEDIUM',
      transformerId: 'TX-004',
      message: 'Unexpected vibration detected',
      type: 'vibration'
    },
    'alarm-103': {
      active: false,
      createdAt: Date.now() - 1000 * 60 * 60,
      severity: 'INFO',
      transformerId: 'TX-001',
      message: 'System heartbeat received',
      type: 'heartbeat'
    }
  }
};

const blantyreInstallations = [
  { site: 'Blantyre CBD Substation', district: 'Blantyre', coordinates: { latitude: -15.7861, longitude: 35.0058 } },
  { site: 'Limbe Feeder', district: 'Blantyre', coordinates: { latitude: -15.8188, longitude: 35.0644 } },
  { site: 'Chileka Feeder', district: 'Blantyre', coordinates: { latitude: -15.6792, longitude: 34.9741 } },
  { site: 'Queen Elizabeth Central Hospital', district: 'Blantyre', coordinates: { latitude: -15.7936, longitude: 35.0063 } },
  { site: 'Ndirande Feeder', district: 'Blantyre', coordinates: { latitude: -15.8047, longitude: 35.0353 } }
];

const regionalInstallations = [
  { id: 'TX-006', site: 'Mzuzu Substation', region: 'Northern', district: 'Mzimba', coordinates: { latitude: -11.4583, longitude: 34.0151 } },
  { id: 'TX-007', site: 'Karonga Feeder', region: 'Northern', district: 'Karonga', coordinates: { latitude: -9.9333, longitude: 33.9333 } },
  { id: 'TX-008', site: 'Lilongwe City Feeder', region: 'Central', district: 'Lilongwe', coordinates: { latitude: -13.9626, longitude: 33.7741 } },
  { id: 'TX-009', site: 'Salima Feeder', region: 'Central', district: 'Salima', coordinates: { latitude: -13.7803, longitude: 34.4586 } },
  { id: 'TX-010', site: 'Blantyre Polytechnic Transformer', region: 'Southern', district: 'Blantyre', coordinates: { latitude: -15.7867, longitude: 35.0014 } },
  { id: 'TX-011', site: 'Zomba Feeder', region: 'Southern', district: 'Zomba', coordinates: { latitude: -15.3875, longitude: 35.3188 } }
];

const malawiDistricts = {
  Northern: ['Chitipa', 'Karonga', 'Likoma', 'Mzimba', 'Nkhata Bay', 'Rumphi'],
  Central: ['Dedza', 'Dowa', 'Kasungu', 'Lilongwe', 'Mchinji', 'Nkhotakota', 'Ntcheu', 'Ntchisi', 'Salima'],
  Southern: ['Balaka', 'Blantyre', 'Chikwawa', 'Chiradzulu', 'Machinga', 'Mangochi', 'Mulanje', 'Mwanza', 'Nsanje', 'Neno', 'Phalombe', 'Thyolo', 'Zomba']
};

function isInMalawi(coordinates) {
  const latitude = Number(coordinates?.latitude);
  const longitude = Number(coordinates?.longitude);
  return latitude >= -17.95 && latitude <= -9.3 && longitude >= 32.6 && longitude <= 35.95;
}

function getEventTimestamp(timestamp) {
  const textValue = String(timestamp ?? '');
  const numericValue = Number(textValue);
  if (Number.isFinite(numericValue) && numericValue > 0) {
    return numericValue < 100000000000 ? numericValue * 1000 : numericValue;
  }
  const parsedDate = new Date(textValue);
  return Number.isNaN(parsedDate.getTime()) ? NaN : parsedDate.getTime();
}

function formatEventDateTime(timestamp) {
  const textValue = String(timestamp ?? '');
  const value = getEventTimestamp(textValue);
  if (!Number.isFinite(value) || value <= 0) {
    return textValue || 'Time unavailable';
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(value));
}

function decorateActivityTimes() {
  document.querySelectorAll('#activityList time[datetime]').forEach(timeElement => {
    const timestamp = timeElement.getAttribute('datetime');
    const parsedDate = new Date(timestamp);
    if (!Number.isNaN(parsedDate.getTime())) {
      timeElement.textContent = new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(parsedDate);
    }
  });
}

function escapeCsvValue(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function exportActivityLogs() {
  const visibleTransformers = getFilteredTransformers(transformerCache);
  const logs = Object.values(alarmCache || {})
    .filter(alarm => visibleTransformers[alarm.transformerId])
    .sort((left, right) => getEventTimestamp(right.createdAt) - getEventTimestamp(left.createdAt));
  const rows = [
    ['Date and time', 'Transformer ID', 'Site', 'Region', 'District', 'Activity', 'Type', 'Severity', 'Status', 'Latitude', 'Longitude'],
    ...logs.map(alarm => {
      const transformer = visibleTransformers[alarm.transformerId] || {};
      const coordinates = transformer.coordinates || {};
      return [
        formatEventDateTime(alarm.createdAt),
        alarm.transformerId || '',
        transformer.site || '',
        transformer.region || '',
        transformer.district || '',
        alarm.message || alarm.type || 'Security event',
        alarm.type || '',
        String(alarm.severity || 'INFO').toUpperCase(),
        alarm.active ? 'Active' : 'Logged',
        coordinates.latitude ?? '',
        coordinates.longitude ?? ''
      ];
    })
  ];
  const csv = `\uFEFF${rows.map(row => row.map(escapeCsvValue).join(',')).join('\r\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `gridshield-activity-logs-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function normalizeTransformerLocations(transformers) {
  const normalized = {};
  Object.entries(transformers || {}).forEach(([id, transformer], index) => {
    const regionalInstallation = regionalInstallations.find(item => item.id === id);
    const installation = blantyreInstallations[index % blantyreInstallations.length];
    const fallback = regionalInstallation || installation;
    const location = isInMalawi(transformer?.coordinates) ? transformer.coordinates : fallback.coordinates;
    normalized[id] = {
      ...transformer,
      site: isInMalawi(transformer?.coordinates) ? (transformer.site || fallback.site) : fallback.site,
      region: transformer?.region || fallback.region || 'Southern',
      district: transformer?.district || fallback.district,
      coordinates: location
    };
  });
  return normalized;
}

function getFilteredTransformers(transformers) {
  return Object.fromEntries(Object.entries(transformers).filter(([, transformer]) => (
    (selectedRegion === 'all' || transformer.region === selectedRegion) &&
    (selectedDistrict === 'all' || transformer.district === selectedDistrict)
  )));
}

function isTransformerOnline(transformer) {
  const lastSeen = Number(transformer?.lastSeen);
  return transformer?.online === true && Number.isFinite(lastSeen) &&
    lastSeen > 0 && Date.now() - lastSeen < 60000 && lastSeen - Date.now() < 60000;
}

function updateDistrictOptions() {
  const districtSelect = document.getElementById('districtSelect');
  if (!districtSelect) return;
  const districts = selectedRegion === 'all'
    ? Object.values(malawiDistricts).flat().sort()
    : malawiDistricts[selectedRegion] || [];
  districtSelect.innerHTML = '<option value="all">All districts</option>' +
    districts.map(district => `<option value="${district}">${district} District</option>`).join('');
  districtSelect.disabled = selectedRegion === 'all';
  if (!districts.includes(selectedDistrict)) selectedDistrict = 'all';
  districtSelect.value = selectedDistrict;
}

function initializeLocationFilters() {
  const regionSelect = document.getElementById('regionSelect');
  const districtSelect = document.getElementById('districtSelect');
  if (!regionSelect || !districtSelect) return;
  updateDistrictOptions();
  regionSelect.addEventListener('change', () => {
    selectedRegion = regionSelect.value;
    selectedDistrict = 'all';
    updateDistrictOptions();
    renderDashboardFromState({ transformers: transformerCache, alarms: alarmCache });
  });
  districtSelect.addEventListener('change', () => {
    selectedDistrict = districtSelect.value;
    renderDashboardFromState({ transformers: transformerCache, alarms: alarmCache });
  });
}

function getDemoState() {
  try {
    const saved = localStorage.getItem(DEMO_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        transformers: { ...defaultDemoState.transformers, ...(parsed.transformers || {}) },
        alarms: { ...defaultDemoState.alarms, ...(parsed.alarms || {}) }
      };
    }
  } catch (error) {
    console.warn('Unable to read demo dashboard state:', error);
  }
  return JSON.parse(JSON.stringify(defaultDemoState));
}

function saveDemoState(state) {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    console.warn('Unable to persist demo dashboard state:', error);
    return false;
  }
}

function initializeTransformerMap() {
  const mapElement = document.getElementById('transformerMap');
  if (!mapElement || !window.L || transformerMap) return;
  transformerMap = window.L.map(mapElement, { zoomControl: true }).setView([-15.7861, 35.0058], 10);
  window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, OpenStreetMap contributors'
  }).addTo(transformerMap);
  transformerMarkerLayer = window.L.layerGroup().addTo(transformerMap);
}

function updateTransformerMap(transformers, alarms) {
  initializeTransformerMap();
  if (!transformerMap || !transformerMarkerLayer) return;
  transformerMarkerLayer.clearLayers();
  const alarmEntries = Object.values(alarms || {});
  Object.entries(transformers || {}).forEach(([id, transformer]) => {
    const latitude = Number(transformer?.coordinates?.latitude);
    const longitude = Number(transformer?.coordinates?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    const hasAlarm = alarmEntries.some(alarm => alarm.transformerId === id && alarm.active);
    const status = transformer.maintenanceMode ? 'maintenance' : hasAlarm ? 'alert' : 'online';
    const icon = window.L.divIcon({
      className: '',
      html: `<div class="map-pin-marker ${status}" title="${id}"></div>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -8]
    });
    const marker = window.L.marker([latitude, longitude], { icon }).bindPopup(
      `<strong>${id} · ${transformer.site || 'Transformer site'}</strong><small>${status === 'maintenance' ? 'Maintenance mode' : status === 'alert' ? 'Vandalism or theft detected' : 'Armed / healthy'}<br>${transformer.district || 'Unknown'} District · ${transformer.region || 'Malawi'} Region<br>${latitude.toFixed(4)}, ${longitude.toFixed(4)} · Malawi</small>`
    );
    marker.on('click', () => {
      const option = [...document.getElementById('assetSelect').options].find(item => item.value.startsWith(id));
      if (option) document.getElementById('assetSelect').value = option.value;
      document.getElementById('assetSelect').dispatchEvent(new Event('change'));
    });
    marker.addTo(transformerMarkerLayer);
  });
}

function setTelemetryStatus(elementId, label, state) {
  const element = document.getElementById(elementId);
  if (!element) return;
  element.textContent = label;
  element.className = `status-chip ${state}`;
}

function renderSelectedTelemetry() {
  const transformerId = document.getElementById('assetSelect')?.value.split(' ')[0];
  const transformer = transformerCache[transformerId];
  const sensors = transformer?.sensors || {};
  if (!transformer || !transformerId) {
    document.getElementById('vibrationValue').textContent = 'MPU6050 · no transformer selected';
    document.getElementById('motionValue').textContent = 'PIR sensor · no transformer selected';
    document.getElementById('wireValue').textContent = 'Continuity · no transformer selected';
    document.getElementById('gsmValue').textContent = 'Signal strength · no transformer selected';
    return;
  }

  const vibrationG = Number(sensors.vibrationG);
  const tiltDegrees = Number(sensors.tiltDegrees);
  const vibrationText = Number.isFinite(vibrationG) ? `${vibrationG.toFixed(2)} g movement` : 'waiting for telemetry';
  const tiltText = Number.isFinite(tiltDegrees) ? `${tiltDegrees.toFixed(1)}° tilt` : 'tilt waiting for telemetry';
  document.getElementById('vibrationValue').textContent = `MPU6050 · ${vibrationText} · ${tiltText}`;
  const vibrationDetected = sensors.vibrationDetected === true || vibrationG > 0.15 || Math.abs(tiltDegrees) > 5;
  setTelemetryStatus('vibrationStatus', vibrationDetected ? 'Alert' : Number.isFinite(vibrationG) ? 'Normal' : 'Waiting', vibrationDetected ? 'alarm' : 'normal');

  const motion = sensors.pirMotion === true;
  document.getElementById('motionValue').textContent = `PIR sensor · ${motion ? 'movement detected' : 'no movement'}`;
  setTelemetryStatus('motionStatus', motion ? 'Detected' : 'Clear', motion ? 'alarm' : 'normal');

  const earthWireIntact = sensors.earthWireIntact !== false;
  document.getElementById('wireValue').textContent = `Continuity · ${earthWireIntact ? 'intact' : 'broken'}`;
  setTelemetryStatus('wireStatus', earthWireIntact ? 'Intact' : 'Broken', earthWireIntact ? 'normal' : 'alarm');

  const gsmSignal = Number(sensors.gsmSignalDbm);
  document.getElementById('gsmValue').textContent = `Signal strength · ${Number.isFinite(gsmSignal) ? `${gsmSignal} dBm` : 'waiting for telemetry'}`;
  const gsmState = !Number.isFinite(gsmSignal) ? 'muted' : gsmSignal >= -85 ? 'normal' : 'alarm';
  setTelemetryStatus('gsmStatus', !Number.isFinite(gsmSignal) ? 'Waiting' : gsmSignal >= -85 ? 'Strong' : 'Weak', gsmState);

  const buzzerActive = sensors.buzzerActive === true;
  document.getElementById('buzzerValue').textContent = `Alarm output channel · ${buzzerActive ? 'active' : 'standby'}`;
  setTelemetryStatus('buzzerStatus', buzzerActive ? 'Active' : 'Standby', buzzerActive ? 'alarm' : 'muted');
}

function renderMaintenanceList(transformers) {
  const maintenanceList = document.getElementById('maintenanceList');
  if (!maintenanceList) return;
  const active = Object.entries(transformers).filter(([, transformer]) => transformer.maintenanceMode);
  maintenanceList.innerHTML = active.length
    ? `<div class="maintenance-list-title">Maintenance mode active</div>${active.map(([id, transformer]) =>
      `<div class="maintenance-item"><div><strong>${id} · ${transformer.site || 'Transformer site'}</strong><small>${transformer.district || 'Unknown'} District · ${transformer.region || 'Malawi'} Region</small></div></div>`
    ).join('')}`
    : '<div class="maintenance-list-empty">No transformers in maintenance mode</div>';
}

function renderDashboardFromState(state = getDemoState()) {
  const transformers = normalizeTransformerLocations(state.transformers || {});
  transformerCache = transformers;
  alarmCache = state.alarms || {};
  const visibleTransformers = getFilteredTransformers(transformers);
  const ids = Object.keys(visibleTransformers);
  const assetTotal = document.getElementById('assetTotal');
  const onlineTotal = document.getElementById('onlineTotal');
  const mapAssetCount = document.getElementById('mapAssetCount');
  const navAssetCount = document.getElementById('navAssetCount');
  const alarmTotal = document.getElementById('alarmTotal');
  const activityList = document.getElementById('activityList');
  const assetSelect = document.getElementById('assetSelect');
  updateTransformerMap(visibleTransformers, state.alarms);

  if (assetTotal) {
    const totalText = String(ids.length || 0).padStart(2, '0');
    assetTotal.textContent = totalText;
    if (mapAssetCount) mapAssetCount.textContent = totalText;
    if (navAssetCount) navAssetCount.textContent = totalText;
  }

  if (onlineTotal) {
    const online = ids.filter(id => isTransformerOnline(visibleTransformers[id])).length;
    onlineTotal.textContent = String(online || 0).padStart(2, '0');
  }

  const alarmEntries = Object.values(state.alarms || {})
    .filter(alarm => visibleTransformers[alarm.transformerId])
    .sort((left, right) => getEventTimestamp(right.createdAt) - getEventTimestamp(left.createdAt));
  if (alarmTotal) {
    const activeAlarmCount = alarmEntries.filter(alarm => alarm.active).length;
    const online = ids.filter(id => isTransformerOnline(visibleTransformers[id])).length;
    alarmTotal.textContent = String(activeAlarmCount || 0).padStart(2, '0');
    const navAlarmCount = document.getElementById('navAlarmCount');
    if (navAlarmCount) navAlarmCount.textContent = String(activeAlarmCount || 0).padStart(2, '0');
    const eventTotal = document.getElementById('eventTotal');
    if (eventTotal) eventTotal.textContent = String(alarmEntries.length).padStart(2, '0');
  }

  if (assetSelect) {
    const options = ids.length ? ids.map(id => {
      const transformer = visibleTransformers[id];
      const site = transformer?.site || 'Unassigned site';
      return `${id} · ${site}`;
    }) : [];
    assetSelect.innerHTML = options.length
      ? options.map(value => `<option>${value}</option>`).join('')
      : '<option value="" disabled selected>No transformers in selected area</option>';
    const currentValue = assetSelect.value || options[0];
    if (options.includes(currentValue)) {
      assetSelect.value = currentValue;
    } else if (options.length) {
      assetSelect.value = options[0];
    }
    assetSelect.dispatchEvent(new Event('change'));
  }

  if (activityList) {
    activityList.innerHTML = alarmEntries.slice(0, 5).map(alarm => {
      const severity = String(alarm.severity || 'INFO').toLowerCase();
      const icon = severity === 'high' ? '!' : severity === 'medium' ? '⌁' : '✓';
      const transformer = transformers[alarm.transformerId] || {};
      const coordinates = transformer.coordinates || {};
      const location = `${transformer.site || 'Unknown site'} · ${coordinates.latitude ?? 'N/A'}, ${coordinates.longitude ?? 'N/A'}`;
      return `<div class="activity-row"><div class="activity-icon ${severity === 'high' ? 'red-icon' : severity === 'medium' ? 'amber-icon bolt-upright' : 'green-icon'}">${icon}</div><div><strong>${alarm.message || alarm.type || 'Security event'}</strong><span>${alarm.transformerId || 'Unknown transformer'}</span><span class="alarm-location"><strong>Site:</strong> ${location}</span></div><time datetime="${alarm.createdAt || ''}">${formatEventDateTime(alarm.createdAt)}</time><span class="severity ${severity}">${String(alarm.severity || 'INFO').toUpperCase()}</span></div>`;
    }).join('');
    decorateActivityTimes();
  }
  renderMaintenanceList(visibleTransformers);
  renderSelectedTelemetry();
  removePresentationArtifacts();

}

function updateNetworkSummary(total, online, alarms) {
  const activeAlarms = Object.values(alarms).filter(alarm => alarm.active).length;
  const availability = total ? Math.round((online / total) * 100) : 0;
  const regionLabel = selectedDistrict !== 'all'
    ? `${selectedDistrict} District`
    : selectedRegion === 'all' ? 'all Malawi regions' : `${selectedRegion} Region`;
  const subtitle = document.querySelector('.topbar h1');
  let summary = document.getElementById('coverageStatus');
  if (!summary && subtitle) {
    summary = document.createElement('p');
    summary.id = 'coverageStatus';
    summary.className = 'topbar-subtitle';
    subtitle.insertAdjacentElement('afterend', summary);
  }
  if (summary) summary.textContent = `${online}/${total} online across ${regionLabel}${activeAlarms ? ` · ${activeAlarms} active alarm${activeAlarms === 1 ? '' : 's'}` : ' · no active alarms'}`;
  const availabilityDetail = document.querySelector('#onlineTotal + small');
  if (availabilityDetail) availabilityDetail.replaceChildren();
}

function initializeNavigation() {
  const navItems = document.querySelectorAll('.nav-item');
  const alarmBadge = document.querySelector('#navAlarms b');
  if (alarmBadge) alarmBadge.id = 'navAlarmCount';
  document.querySelectorAll('.bolt-upright').forEach(element => { element.textContent = '\u26a1'; });
  const targets = {
    Overview: '.hero-strip',
    'Transformer assets': '.map-section',
    'Alarm center': '.activity-panel'
  };
  navItems.forEach(item => {
    const icon = item.querySelector('span');
    if (icon) {
      const label = item.textContent.trim();
      icon.textContent = label.startsWith('Overview') ? '◈' : label.startsWith('Transformer') ? '⚡' : '⊙';
    }
    item.addEventListener('click', () => {
      navItems.forEach(navItem => navItem.classList.toggle('active', navItem === item));
      const label = item.textContent.trim().replace(/\d/g, '').trim();
      document.querySelector(targets[label])?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function startFirebaseTelemetry() {
  const config = window.GRIDSHIELD_FIREBASE_CONFIG;
  if (!config?.apiKey || config.apiKey.startsWith('YOUR_') || !window.firebase) {
    showDataError('Firebase is unavailable. Live transformer data cannot be displayed.');
    return;
  }
  if (!firebase.apps.length) firebase.initializeApp(config);
  const database = firebase.database();
  if (firebaseTransformerRef) return;
  // The public dashboard reads live data; control writes remain administrator-only.
  firebaseTransformerRef = database.ref('transformers');
  firebaseTransformerRef.on('value', snapshot => {
    const transformers = normalizeTransformerLocations(snapshot.val() || {});
    transformerCache = transformers;
    const mostRecentUpdate = Math.max(0, ...Object.values(transformers).map(item => Number(item.lastSeen) || 0));
    liveStatus.textContent = !Object.keys(transformers).length
      ? 'Firebase connected · no transformers registered'
      : Object.values(transformers).some(isTransformerOnline)
        ? 'Firebase connected · receiving ESP32 telemetry'
        : `Firebase connected · last ESP32 update ${mostRecentUpdate ? new Date(mostRecentUpdate).toLocaleString() : 'unavailable'}`;
    dataError.hidden = true;
    renderDashboardFromState({ transformers, alarms: alarmCache });
    const ids = Object.keys(getFilteredTransformers(transformers));
    document.getElementById('assetTotal').textContent = String(ids.length).padStart(2, '0');
    document.getElementById('mapAssetCount')?.remove();
    document.getElementById('navAssetCount')?.remove();
    const online = ids.filter(id => isTransformerOnline(transformers[id])).length;
    document.getElementById('onlineTotal').textContent = String(online).padStart(2, '0');
  }, error => {
    console.error('Unable to read transformer telemetry:', error);
    showDataError(`Could not load transformer data: ${error.message}`);
  });

  firebaseAlarmRef = database.ref('alarms').limitToLast(20);
  firebaseAlarmRef.on('value', snapshot => {
    alarmCache = snapshot.val() || {};
    renderDashboardFromState({ transformers: transformerCache, alarms: alarmCache });
  }, error => {
    console.error('Unable to read alarm events:', error);
    showDataError(`Could not load alarm events: ${error.message}`);
  });
}

function initializeFirebaseAccess() {
  if (window.GRIDSHIELD_PROTOTYPE_MODE === true) {
    authGate.hidden = true;
    appShell.hidden = false;
    signOutButton.hidden = true;
    liveStatus.textContent = 'Prototype mode · local sample data';
    renderDashboardFromState();
    return;
  }
  const config = window.GRIDSHIELD_FIREBASE_CONFIG;
  const firebaseConfigured = config?.apiKey && !config.apiKey.startsWith('YOUR_');
  if (!firebaseConfigured) {
    appShell.hidden = false;
    liveStatus.textContent = 'Demo mode · local only';
    addHeaderButton.hidden = false;
    renderDashboardFromState();
    return;
  }

  authGate.hidden = false;
  appShell.hidden = true;
  if (!window.firebase?.auth) {
    showAuthMessage('Firebase Authentication could not be loaded. Check your internet connection and reload.');
    return;
  }

  if (!firebase.apps.length) firebase.initializeApp(config);
  const auth = firebase.auth();
  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    const loginButton = document.getElementById('loginButton');
    const formData = new FormData(loginForm);
    loginButton.disabled = true;
    showAuthMessage('');
    try {
      await auth.signInWithEmailAndPassword(formData.get('email'), formData.get('password'));
    } catch (error) {
      console.error('Dashboard sign-in failed:', error);
      showAuthMessage(error.message || 'Sign-in failed. Check your credentials and try again.');
    } finally {
      loginButton.disabled = false;
    }
  });
  signOutButton.addEventListener('click', () => {
    auth.signOut().catch(error => {
      console.error('Dashboard sign-out failed:', error);
      showAuthMessage(`Sign-out failed: ${error.message}`);
    });
  });
  auth.onAuthStateChanged(user => {
    const adminUid = config.dashboardAdminUid;
    if (user && adminUid && adminUid !== 'REPLACE_WITH_DASHBOARD_ADMIN_UID' && user.uid === adminUid) {
      showAuthMessage('');
      authGate.hidden = true;
      appShell.hidden = false;
      signOutButton.hidden = false;
      addHeaderButton.hidden = false;
      dataError.hidden = true;
      liveStatus.textContent = 'Live telemetry';
      startFirebaseTelemetry();
      return;
    }

    stopFirebaseTelemetry();
    appShell.hidden = true;
    authGate.hidden = false;
    signOutButton.hidden = true;
    addHeaderButton.hidden = true;
    if (user) {
      showAuthMessage(adminUid === 'REPLACE_WITH_DASHBOARD_ADMIN_UID'
        ? 'Set dashboardAdminUid in firebase-config.js to your dashboard account UID before signing in.'
        : 'This account is not authorized for the dashboard.');
      auth.signOut().catch(error => {
        console.error('Unable to sign out unauthorized dashboard account:', error);
      });
    } else {
      showAuthMessage('');
    }
  });
}

function showAuthMessage(message) {
  if (authMessage) authMessage.textContent = message;
}

function showDataError(message) {
  if (!dataError) return;
  dataError.textContent = message;
  dataError.hidden = false;
}

function stopFirebaseTelemetry() {
  firebaseTransformerRef?.off();
  firebaseAlarmRef?.off();
  firebaseTransformerRef = null;
  firebaseAlarmRef = null;
  window.gridshieldDatabase = null;
}

function openLiveDashboard() {
  authGate.hidden = true;
  appShell.hidden = false;
  signOutButton.hidden = true;
  addHeaderButton.hidden = false;
  document.getElementById('addFromMap').hidden = false;
  liveStatus.textContent = 'Connecting to live telemetry';
  renderDashboardFromState({ transformers: {}, alarms: {} });
  startFirebaseTelemetry();
}

initializeLocationFilters();
initializeNavigation();
if (window.GRIDSHIELD_PROTOTYPE_MODE === true) {
  initializeFirebaseAccess();
} else {
  openLiveDashboard();
}

const sensorPanel = document.querySelector('.sensor-panel');
const sensorHead = sensorPanel?.querySelector('.panel-head');
const assetSelect = document.getElementById('assetSelect');
if (sensorHead && assetSelect) {
  const actions = document.createElement('div');
  actions.className = 'sensor-actions';
  assetSelect.parentNode.insertBefore(actions, assetSelect);
  actions.appendChild(assetSelect);
  const maintenanceButton = document.createElement('button');
  maintenanceButton.className = 'maintenance-btn';
  maintenanceButton.id = 'maintenanceBtn';
  maintenanceButton.textContent = 'Maintenance mode';
  actions.appendChild(maintenanceButton);
  const banner = document.createElement('div');
  banner.className = 'maintenance-banner';
  banner.innerHTML = '<strong>FULL MAINTENANCE MODE ACTIVE</strong><span>Sensor readings continue. Alarm outputs are temporarily suppressed for this transformer.</span>';
  sensorPanel.insertBefore(banner, sensorPanel.querySelector('.sensor-list'));
  const maintenanceList = document.createElement('div');
  maintenanceList.id = 'maintenanceList';
  maintenanceList.className = 'maintenance-list';
  sensorPanel.insertBefore(maintenanceList, sensorPanel.querySelector('.sensor-list'));

  const selectedTransformerId = () => assetSelect.value.split(' ')[0];
  const updateMaintenanceAvailability = () => {
    maintenanceButton.disabled = !assetSelect.value;
  };
  const updateMaintenanceIndicator = () => {
    const transformerId = selectedTransformerId();
    const transformer = transformerCache[transformerId];
    const active = Boolean(transformer?.maintenanceMode);
    const transformerName = assetSelect.options[assetSelect.selectedIndex]?.textContent || transformerId;
    banner.classList.toggle('visible', active);
    maintenanceButton.classList.toggle('active', active);
    maintenanceButton.textContent = active ? 'Arm transformer' : 'Maintenance mode';
    banner.innerHTML = active
      ? `<strong>${transformerName} IS IN MAINTENANCE MODE</strong><span>Sensor readings continue. Alarm outputs are temporarily suppressed for this transformer.</span>`
      : '';
  };
  const setMaintenanceMode = async (enabled) => {
    const transformerId = selectedTransformerId();
    if (!transformerId || !transformerCache[transformerId]) return;
    const transformerName = assetSelect.options[assetSelect.selectedIndex]?.textContent || transformerId;
    if (enabled && !window.confirm(`Place ${transformerId} in maintenance mode?`)) return;

    maintenanceButton.disabled = true;
    try {
      if (!window.firebase?.database) throw new Error('Firebase is unavailable.');
      const database = firebase.database();
      await database.ref(`commands/${transformerId}`).set({
        active: enabled,
        updatedAt: firebase.database.ServerValue.TIMESTAMP
      });
      await database.ref(`transformers/${transformerId}/maintenanceMode`).set(enabled);
    } catch (error) {
      console.error(`Unable to update maintenance mode for ${transformerId}:`, error);
      window.alert(error.message || `Maintenance mode could not be updated for ${transformerId}.`);
      return;
    } finally {
      updateMaintenanceAvailability();
    }

    transformerCache[transformerId].maintenanceMode = enabled;
    banner.classList.toggle('visible', enabled);
    maintenanceButton.classList.toggle('active', enabled);
    maintenanceButton.textContent = enabled ? 'End maintenance' : 'Maintenance mode';
    banner.innerHTML = enabled
      ? `<strong>${transformerName} IS IN MAINTENANCE MODE</strong><span>Sensor readings continue. Alarm outputs are temporarily suppressed for this transformer.</span>`
      : '';
    renderMaintenanceList(getFilteredTransformers(transformerCache));
    removePresentationArtifacts();
    updateTransformerMap(getFilteredTransformers(transformerCache), alarmCache);
  };
  maintenanceButton.addEventListener('click', () => setMaintenanceMode(!maintenanceButton.classList.contains('active')));
  assetSelect.addEventListener('change', () => {
    updateMaintenanceAvailability();
    updateMaintenanceIndicator();
    renderSelectedTelemetry();
  });
  updateMaintenanceAvailability();
  updateMaintenanceIndicator();
  renderDashboardFromState({ transformers: transformerCache, alarms: alarmCache });
}

document.getElementById('addFromMap').addEventListener('click', openModal);
document.getElementById('addFromHeader').addEventListener('click', openModal);
document.getElementById('closeModal').addEventListener('click', closeModal);
modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
document.getElementById('exportLogs')?.addEventListener('click', exportActivityLogs);

document.getElementById('assetSelect').addEventListener('change', event => {
  const transformerId = event.target.value.split(' ')[0];
  const isAlarm = Object.values(alarmCache).some(alarm => alarm.transformerId === transformerId && alarm.active);
  document.querySelector('.sensor-panel .panel-kicker').textContent = 'LIVE TELEMETRY';
  document.querySelector('.sensor-panel .panel-kicker').style.color = '';
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(form);
  const id = (data.get('id') || 'TX-005').toString().toUpperCase();
  const site = data.get('site') || 'New site';
  const coordinates = {
    latitude: Number(data.get('lat')) || 0,
    longitude: Number(data.get('lng')) || 0
  };

  const transformer = {
    online: false,
    site,
    region: 'Southern',
    district: 'Blantyre',
    coordinates,
    installedOn: data.get('date'),
    sensors: { pirMotion: false, earthWireIntact: true, buzzerActive: false }
  };

  if (!window.firebase?.database) {
    window.alert('Firebase is unavailable. Please reload and try again.');
    return;
  }
  try {
    const database = firebase.database();
    const assetRef = database.ref(`transformers/${id}`);
    const existing = await assetRef.once('value');
    if (existing.exists()) throw new Error(`${id} already exists. Choose a new transformer ID.`);
    await assetRef.set(transformer);
  } catch (error) {
    console.error(`Unable to register transformer ${id}:`, error);
    window.alert(error.message || `Transformer ${id} could not be registered.`);
    return;
  }
  closeModal(); form.reset(); toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3500);
});
