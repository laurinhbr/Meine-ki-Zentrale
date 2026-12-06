/**
 * Menüs: Hauptmenü (Fahrzeug- und Streckenwahl), Einstellungen, Steuerung,
 * Pause und Zielbildschirm.
 */
import { formatTime, medalFor, MEDAL_NAMES } from './hud.js';
import * as store from '../app/storage.js';

const $ = (id) => document.getElementById(id);

export class Menus {
  constructor(app) {
    this.app = app;
    this.carImages = {};
    this.trackImages = {};
    $('btnStart').addEventListener('click', () => app.startSelected());
    $('btnSettings').addEventListener('click', () => this.openSettings());
    $('btnHelp').addEventListener('click', () => this.open('help'));
    for (const id of ['settings', 'help']) {
      $(id).addEventListener('click', (e) => {
        if (e.target === $(id) || e.target.dataset.act === 'close') this.close(id);
      });
    }
    $('pause').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'resume') app.togglePause(false);
      if (act === 'restart') { app.togglePause(false); app.session?.restart(); }
      if (act === 'settings') this.openSettings();
      if (act === 'help') this.open('help');
      if (act === 'menu') app.showMenu();
    });
    $('finish').addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'restart') app.session?.restart();
      if (act === 'menu') app.showMenu();
    });
  }

  open(id) { $(id).classList.remove('hidden'); }
  close(id) { $(id).classList.add('hidden'); }
  isOpen(id) { return !$(id).classList.contains('hidden'); }
  anyDialogOpen() { return this.isOpen('settings') || this.isOpen('help'); }
  closeDialogs() { this.close('settings'); this.close('help'); }

  showMenu(on) { $('menu').classList.toggle('hidden', !on); }
  showPause(on) { $('pause').classList.toggle('hidden', !on); }
  hideFinish() { $('finish').classList.add('hidden'); }

  // ------------------------------------------------------------ Hauptmenü
  buildMenu(vehicles, tracks) {
    const app = this.app;
    const cc = $('carCards');
    cc.innerHTML = '';
    for (const v of vehicles) {
      const b = document.createElement('button');
      b.className = 'card';
      b.dataset.id = v.id;
      b.innerHTML = `<img alt="" src="${this.carImages[v.id] || ''}"><div><div class="name">${v.name}</div><div class="tag">${v.tagline}</div><div class="best"></div></div>`;
      b.addEventListener('click', () => { app.selectCar(v.id); });
      cc.appendChild(b);
    }
    const tc = $('trackCards');
    tc.innerHTML = '';
    for (const t of tracks) {
      const b = document.createElement('button');
      b.className = 'card';
      b.dataset.id = t.id;
      b.innerHTML = `<img alt="" src="${this.trackImages[t.id] || ''}"><div><div class="name">${t.name}</div><div class="tag">${t.subtitle}</div><div class="best"></div></div>`;
      b.addEventListener('click', () => { app.selectTrack(t.id); });
      tc.appendChild(b);
    }
    this.refresh();
  }

  refresh() {
    const app = this.app;
    for (const el of document.querySelectorAll('#carCards .card')) {
      el.classList.toggle('selected', el.dataset.id === app.selection.car);
      const best = app.selection.track !== 'proving' ? store.load(`best:${app.selection.track}:${el.dataset.id}`, null) : null;
      const tdef = app.trackDefs.find((t) => t.id === app.selection.track);
      const medal = best ? medalFor(best.time, tdef?.medals?.[el.dataset.id]) : null;
      el.querySelector('.best').innerHTML = best ? `<i class="medal ${medal}"></i> ${formatTime(best.time)}` : '';
    }
    for (const el of document.querySelectorAll('#trackCards .card')) {
      el.classList.toggle('selected', el.dataset.id === app.selection.track);
      const tdef = app.trackDefs.find((t) => t.id === el.dataset.id);
      if (el.dataset.id === 'proving') { el.querySelector('.best').textContent = 'Ohne Zeitmessung'; continue; }
      const best = store.load(`best:${el.dataset.id}:${app.selection.car}`, null);
      const medal = best ? medalFor(best.time, tdef?.medals?.[app.selection.car]) : 'none';
      const m = tdef?.medals?.[app.selection.car];
      el.querySelector('.best').innerHTML = best
        ? `<i class="medal ${medal}"></i> Bestzeit ${formatTime(best.time)}`
        : (m ? `<i class="medal gold"></i> Gold: ${formatTime(m.gold)}` : '');
    }
    this.renderCarInfo();
  }

  renderCarInfo() {
    const app = this.app;
    const v = app.vehicles.find((x) => x.id === app.selection.car);
    if (!v) return;
    const s = v.spec;
    const e = v.engine;
    const peakKw = Math.round(maxPower(e) / 1000);
    const peakNm = Math.max(...e.torqueCurve.map((p) => p[1]));
    const all = app.vehicles.map((x) => ({ pw: maxPower(x.engine) / x.chassis.mass, grip: (x.spec.tires.front.mu + x.spec.tires.rear.mu) / 2, mass: x.chassis.mass }));
    const pw = maxPower(e) / v.chassis.mass;
    const maxPw = Math.max(...all.map((a) => a.pw));
    const grip = (s.tires.front.mu + s.tires.rear.mu) / 2 + (v.aero.liftArea || 0) * 0.05;
    const agility = 1 - (v.chassis.mass - 1000) / 1000 + 0.15;
    $('carInfo').innerHTML = `
      <div class="layout">${v.layoutLabel}</div>
      <h2>${v.name}</h2>
      <p>${v.description}</p>
      <div class="specs">
        <div class="spec"><b>${Math.round(peakKw * 1.36)} PS</b><span>${peakKw} kW</span></div>
        <div class="spec"><b>${peakNm} Nm</b><span>max. Drehmoment</span></div>
        <div class="spec"><b>${v.chassis.mass} kg</b><span>Gewicht</span></div>
        <div class="spec"><b>${Math.round(s.weightFront * 100)} : ${Math.round(100 - s.weightFront * 100)}</b><span>Gewicht v : h</span></div>
      </div>
      <div class="statbars">
        ${statBar('Leistung', pw / maxPw)}
        ${statBar('Haftung', Math.min(1, (grip - 0.9) / 0.45))}
        ${statBar('Wendigkeit', Math.min(1, Math.max(0.15, agility)))}
        ${statBar('Gänge', v.transmission.ratios.length / 7)}
      </div>`;
  }

  // ------------------------------------------------------------ Einstellungen
  openSettings() {
    const app = this.app;
    const s = app.settings;
    const list = $('settingsList');
    const toggle = (key, label, hint) => `
      <div class="setting"><div class="label"><b>${label}</b><small>${hint}</small></div>
      <button class="toggle ${s[key] ? 'on' : ''}" data-key="${key}" aria-label="${label}"></button></div>`;
    list.innerHTML = `
      ${toggle('abs', 'ABS', 'Antiblockiersystem: Räder blockieren beim Vollbremsen nicht')}
      ${toggle('tcs', 'Traktionskontrolle (TCS)', 'Begrenzt durchdrehende Antriebsräder')}
      ${toggle('telemetry', 'Telemetrie anzeigen', 'G-Kräfte, Radlasten, Schlupf, Federweg (Taste T)')}
      ${toggle('ghost', 'Geist-Auto', 'Zeigt deine bisher beste Runde als durchsichtiges Auto')}
      <div class="setting"><div class="label"><b>Kamera</b><small>Taste C wechselt während der Fahrt</small></div>
        <select data-key="camera">
          <option value="chase">Verfolger</option><option value="far">Verfolger weit</option>
          <option value="hood">Motorhaube</option><option value="cockpit">Cockpit</option>
        </select></div>
      <div class="setting"><div class="label"><b>Lautstärke</b><small>Taste M schaltet stumm</small></div>
        <input type="range" min="0" max="1" step="0.05" data-key="volume" value="${s.volume}"></div>
      <div class="setting"><div class="label"><b>Grafikqualität</b><small>Bei Ruckeln „Niedrig“ wählen</small></div>
        <select data-key="quality"><option value="low">Niedrig</option><option value="medium">Mittel</option><option value="high">Hoch</option></select></div>
      <div class="setting"><div class="label"><b>Bestzeiten löschen</b><small>Entfernt alle gespeicherten Zeiten und Geister</small></div>
        <button class="btn" data-act="clear">Löschen</button></div>`;
    list.querySelector('select[data-key=camera]').value = s.camera;
    list.querySelector('select[data-key=quality]').value = s.quality;
    list.querySelectorAll('.toggle').forEach((b) => b.addEventListener('click', () => {
      s[b.dataset.key] = !s[b.dataset.key];
      b.classList.toggle('on', s[b.dataset.key]);
      app.applySettings();
    }));
    list.querySelectorAll('select').forEach((el) => el.addEventListener('change', () => { s[el.dataset.key] = el.value; app.applySettings(); }));
    list.querySelector('input[type=range]').addEventListener('input', (e) => { s.volume = +e.target.value; app.applySettings(); });
    list.querySelector('[data-act=clear]').addEventListener('click', (e) => {
      app.clearRecords();
      e.target.textContent = 'Gelöscht';
    });
    this.open('settings');
  }

  // ------------------------------------------------------------ Ziel
  showFinish(res, trackDef, carDef) {
    $('resTime').textContent = formatTime(res.time);
    const m = res.medal;
    const medals = trackDef.medals?.[carDef.id];
    let next = '';
    if (medals && m !== 'gold') {
      const target = m === 'silver' ? ['gold', medals.gold] : m === 'bronze' ? ['silver', medals.silver] : ['bronze', medals.bronze];
      next = ` <span style="color:var(--muted);font-weight:500;font-size:14px">· ${MEDAL_NAMES[target[0]]} ab ${formatTime(target[1])}</span>`;
    }
    $('resMedal').innerHTML = `<i class="medal ${m}"></i> ${MEDAL_NAMES[m]}${next}`;
    $('resPb').innerHTML = res.isPb
      ? `<span class="result-pb">Neue Bestzeit!</span>${res.prev ? ` <span style="color:var(--muted)">(vorher ${formatTime(res.prev)}, ${formatTime(res.time - res.prev, { sign: true })})</span>` : ''}`
      : `<span style="color:var(--muted)">Bestzeit ${formatTime(res.prev)} · ${formatTime(res.time - res.prev, { sign: true })}</span>`;
    let rows = '';
    res.splits.forEach((t, i) => {
      const prev = res.prevSplits ? res.prevSplits[i] : null;
      const d = prev != null ? t - prev : null;
      rows += `<tr><td>Checkpoint ${i + 1}</td><td>${formatTime(t)}</td><td class="${d == null ? '' : d <= 0 ? 'good' : 'bad'}">${d == null ? '' : formatTime(d, { sign: true })}</td></tr>`;
    });
    $('resSplits').innerHTML = rows;
    $('finish').classList.remove('hidden');
  }
}

function statBar(label, frac) {
  return `<div class="statbar"><span>${label}</span><div class="track"><div class="fill" style="width:${Math.round(Math.max(0.05, Math.min(1, frac)) * 100)}%"></div></div></div>`;
}

function maxPower(e) {
  let best = 0;
  for (let rpm = 1000; rpm <= e.redlineRpm; rpm += 50) {
    // lineare Interpolation der Drehmomentkurve
    const c = e.torqueCurve;
    let T = c[c.length - 1][1];
    for (let i = 1; i < c.length; i++) if (rpm <= c[i][0]) { const t = (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]); T = c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t; break; }
    best = Math.max(best, T * rpm * Math.PI / 30);
  }
  return best;
}
