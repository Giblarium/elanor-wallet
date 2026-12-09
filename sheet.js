/* Лист персонажа, трекер боя, магия и кровь Эланор.
   Состояние хранится отдельно от кошелька: ключ elanor-sheet-v1. */
(function () {
  "use strict";

  const ROOT = window.ELANOR;
  if (!ROOT || !ROOT.levels) return;

  const KEY = "elanor-sheet-v1";
  const LEVELS = Object.keys(ROOT.levels).sort(function (a, b) { return Number(a) - Number(b); });
  let D = ROOT.levels[String(ROOT.current)];
  const byKey = {};
  D.abilities.forEach(function (a) { byKey[a.key] = a; });

  /* ---------- утилиты ---------- */

  function mod(score) { return Math.floor((score - 10) / 2); }
  function fmt(n) { return (n >= 0 ? "+" : "\u2212") + Math.abs(n); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function int(v, fallback) {
    const n = parseInt(v, 10);
    return isFinite(n) ? n : fallback;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m];
    });
  }
  function toastSafe(msg, kind) {
    if (typeof window.toast === "function") window.toast(msg, kind);
  }
  function scoreOf(key) { return byKey[key] ? byKey[key].score : 10; }
  function saveBonus(key) {
    return mod(scoreOf(key)) + (D.savesProf.indexOf(key) >= 0 ? D.meta.pb : 0);
  }
  function skillBonus(sk) {
    const pb = D.meta.pb;
    return mod(scoreOf(sk.ability)) + (sk.prof === 2 ? pb * 2 : sk.prof ? pb : 0);
  }
  function resById(id) { return D.resources.filter(function (r) { return r.id === id; })[0]; }
  function resMax(r) { return r.max === "PB" ? D.meta.pb : r.max; }
  function resAvail(r) { return resMax(r) - (S.res[r.id] || 0); }
  function itemUrl(name) {
    return D.itemLinks[name] || "https://next.dnd.su/equipment/";
  }
  function acNow() { return S.mageArmor ? D.combat.acMageArmor : D.combat.ac; }

  /* ---------- состояние ---------- */

  function defSheetState() {
    const s = {
      v: 1,
      hp: { current: D.combat.hpMax, max: D.combat.hpMax, temp: 0 },
      hitDice: { used: 0 },
      slots: {},
      res: {},
      conditions: [],
      concentration: "",
      exhaustion: 0,
      torpor: false,
      sun: false,
      mageArmor: false,
      baneFeed: false,
      inspiration: false,
      notes: "",
      log: [],
      diceMod: "0",
      diceMode: "normal"
    };
    D.spells.slots.forEach(function (sl) { s.slots[sl.level] = 0; });
    D.resources.forEach(function (r) { s.res[r.id] = 0; });
    return s;
  }

  /* Счётчики принадлежат персонажу, а не листу уровня: живут в store. */
  function normalizeCounters(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter(function (c) { return c && typeof c === "object"; })
      .map(function (c, i) {
        const maxNum = c.max != null && c.max !== "" ? Number(c.max) : NaN;
        return {
          id: typeof c.id === "string" && c.id ? c.id : "counter-" + i,
          name: typeof c.name === "string" ? c.name : "",
          value: isFinite(Number(c.value)) ? Number(c.value) : 0,
          max: isFinite(maxNum) && maxNum > 0 ? maxNum : null
        };
      });
  }

  function normalizeSheet(raw) {
    const d = defSheetState();
    raw = raw && typeof raw === "object" ? raw : {};
    const hp = Object.assign({}, d.hp, raw.hp || {});
    hp.max = Math.max(1, int(hp.max, d.hp.max));
    hp.current = clamp(int(hp.current, hp.max), 0, hp.max);
    hp.temp = Math.max(0, int(hp.temp, 0));

    const s = {
      v: 1,
      hp: hp,
      hitDice: { used: clamp(int((raw.hitDice || {}).used, 0), 0, D.combat.hitDice.total) },
      slots: {},
      res: {},
      conditions: Array.isArray(raw.conditions)
        ? raw.conditions.filter(function (c) { return D.conditions.indexOf(c) >= 0; })
        : [],
      concentration: typeof raw.concentration === "string" ? raw.concentration : "",
      exhaustion: clamp(int(raw.exhaustion, 0), 0, 6),
      torpor: !!raw.torpor,
      sun: !!raw.sun,
      mageArmor: !!raw.mageArmor,
      baneFeed: !!raw.baneFeed,
      inspiration: !!raw.inspiration,
      notes: typeof raw.notes === "string" ? raw.notes : "",
      log: Array.isArray(raw.log) ? raw.log.slice(0, 40) : [],
      diceMod: raw.diceMod != null ? String(raw.diceMod) : "0",
      diceMode: ["normal", "adv", "dis"].indexOf(raw.diceMode) >= 0 ? raw.diceMode : "normal"
    };

    D.spells.slots.forEach(function (sl) {
      s.slots[sl.level] = clamp(int((raw.slots || {})[sl.level], 0), 0, sl.max);
    });
    D.resources.forEach(function (r) {
      s.res[r.id] = clamp(int((raw.res || {})[r.id], 0), 0, resMax(r));
    });
    return s;
  }

  function defStore() {
    return {
      v: 2,
      xp: 0,
      xpLog: [],
      activeLevel: String(ROOT.current),
      counters: [],
      sheets: {}
    };
  }

  /* v1 — плоский лист без уровней; v2 — { xp, xpLog, activeLevel, counters, sheets } */
  function normalizeStore(raw) {
    if (!raw || typeof raw !== "object") return normalizeStore(defStore());

    if (raw.v === 2 && raw.sheets && typeof raw.sheets === "object") {
      const store = defStore();
      store.xp = Math.max(0, int(raw.xp, 0));
      store.xpLog = Array.isArray(raw.xpLog)
        ? raw.xpLog
            .filter(function (e) { return e && isFinite(Number(e.amount)); })
            .map(function (e) { return { t: e.t || Date.now(), amount: Number(e.amount) }; })
            .slice(0, 60)
        : [];
      /* Счётчики раньше хранились в листе уровня — переносим их к персонажу.
         Если в старом сохранении они были в разных листах, берём лист, открытый
         последним, иначе первый непустой. */
      if (Array.isArray(raw.counters)) {
        store.counters = normalizeCounters(raw.counters);
      } else {
        const order = [String(raw.activeLevel)].concat(
          Object.keys(raw.sheets).filter(function (k) { return k !== String(raw.activeLevel); })
        );
        let legacy = [];
        for (let i = 0; i < order.length && !legacy.length; i++) {
          const sh = raw.sheets[order[i]];
          if (sh && Array.isArray(sh.counters)) legacy = sh.counters;
        }
        store.counters = normalizeCounters(legacy);
      }
      LEVELS.forEach(function (level) {
        if (!raw.sheets[level]) return;
        const prev = D;
        D = ROOT.levels[level];
        store.sheets[level] = normalizeSheet(raw.sheets[level]);
        D = prev;
      });
      if (!Object.keys(store.sheets).length) {
        store.sheets[String(ROOT.current)] = defSheetState();
      }
      store.activeLevel = store.sheets[String(raw.activeLevel)]
        ? String(raw.activeLevel)
        : Object.keys(store.sheets)[0];
      return store;
    }

    const level = String(ROOT.current);
    const store = defStore();
    store.xp = Math.max(0, int(raw.xp, 0));
    store.xpLog = [];
    store.activeLevel = level;
    store.counters = normalizeCounters(raw.counters);
    store.sheets[level] = normalizeSheet(raw);
    return store;
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return normalizeStore(JSON.parse(raw));
    } catch (e) {}
    return normalizeStore(defStore());
  }

  let W = loadStore();
  let S = W.sheets[W.activeLevel];
  D = ROOT.levels[W.activeLevel];

  function save() {
    try {
      W.sheets[W.activeLevel] = S;
      localStorage.setItem(KEY, JSON.stringify(W));
    } catch (e) {}
  }
  function setSheetState(next) {
    S = normalizeSheet(next);
    W.sheets[W.activeLevel] = S;
    save();
    renderAll();
  }
  function resetSheet() {
    S = defSheetState();
    W.sheets[W.activeLevel] = S;
    save();
    renderAll();
  }
  function getSheetState() { return S; }
  function getStoreState() { return W; }

  function setStoreState(raw) {
    W = normalizeStore(raw);
    S = W.sheets[W.activeLevel];
    D = ROOT.levels[W.activeLevel];
    save();
    renderAll();
  }

  function activateLevel(level) {
    const key = String(level);
    if (!ROOT.levels[key]) return false;
    D = ROOT.levels[key];
    W.activeLevel = key;
    if (!W.sheets[key]) W.sheets[key] = defSheetState();
    S = W.sheets[key];
    save();
    renderAll();
    return true;
  }

  /* ---------- опыт ---------- */

  function xpLevelOf(xp) {
    let level = 1;
    for (let i = 0; i < ROOT.xpTable.length; i++) {
      if (xp >= ROOT.xpTable[i]) level = i + 1;
    }
    return level;
  }
  /* Самый старший уровень, для которого заведён лист. */
  function highestSheet() {
    return LEVELS.length ? LEVELS[LEVELS.length - 1] : null;
  }
  function xpThreshold(level) { return ROOT.xpTable[level - 1] || 0; }
  function xpNextThreshold(level) { return level < 20 ? ROOT.xpTable[level] : null; }

  function addXp(amount) {
    const n = int(amount, 0);
    if (!n) { toastSafe("Введите сумму опыта"); return; }
    const before = W.xp;
    W.xp = Math.max(0, W.xp + n);
    const delta = W.xp - before;
    if (!delta) { toastSafe("Опыт уже 0"); return; }
    W.xpLog.unshift({ t: Date.now(), amount: delta });
    W.xpLog = W.xpLog.slice(0, 60);
    save();
    renderXp();
    refreshHeader();
    toastSafe((delta > 0 ? "+" : "−") + Math.abs(delta).toLocaleString("ru-RU") + " XP");
  }
  function undoXp() {
    const last = W.xpLog.shift();
    if (!last) { toastSafe("Журнал опыта пуст"); return; }
    W.xp = Math.max(0, W.xp - last.amount);
    save();
    renderXp();
    refreshHeader();
    toastSafe("Отменено: " + (last.amount > 0 ? "−" : "+") +
      Math.abs(last.amount).toLocaleString("ru-RU") + " XP");
  }

  /* ---------- переключение уровней ---------- */

  /* Вниз — свободно, вверх — только если опыта хватает на порог этого уровня. */
  function switchLevel(key) {
    if (!ROOT.levels[String(key)]) return false;
    if (Number(key) > Number(W.activeLevel) && W.xp < xpThreshold(int(key, 1))) {
      toastSafe("До " + key + " уровня нужно " +
        xpThreshold(int(key, 1)).toLocaleString("ru-RU") + " XP");
      return false;
    }
    return activateLevel(key);
  }

  function levelPanelHTML() {
    if (LEVELS.length < 2) return "";
    const cur = String(W.activeLevel);
    const below = LEVELS.filter(function (k) { return Number(k) < Number(cur); });
    const above = LEVELS.filter(function (k) { return Number(k) > Number(cur); });
    const ready = above.filter(function (k) { return W.xp >= xpThreshold(int(k, 1)); });

    /* Вверх — только при достаточном опыте. Без этого показываем только архив прошлых листов. */
    if (!ready.length) {
      return below.length
        ? '<div class="lvlhist">' + below.map(function (k) {
            return '<button class="lvlpill" data-act="levelGo" data-level="' + k +
              '" title="Открыть лист ' + k + ' уровня">Лист ' + k + " ур.</button>";
          }).join("") + "</div>"
        : "";
    }

    const prev = below.length ? below[below.length - 1] : null;
    const up = ready[0];
    const prevBtn = '<button class="btn small" data-act="levelGo" data-level="' + (prev || "") + '"' +
      (prev ? "" : " disabled") + ' aria-label="Предыдущий уровень">‹</button>';
    const upBtn = '<button class="btn small primary" data-act="levelGo" data-level="' + up +
      '" aria-label="Следующий уровень">На ' + up + ' уровень ›</button>';

    return '<div class="lvlswitch">' + prevBtn +
      '<span class="lvlcur">Лист <b>' + cur + "</b> ур.</span>" + upBtn + "</div>";
  }

  function renderXp() {
    const el = document.getElementById("sheetXp");
    if (!el) return;
    const level = D.meta.level;
    const earnedLevel = xpLevelOf(W.xp);
    const next = xpNextThreshold(level);
    const base = xpThreshold(level);
    const pct = next ? clamp(Math.round((100 * (W.xp - base)) / (next - base)), 0, 100) : 100;
    const rest = next != null ? Math.max(0, next - W.xp) : 0;

    el.innerHTML =
      '<div class="card">' +
        '<div class="reshead"><b>Опыт</b><span class="muted">' + level + ' уровень · ' +
          W.xp.toLocaleString("ru-RU") + (next != null ? " / " + next.toLocaleString("ru-RU") : "") +
          " XP</span></div>" +
        (next != null ? '<div class="hpbar"><div style="width:' + pct + '%"></div></div>' : "") +
        levelPanelHTML() +
        '<div class="hint">' + (earnedLevel > level
          ? "Опыта хватает на " + earnedLevel + " уровень."
          : next != null
            ? "До " + (level + 1) + " уровня: " + rest.toLocaleString("ru-RU") + " XP"
            : "Предел развития достигнут") + "</div>" +
        (earnedLevel > level && String(highestSheet()) === String(level)
          ? '<div class="hint" style="color:var(--gold)">Лист ' + earnedLevel +
            " уровня в приложении ещё не заведён.</div>"
          : "") +
        '<div class="inline"><input id="xpAmount" inputmode="text" placeholder="Сумма (+ или −)" aria-label="Сумма опыта">' +
          '<button class="btn primary" data-act="xpAdd">Начислить</button></div>' +
        '<div class="btnrow">' +
          '<button class="btn small" data-act="xpQuick" data-n="10">+10</button>' +
          '<button class="btn small" data-act="xpQuick" data-n="50">+50</button>' +
          '<button class="btn small" data-act="xpQuick" data-n="100">+100</button>' +
          (W.xpLog.length ? '<button class="btn small" data-act="xpUndo">Отменить последнее</button>' : "") +
        "</div>" +
        (W.xpLog.length
          ? '<div class="hint">' + W.xpLog.slice(0, 5).map(function (e) {
              const d = new Date(e.t).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
              const amount = Number(e.amount);
              return d + " · " + (amount > 0 ? "+" : "−") +
                Math.abs(amount).toLocaleString("ru-RU");
            }).join(" &nbsp;·&nbsp; ") + "</div>"
          : "") +
      "</div>";
  }

  /* ---------- журнал и кубики ---------- */

  function pushLog(text) {
    S.log.unshift({ t: Date.now(), text: text });
    if (S.log.length > 40) S.log.length = 40;
    save();
    renderLog();
  }
  function randDie(sides) { return 1 + Math.floor(Math.random() * sides); }
  function rollFormula(formula) {
    const clean = String(formula).replace(/\s/g, "");
    const m = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/i);
    if (!m) return null;
    const count = m[1] ? parseInt(m[1], 10) : 1;
    const sides = parseInt(m[2], 10);
    const flat = m[3] ? parseInt(m[3], 10) : 0;
    const rolls = [];
    let total = flat;
    for (let i = 0; i < count; i++) {
      const r = randDie(sides);
      rolls.push(r);
      total += r;
    }
    return {
      total: total,
      rolls: rolls,
      detail: count + "к" + sides + " [" + rolls.join(", ") + "]" + (flat ? " " + fmt(flat) : "")
    };
  }
  function rollMode(opts) {
    const extraAdv = !!(opts && opts.adv);
    const extraDis = !!(opts && opts.dis);
    const hasAdv = S.diceMode === "adv" || extraAdv;
    const hasDis = S.diceMode === "dis" || S.sun || extraDis;
    if (hasAdv && hasDis) return "normal";
    if (hasAdv) return "adv";
    if (hasDis) return "dis";
    return "normal";
  }
  function rollD20(bonus, label, opts) {
    const mode = rollMode(opts);
    const a = randDie(20);
    const b = mode === "normal" ? a : randDie(20);
    const die = mode === "adv" ? Math.max(a, b) : mode === "dis" ? Math.min(a, b) : a;
    const total = die + bonus;
    const crit = die === 20;
    const fumble = die === 1;
    const detail = mode === "normal" ? "к20 " + a : "к20 " + a + "/" + b;
    const hasAdv = S.diceMode === "adv" || !!(opts && opts.adv);
    const hasDis = S.diceMode === "dis" || S.sun || !!(opts && opts.dis);
    const note = hasAdv && hasDis ? " · преим./помеха" : (S.sun && mode === "dis" ? " · на солнце" : "");
    const msg = label + " — " + detail + " " + fmt(bonus) + " = " + total +
      (crit ? " · крит!" : "") + note;
    pushLog(msg);
    toastSafe(msg, crit ? "crit" : (fumble ? "" : ""));
    return total;
  }
  function rollDamage(formula, label, type) {
    const r = rollFormula(formula);
    if (!r) { toastSafe("Не удалось разобрать формулу"); return; }
    const msg = label + " — " + r.detail + " = " + r.total + (type ? " " + type : "");
    pushLog(msg);
    toastSafe(msg);
  }

  /* ---------- разметка ---------- */

  function pipsHTML(used, max, act, extra) {
    let h = '<div class="pips">';
    for (let i = 1; i <= max; i++) {
      h += '<button class="pip' + (i <= max - used ? " on" : "") + '" data-act="' + act +
        '" ' + (extra || "") + ' data-n="' + i + '" aria-label="' + i + '"></button>';
    }
    return h + "</div>";
  }
  function quickHTML() {
    const cards = [
      [S.hp.current + "/" + S.hp.max, "Хиты", "quickHp"],
      [acNow(), "КД", ""],
      [fmt(D.combat.initiative), "Инициатива", ""],
      [D.combat.speed + " фт", "Скорость", ""],
      [D.combat.darkvision + " / " + D.combat.blindsight, "Тёмное / слепое, фт", ""],
      [D.combat.passivePerception, "Пасс. Восприятие", ""],
      [fmt(D.meta.pb), "Бонус мастерства", ""],
      [D.spells.sources[0].dc + " / " + fmt(D.spells.sources[0].attack), "Волшебник · Инт", ""],
      [D.spells.sources[1].dc + " / " + fmt(D.spells.sources[1].attack), "Вентру · Хар", ""]
    ];
    return cards.map(function (c) {
      return '<div class="qcard"><div class="qv' + (c[2] ? '" id="' + c[2] : "") + '">' +
        c[0] + '</div><div class="ql">' + c[1] + "</div></div>";
    }).join("");
  }

  /* ---------- умения и черты ---------- */

  function featById(id) {
    return D.features.filter(function (f) { return f.id === id; })[0] || null;
  }

  function openFeat(id) {
    const card = document.getElementById("feat-" + id);
    if (!card) return;
    card.open = true;
    card.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function featureHTML(f) {
    const feat = featById(f.ref);
    const link = f.ref && feat
      ? '<button class="btn small featref" data-act="featOpen" data-feat="' + esc(f.ref) + '">' +
        "Черты › " + esc(feat.name) + "</button>"
      : "";
    return '<details class="card feat"' + (f.id ? ' id="feat-' + esc(f.id) + '"' : "") +
      "><summary><span>" + esc(f.name) +
      '</span><span class="tag">' + esc(f.tag) + "</span></summary>" +
      '<div class="feat-text">' + esc(f.text) + link + "</div></details>";
  }

  function renderSheet() {
    const m = D.meta;
    const hero = document.getElementById("sheetHero");
    if (!hero) return;
    hero.innerHTML =
      '<div class="card hero">' +
        '<img class="hero-pic" src="' + m.portrait + '" alt="Портрет Эланор">' +
        '<div class="hero-body">' +
          '<div class="hero-name">' + esc(m.name) + "</div>" +
          '<div class="hero-title">' + esc(m.title) + "</div>" +
          '<div class="hero-meta">' +
            "<span>" + esc(m.race) + "</span>" +
            "<span>" + esc(m.classLine) + "</span>" +
            "<span>" + esc(m.background) + " · " + esc(m.alignment) + "</span>" +
          "</div>" +
          '<div class="tags">' + m.languages.map(function (l) {
            return '<span class="chip">' + esc(l) + "</span>";
          }).join("") + "</div>" +
        "</div>" +
      "</div>";

    document.getElementById("sheetQuick").innerHTML = quickHTML();

    document.getElementById("sheetAbilities").innerHTML =
      '<div class="abilgrid">' + D.abilities.map(function (a) {
        const adv = (D.savesAdv || []).indexOf(a.key) >= 0;
        return '<div class="abil card">' +
          '<div class="an">' + a.name + "</div>" +
          '<div class="as">' + a.score + "</div>" +
          '<div class="am">' + fmt(mod(a.score)) + "</div>" +
          '<button class="rollmini" data-act="save" data-key="' + a.key + '"' +
            (adv ? ' title="Преимущество"' : "") + ">Спас " +
            fmt(saveBonus(a.key)) + (adv ? " ⬢" : "") + "</button>" +
        "</div>";
      }).join("") + "</div>";

    const resistances = D.resistances || [];
    const vulns = D.vulnerabilities || [];
    document.getElementById("sheetResistances").innerHTML =
      '<div class="card">' +
        '<div class="eqtitle">Сопротивление</div>' +
        (resistances.length
          ? '<div class="tags">' + resistances.map(function (r) {
              return '<span class="chip resist">' + esc(r) + "</span>";
            }).join("") + "</div>"
          : '<div class="hint">Нет.</div>') +
        '<div class="eqtitle" style="margin-top:10px">Уязвимости</div>' +
        (vulns.length
          ? '<div class="tags">' + vulns.map(function (r) {
              return '<span class="chip vuln">' + esc(r) + "</span>";
            }).join("") + "</div>"
          : '<div class="hint">Нет.</div>') +
        '<div class="eqtitle" style="margin-top:10px">Чувства</div>' +
        '<div class="tags">' +
          '<span class="chip">Тёмное зрение ' + D.combat.darkvision + " фт</span>" +
          '<span class="chip">Слепое зрение ' + D.combat.blindsight + " фт · Обострённые чувства</span>" +
        "</div>" +
        '<div class="hint" style="margin-top:8px">Вампирская стойкость: автоуспех спасбросков от смерти. Огонь и излучение в 0 ХП или обезглавливание — смерть. Кол в сердце парализует.</div>' +
      "</div>";

    document.getElementById("sheetSkills").innerHTML =
      '<div class="card skillbox">' +
      (S.sun
        ? '<div class="hint" style="padding:8px 2px 4px">На солнце: помеха на все проверки; у Восприятия и Проницательности она гасится преимуществом.</div>'
        : "") +
      D.skills.map(function (sk, i) {
        const badge = sk.prof === 2
          ? ' <span class="badge gold">Эксперт</span>'
          : sk.prof ? ' <span class="badge">владение</span>' : "";
        const adv = sk.adv ? ' <span class="badge gold" title="' + esc(sk.adv) + '">преим.</span>' : "";
        const sunBadge = S.sun
          ? (sk.adv
              ? ' <span class="badge gold" title="Преимущество и помеха на солнце взаимно гасятся">☀ гасится</span>'
              : ' <span class="badge bad" title="На солнце: помеха на проверку">☀ помеха</span>')
          : "";
        return '<button class="skillrow" data-act="skill" data-i="' + i + '">' +
          '<span class="sname">' + sk.name + badge + adv + sunBadge + "</span>" +
          '<span class="sabil">' + (byKey[sk.ability] ? byKey[sk.ability].short : "") + "</span>" +
          '<span class="sbonus">' + fmt(skillBonus(sk)) + "</span>" +
        "</button>";
      }).join("") + "</div>";

    document.getElementById("sheetFeatures").innerHTML = (function () {
      const groups = [
        { id: "background", title: "Предыстория" },
        { id: "species", title: "Вид" },
        { id: "feat", title: "Черты" },
        { id: "class", title: "Сородич" },
        { id: "subclass", title: "Подкласс · Вентру" },
        { id: "parallel", title: "Параллельный класс · Волшебник" }
      ];
      return groups.map(function (g) {
        const list = D.features.filter(function (f) { return f.source === g.id; })
          .sort(function (a, b) { return (a.level || 0) - (b.level || 0); });
        if (!list.length) return "";
        return '<h3 class="srcgroup">' + g.title + "</h3>" + list.map(featureHTML).join("");
      }).join("");
    })();

    renderEquipment();
    renderCounters();
    renderXp();
    renderPersonality();
  }

  /* ---------- снаряжение из кошелька ---------- */

  function walletState() {
    return window.WalletApp ? window.WalletApp.getState() : null;
  }

  function renderEquipment() {
    const el = document.getElementById("sheetEquipment");
    if (!el) return;
    const W = walletState();
    if (!W) {
      el.innerHTML = '<div class="hint">Кошелёк не загружен.</div>';
      return;
    }
    const items = Array.isArray(W.items) ? W.items : [];
    const magic = Array.isArray(W.magic) ? W.magic : [];
    const treasures = Array.isArray(W.treasures) ? W.treasures : [];

    const row = function (it, extra) {
      const url = it.url || itemUrl(it.item);
      const w = Number(it.weight) || 0;
      const q = it.qty == null || it.qty === "" ? 1 : Number(it.qty) || 0;
      const mass = w > 0 && q > 0 ? Math.round(w * q * 100) / 100 + " фнт" : "";
      const line = [extra, mass].filter(Boolean).join(" · ");
      return '<div class="eqrow"><div><span class="eqname">' + esc(it.item || "") + "</span>" +
        (line ? '<div class="hint">' + esc(line) + "</div>" : "") +
        (it.owner ? '<div class="hint">У кого: ' + esc(it.owner) + "</div>" : "") +
        "</div>" +
        (url ? '<a class="linkbtn" href="' + esc(url) + '" target="_blank" rel="noopener" aria-label="Открыть каталог снаряжения">↗</a>' : "") +
      "</div>";
    };

    let h = '<div class="card"><div class="eqtitle">Обычные предметы</div>' +
      (items.length
        ? items.map(function (it) { return row(it, it.note); }).join("")
        : '<div class="hint">В кошельке пока пусто.</div>') +
      '<div class="hint">Редактируется в «Кошельке» → «Ценности» → «Обычные предметы».</div></div>';

    h += '<div class="card"><div class="eqtitle">Магические предметы</div>' +
      (magic.length
        ? magic.map(function (it) { return row(it, it.effect); }).join("")
        : '<div class="hint">Пока нет.</div>') +
      '<div class="hint">Редактируется в «Кошельке» → «Ценности» → «Магические предметы».</div></div>';

    h += '<div class="card"><div class="eqtitle">Ценности</div>' +
      (treasures.length
        ? treasures.map(function (it) {
            return row(it, it.value ? it.value + " зм" : "");
          }).join("")
        : '<div class="hint">Пока нет.</div>') +
      '<div class="hint">Редактируется в «Кошельке» → «Ценности».</div></div>';

    el.innerHTML = h;
  }

  function renderPersonality() {
    const el = document.getElementById("sheetPersonality");
    if (!el) return;
    const p = D.personality;
    if (!p) { el.innerHTML = ""; return; }
    const line = function (label, text) {
      return '<div class="perline"><div class="perlabel">' + label + '</div>' +
        '<div class="pertext">' + esc(text) + "</div></div>";
    };
    el.innerHTML = '<div class="card">' +
      '<div class="eqtitle">Личность</div>' +
      line("Манера", p.traits) +
      line("Идеал", p.ideals) +
      line("Привязанность", p.bonds) +
      line("Слабость", p.flaws) +
      '<div class="hint" style="margin-top:8px">' + esc(p.appearance) + "</div>" +
    "</div>";
  }

  function renderCounters() {
    const el = document.getElementById("sheetCounters");
    if (!el) return;
    let h = "";
    if (!W.counters.length) {
      h += '<div class="hint">Пока нет счётчиков. Добавь, например «Дни без крови».</div>';
    }
    h += W.counters.map(function (c) {
      const pct = c.max ? Math.max(0, Math.min(100, Math.round((100 * Number(c.value || 0)) / c.max))) : 0;
      return '<div class="card counter">' +
        '<div class="countertop"><input data-counter="' + c.id + '" data-field="name" value="' + esc(c.name) +
          '" placeholder="Название, напр. Дни без крови">' +
          '<button class="del" data-act="counterRemove" data-id="' + c.id + '" aria-label="Удалить счётчик">×</button></div>' +
        '<div class="counterrow">' +
          '<button class="btn small" data-act="counterDec" data-id="' + c.id + '">−1</button>' +
          '<input inputmode="decimal" data-counter="' + c.id + '" data-field="value" value="' + c.value + '" aria-label="Значение">' +
          '<button class="btn small" data-act="counterInc" data-id="' + c.id + '">+1</button>' +
          '<span class="muted">из</span>' +
          '<input inputmode="decimal" data-counter="' + c.id + '" data-field="max" value="' +
            (c.max != null ? c.max : "") + '" placeholder="цель" aria-label="Цель">' +
        "</div>" +
        (c.max ? '<div class="hpbar small"><div style="width:' + pct + '%"></div></div>' : "") +
      "</div>";
    }).join("");
    h += '<button class="btn small" data-act="counterAdd">＋ счётчик</button>';
    el.innerHTML = h;
  }

  function applyCounterField(el) {
    const id = el.dataset && el.dataset.counter;
    if (!id) return false;
    const c = W.counters.filter(function (x) { return x.id === id; })[0];
    if (!c) return true;
    const f = el.dataset.field;
    if (f === "name") c.name = el.value;
    else if (f === "value") c.value = isFinite(Number(el.value)) ? Number(el.value) : 0;
    else if (f === "max") {
      const n = Number(el.value);
      c.max = isFinite(n) && n > 0 ? n : null;
    }
    save();
    return true;
  }

  function renderSpecialActions() {
    const el = document.getElementById("combatSpecial");
    if (!el) return;
    const groups = [
      { id: "action", title: "Действия" },
      { id: "bonus", title: "Бонусные действия" },
      { id: "reaction", title: "Реакции" }
    ];
    el.innerHTML = groups.map(function (g) {
      const list = D.specialActions.filter(function (a) { return a.kind === g.id; });
      if (!list.length) return "";
      return '<h3 class="srcgroup">' + g.title + "</h3>" + list.map(function (a) {
        return '<div class="card atk">' +
          '<div class="atkhead"><b>' + esc(a.name) + '</b><span class="tag">' + esc(a.source) + "</span></div>" +
          '<div class="spelltext">' + esc(a.text) + "</div>" +
          '<div class="btnrow">' +
            (a.heal ? '<button class="btn small" data-act="bloodHeal" data-heal="' + a.heal +
              '">Потратить кровь · ' + a.heal.replace("d", "к") + "</button>" : "") +
            (a.note ? '<span class="muted" style="align-self:center">' + esc(a.note) + "</span>" : "") +
          "</div>" +
        "</div>";
      }).join("");
    }).join("");
  }

  function renderCombat() {
    const main = document.getElementById("combatMain");
    if (!main) return;
    const curHp = S.hp.current;
    const maxHp = S.hp.max;
    const pct = maxHp ? Math.round((100 * curHp) / maxHp) : 0;

    main.innerHTML =
      (S.torpor
        ? '<div class="card warn"><b>Торпор:</b> 1 ХП, Бессознательный. Выход — потратить пункт крови. ' +
          '<button class="btn small" data-act="torporOff">Потратить кровь</button></div>'
        : "") +
      (S.sun
        ? '<div class="card warn"><b>На солнце:</b> помеха на все Тесты к20; преимущество и помеха гасятся — бросается один к20. ' +
          '<button class="btn small" data-act="sun">Уйти в тень</button></div>'
        : "") +
      '<div class="card hpcard">' +
        '<div class="hpline"><span>Хиты</span>' +
          '<span class="hpbig">' + curHp + " / " + maxHp + "</span></div>" +
        '<div class="hpbar"><div style="width:' + pct + '%"></div></div>' +
        '<div class="hpctl">' +
          '<button class="btn" data-act="hp" data-d="-5">−5</button>' +
          '<button class="btn" data-act="hp" data-d="-1">−1</button>' +
          '<input data-sfield="hpCurrent" inputmode="numeric" value="' + curHp + '" aria-label="Текущие хиты">' +
          '<button class="btn" data-act="hp" data-d="1">+1</button>' +
          '<button class="btn" data-act="hp" data-d="5">+5</button>' +
        "</div>" +
        '<div class="inline"><span>Временные</span>' +
        '<input data-sfield="temp" inputmode="numeric" value="' + S.hp.temp + '" style="max-width:90px" aria-label="Временные хиты">' +
        '<span>Максимум</span>' +
        '<input data-sfield="hpMax" inputmode="numeric" value="' + S.hp.max + '" style="max-width:90px" aria-label="Максимум хитов"></div>' +
      "</div>" +

      '<div class="btnrow">' +
        '<button class="btn" data-act="restShort">Короткий отдых</button>' +
        '<button class="btn primary" data-act="restLong">Длинный отдых</button>' +
      "</div>" +

      '<div class="card">' +
        '<div class="reshead"><b>Кости хитов</b><span class="muted">осталось ' +
          (D.combat.hitDice.total - S.hitDice.used) + " из " + D.combat.hitDice.total +
          " · " + hitDiceLabel() + "</span></div>" +
        '<button class="btn small" data-act="hitdie">Потратить ' + hitDieNextLabel() + "</button>" +
        '<div class="hint">Длинный отдых возвращает все кости хитов. Короткий сам по себе ничего не восстанавливает. На уровнях параллельного класса кость — Волшебника (к6).</div>' +
      "</div>" +

      '<div class="card">' +
        '<div class="reshead"><b>Состояние</b>' +
          '<span class="muted">истощение ' + S.exhaustion + " / 6</span></div>" +
        '<div class="btnrow">' +
          '<button class="btn small" data-act="exh" data-d="-1">Истощение −1</button>' +
          '<button class="btn small" data-act="exh" data-d="1">Истощение +1</button>' +
          '<button class="btn small' + (S.inspiration ? " primary" : "") + '" data-act="insp">' +
            (S.inspiration ? "Вдохновение есть" : "Вдохновения нет") + "</button>" +
        "</div>" +
        '<div class="btnrow">' +
          '<button class="btn small' + (S.sun ? " primary" : "") + '" data-act="sun">' +
            (S.sun ? "На солнце" : "Солнце") + "</button>" +
          '<button class="btn small' + (S.mageArmor ? " primary" : "") + '" data-act="mageArmor">Доспехи мага · 16 КД</button>' +
        "</div>" +
        '<div class="field" style="margin-top:10px"><label>Концентрация</label>' +
          '<input data-sinput="concentration" value="' + esc(S.concentration) + '" placeholder="напр. Внушение"></div>' +
        '<div class="chips">' + D.conditions.map(function (c) {
          return '<button class="chipbtn' + (S.conditions.indexOf(c) >= 0 ? " on" : "") +
            '" data-act="cond" data-cond="' + esc(c) + '">' + esc(c) + "</button>";
        }).join("") + "</div>" +
      "</div>" +

      '<div class="card"><div class="field" style="margin-bottom:0"><label>Заметки к бою</label>' +
        '<textarea data-sinput="notes" rows="3" placeholder="Заметки, эффекты, зацепки">' + esc(S.notes) + "</textarea></div></div>";

    document.getElementById("combatResources").innerHTML = D.resources.map(function (r) {
      const max = resMax(r);
      return '<div class="rescard card">' +
        '<div class="reshead"><b>' + esc(r.name) + '</b><span class="muted">' +
          resAvail(r) + "/" + max + "</span></div>" +
        pipsHTML(S.res[r.id] || 0, max, "res", 'data-id="' + r.id + '"') +
        '<div class="hint">' + esc(r.hint) + "</div>" +
      "</div>";
    }).join("");

    document.getElementById("combatAttacks").innerHTML = D.attacks.map(function (a) {
      return '<div class="card atk">' +
        '<div class="atkhead"><b>' + esc(a.name) + "</b>" +
          '<span class="muted">' + fmt(a.hit) + " · " + a.dmg.replace("d", "к") + " " + esc(a.type) + "</span></div>" +
        '<div class="btnrow">' +
          '<button class="btn small" data-act="atkHit" data-hit="' + a.hit +
            '" data-name="' + esc(a.name) + '">Атака ' + fmt(a.hit) + "</button>" +
          '<button class="btn small" data-act="atkDmg" data-dmg="' + a.dmg +
            '" data-type="' + esc(a.type) + '" data-name="' + esc(a.name) + '">Урон ' +
            a.dmg.replace("d", "к") + "</button>" +
        "</div>" +
        (a.note ? '<div class="hint">' + esc(a.note) + "</div>" : "") +
      "</div>";
    }).join("");

    renderSpecialActions();

    const modeBtn = function (mode, label) {
      return '<button class="' + (S.diceMode === mode ? "active" : "") + '" data-act="mode" data-mode="' +
        mode + '">' + label + "</button>";
    };
    document.getElementById("combatDice").innerHTML =
      '<div class="card no-print">' +
        '<div class="dicegrid">' + [4, 6, 8, 10, 12, 20, 100].map(function (s) {
          return '<button class="btn small" data-act="die" data-sides="' + s + '">к' + s + "</button>";
        }).join("") + "</div>" +
        '<div class="inline" style="margin-top:10px"><span>Модификатор</span>' +
          '<input data-sfield="diceMod" inputmode="numeric" value="' + esc(S.diceMod) + '" style="max-width:80px" aria-label="Модификатор броска">' +
        "</div>" +
        '<div class="seg3">' + modeBtn("normal", "Обычный") + modeBtn("adv", "Преим.") + modeBtn("dis", "Помеха") + "</div>" +
        '<button class="btn primary block" data-act="d20" style="margin-top:8px">Бросок к20 ' +
          fmt(int(S.diceMod, 0)) + "</button>" +
        '<div class="hint">' + (S.sun
          ? "На солнце помеха; если есть преимущество — взаимогашение и один к20."
          : "Преимущество и помеха действуют на к20: навыки, спасброски, атаки.") + "</div>" +
      "</div>";

    renderLog();
  }

  function renderLog() {
    const el = document.getElementById("combatLog");
    if (!el) return;
    if (!S.log.length) {
      el.innerHTML = '<div class="hint">Пока пусто.</div>';
      return;
    }
    el.innerHTML = '<div class="card logbox no-print">' + S.log.map(function (e) {
      const t = new Date(e.t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
      return '<div class="logrow"><span class="logt">' + t + "</span><span>" + esc(e.text) + "</span></div>";
    }).join("") + '</div><button class="btn small no-print" data-act="clearLog">Очистить журнал</button>';
  }

  function sourceOf(sp) { return D.spells.sources.filter(function (s) { return s.id === sp.source; })[0]; }

  function renderMagic() {
    const top = document.getElementById("magicTop");
    if (!top) return;
    top.innerHTML =
      '<div class="card">' +
        D.spells.sources.map(function (src) {
          return '<div class="srcline"><div><b>' + esc(src.name) + '</b>' +
            '<div class="hint">' + esc(src.note) + "</div></div>" +
            '<div class="srcstat"><div class="qv">' + src.dc + '</div><div class="ql">Сл</div></div>' +
            '<div class="srcstat"><div class="qv">' + fmt(src.attack) + '</div><div class="ql">Атака</div></div>' +
            '<div class="srcstat"><div class="qv small">' + esc(src.ability) + '</div><div class="ql">Хар.</div></div>' +
          "</div>";
        }).join("") +
        '<div class="hint" style="margin-top:6px">Подготовлено: ' +
          D.spells.list.filter(function (s) { return s.prepared; }).length + " / " +
          D.spells.preparedLimit + ". Ритуалы можно сотворять без подготовки.</div>" +
      "</div>" +
      D.spells.slots.map(function (sl) {
        const used = S.slots[sl.level] || 0;
        return '<div class="card slotcard"><div class="reshead"><b>Ячейки ' + sl.level +
          ' круга</b><span class="muted">' + (sl.max - used) + "/" + sl.max + "</span></div>" +
          pipsHTML(used, sl.max, "slot", 'data-level="' + sl.level + '"') + "</div>";
      }).join("");

    const slotBtn = function (i, lvl) {
      const slot = D.spells.slots.filter(function (s) { return s.level === lvl; })[0];
      if (!slot) return "";
      const avail = slot.max - (S.slots[lvl] || 0);
      return '<button class="btn small" data-act="cast" data-i="' + i + '" data-slot="' + lvl + '"' +
        (avail ? "" : " disabled") + ">Ячейка " + lvl + " · " + avail + "/" + slot.max + "</button>";
    };

    document.getElementById("magicList").innerHTML = D.spells.list.map(function (sp, i) {
      const src = sourceOf(sp);
      const buttons = [];
      const badges = [];
      if (sp.prepared) badges.push('<span class="badge gold">подготовлено</span>');
      if (sp.ritual) badges.push('<span class="badge">ритуал</span>');
      if (sp.free) {
        const fr = resById(sp.free);
        const freeAvail = fr ? resAvail(fr) : 0;
        buttons.push('<button class="btn small" data-act="castFree" data-i="' + i + '"' +
          (freeAvail ? "" : " disabled") + ">Бесплатно" + (freeAvail ? "" : " · 0") + "</button>");
      } else if (sp.ritual) {
        buttons.push('<button class="btn small" data-act="castRitual" data-i="' + i + '">Ритуал</button>');
      } else if (sp.level === 0) {
        buttons.push('<button class="btn small" data-act="cast" data-i="' + i + '">Сотворить</button>');
      } else {
        buttons.push(slotBtn(i, sp.level));
      }
      return '<div class="card spell">' +
        '<div class="spellhead"><b>' + esc(sp.name) + '</b><span class="tag">' +
          (sp.level === 0 ? "заговор" : sp.level + " круг") + " · " + esc(src ? src.name : "") + "</span></div>" +
        (badges.length ? '<div class="tags">' + badges.join(" ") + "</div>" : "") +
        '<div class="tags">' + sp.tags.map(function (t) {
          return '<span class="chip">' + esc(t) + "</span>";
        }).join("") + "</div>" +
        '<div class="hint"' + (/зм/.test(sp.components || "") ? ' style="color:var(--gold)"' : "") +
          '>Компоненты: ' + esc(sp.components || "—") + "</div>" +
        '<div class="spelltext">' + esc(sp.text) + "</div>" +
        '<div class="btnrow">' + buttons.join("") + "</div>" +
      "</div>";
    }).join("");

    document.getElementById("magicExtra").innerHTML =
      '<div class="card"><div class="eqtitle">Заговоры</div>' +
        D.spells.cantrips.map(function (c) {
          return '<div class="subspell"><div class="spellhead"><b>' + esc(c.name) + '</b><span class="tag">заговор</span></div>' +
            '<div class="tags">' + c.tags.map(function (t) {
              return '<span class="chip">' + esc(t) + "</span>";
            }).join("") + "</div>" +
            '<div class="hint"' + (/зм/.test(c.components || "") ? ' style="color:var(--gold)"' : "") +
              '>Компоненты: ' + esc(c.components || "—") + "</div>" +
            '<div class="spelltext">' + esc(c.text) + "</div></div>";
        }).join("") +
      "</div>" +
      '<div class="card"><div class="hint">Ритуалы отмечены в списке заклинаний. «Знаток ритуалов» позволяет сотворять их без подготовки и без ячейки. В — вербальный, С — соматический, М — материальный компонент.</div></div>';
  }

  function renderBlood() {
    const el = document.getElementById("bloodMain");
    if (!el) return;
    const blood = resById("blood");
    const dice = S.baneFeed ? Math.max(1, Math.floor(D.feed.dice / 2)) : D.feed.dice;

    el.innerHTML =
      '<div class="card hero"><div class="dragonmark">🩸</div><div class="hero-body">' +
        '<div class="hero-name">Кровь и Голод</div>' +
        '<div class="hero-title">Сородич · Вентру</div>' +
        '<div class="hero-meta"><span>Пункты крови не восстанавливаются на отдыхе</span>' +
        '<span>Кости кормления — пул к6 урона, не ресурс</span></div>' +
      "</div></div>" +

      '<div class="card">' +
        '<div class="reshead"><b>Пункты крови</b><span class="muted">' +
          resAvail(blood) + "/" + resMax(blood) + "</span></div>" +
        pipsHTML(S.res.blood || 0, resMax(blood), "res", 'data-id="blood"') +
        '<div class="btnrow">' +
          '<button class="btn small" data-act="bloodGain">＋ пункт крови</button>' +
          '<button class="btn small" data-act="bloodSpend">− пункт крови</button>' +
        "</div>" +
        '<div class="hint">' + esc(blood.hint) + "</div>" +
      "</div>" +

      '<div class="card">' +
        '<div class="reshead"><b>Кормление</b><span class="muted">' + dice + 'к6 + 2</span></div>' +
        '<div class="btnrow">' +
          '<button class="btn primary" data-act="feed">Кормление · ' + dice + 'к6 + 2</button>' +
        "</div>" +
        '<div class="inline" style="margin-top:8px">' +
          '<label class="chipbtn' + (S.baneFeed ? " on" : "") + '" style="cursor:pointer"' +
            ' data-act="baneFeed">Проклятие Вентру: не «согласный» — ' +
            Math.max(1, Math.floor(D.feed.dice / 2)) + 'к6</label>' +
        "</div>" +
        '<div class="hint">Кости кормления — пул к6 урона Кормления, а не запас использований: доступны при каждом кормлении, но не больше максимума уровня (' +
          D.feed.dice + 'к6). Среднее существо даёт до 3 пунктов крови.</div>' +
      "</div>" +

      '<div class="card">' +
        '<div class="reshead"><b>Торпор</b><span class="tag ' + (S.torpor ? "cooling" : "") + '">' +
          (S.torpor ? "активен" : "нет") + "</span></div>" +
        '<div class="hint">При 6 степенях истощения вы не умираете: 1 ХП, Бессознательный, пока не потратите пункт крови.</div>' +
        '<div class="btnrow">' +
          '<button class="btn small" data-act="torpor">' + (S.torpor ? "Выйти из торпора" : "Войти в торпор") + "</button>" +
        "</div>" +
      "</div>" +

      '<h2 class="srcgroup">Слабости</h2>' +
      '<div class="card">' +
        '<div class="chips">' +
          '<button class="chipbtn' + (S.sun ? " on" : "") + '" data-act="sun">Слабость к солнцу</button>' +
          '<span class="chip vuln">Уязвимость: огонь</span>' +
          '<span class="chip vuln">Уязвимость: излучение</span>' +
          '<span class="chip">Кровоядность: 1 кровь в день</span>' +
          '<span class="chip">Кол в сердце</span>' +
          '<span class="chip">Нежить: не стареет</span>' +
        "</div>" +
        '<div class="hint">На солнечном свету — помеха на все Тесты к20. Ежедневно тратится 1 пункт крови (Средний размер).</div>' +
      "</div>" +

      '<h2 class="srcgroup">Фамильяр</h2>' +
      '<div class="card">' +
        '<div class="spellhead"><b>' + esc(D.familiar.name) + '</b><span class="tag">' + esc(D.familiar.type) + "</span></div>" +
        '<div class="hero-meta"><span>' + esc(D.familiar.size) + " · " + esc(D.familiar.speed) + "</span>" +
        "<span>" + esc(D.familiar.senses) + "</span></div>" +
        '<div class="spelltext">' + esc(D.familiar.text) + "</div>" +
        '<div class="hint">' + esc(D.familiar.mechanics) + "</div>" +
      "</div>" +
      '<div class="card warn">' + esc(D.familiar.hook) + "</div>";
  }

  function refreshHeader() {
    const h = document.getElementById("hStats");
    if (h) {
      const blood = resById("blood");
      const chips = [
        ["КД", acNow()],
        ["ХП", S.hp.current + "/" + S.hp.max],
        ["Иниц.", fmt(D.combat.initiative)],
        ["Пасс.", D.combat.passivePerception],
        ["Кровь", resAvail(blood) + "/" + resMax(blood)],
        ["XP", W.xp.toLocaleString("ru-RU")]
      ];
      h.innerHTML = chips.map(function (c) {
        return '<span class="hchip"><b>' + c[1] + "</b> " + c[0] + "</span>";
      }).join("");
    }
    const q = document.getElementById("sheetQuick");
    if (q) q.innerHTML = quickHTML();
  }

  function commit() {
    save();
    refreshHeader();
    renderCombat();
    renderMagic();
    renderBlood();
  }

  function renderAll() {
    renderSheet();
    renderCombat();
    renderMagic();
    renderBlood();
    renderXp();
    refreshHeader();
  }

  /* ---------- действия ---------- */

  function applyHp(delta) {
    if (delta < 0) {
      let dmg = -delta;
      const absorbed = Math.min(S.hp.temp, dmg);
      S.hp.temp -= absorbed;
      dmg -= absorbed;
      S.hp.current = clamp(S.hp.current - dmg, 0, S.hp.max);
    } else {
      S.hp.current = clamp(S.hp.current + delta, 0, S.hp.max);
    }
  }

  /* ---------- кости хитов ---------- */

  /* Пул может быть смешанным: 3к10 + 1к6 на 4 уровне (кость 4 ур. — Волшебника).
     Тратим от мелкой к крупной, поэтому очередь строится по возрастанию кости. */
  function hitDieQueue() {
    const pool = (D.combat.hitDice.pool || []).slice().sort(function (a, b) { return a.die - b.die; });
    const q = [];
    pool.forEach(function (b) {
      for (let i = 0; i < b.count; i++) q.push(b.die);
    });
    return q;
  }

  function hitDiceLabel() {
    const pool = (D.combat.hitDice.pool || []).slice().sort(function (a, b) { return b.die - a.die; });
    return pool.map(function (b) { return b.count + "к" + b.die; }).join(" + ");
  }

  function nextHitDie() {
    const q = hitDieQueue();
    return S.hitDice.used < q.length ? q[S.hitDice.used] : null;
  }

  function hitDieNextLabel() {
    const die = nextHitDie();
    return die ? "к" + die : "кость хитов";
  }

  function spendHitDie() {
    const q = hitDieQueue();
    const die = nextHitDie();
    if (!die) { toastSafe("Кости хитов закончились"); return; }
    const r = randDie(die);
    const heal = Math.max(0, r + mod(scoreOf("con")));
    S.hitDice.used = Math.min(q.length, S.hitDice.used + 1);
    S.hp.current = clamp(S.hp.current + heal, 0, S.hp.max);
    pushLog("Кость хитов к" + die + ": " + r + " " + fmt(mod(scoreOf("con"))) +
      " = " + heal + " хитов");
    toastSafe("Восстановлено " + heal + " хитов");
  }

  function resetResources(kind) {
    D.resources.forEach(function (r) {
      if (r.reset === kind) S.res[r.id] = 0;
    });
  }

  function longRest() {
    const blood = resById("blood");
    if (resAvail(blood) <= 0) {
      toastSafe("Нет пунктов крови: отдых не даёт пользы");
      return;
    }
    S.hp.current = S.hp.max;
    S.hp.temp = 0;
    S.hitDice.used = 0;
    D.spells.slots.forEach(function (sl) { S.slots[sl.level] = 0; });
    resetResources("short");
    resetResources("long");
    S.concentration = "";
    S.exhaustion = Math.max(0, S.exhaustion - 1);
    pushLog("Длинный отдых: хиты, ячейки и ресурсы восстановлены (кроме крови и костей кормления)");
    commit();
    toastSafe("Длинный отдых завершён");
  }

  function shortRest() {
    resetResources("short");
    pushLog("Короткий отдых: восстановлены ресурсы короткого отдыха");
    commit();
    toastSafe("Короткий отдых: потрать кости хитов, если нужно");
  }

  function spendBlood(n) {
    const blood = resById("blood");
    if (resAvail(blood) < n) { toastSafe("Не хватает пунктов крови"); return false; }
    S.res.blood = (S.res.blood || 0) + n;
    return true;
  }

  function gainBlood(n) {
    const blood = resById("blood");
    S.res.blood = clamp((S.res.blood || 0) - n, 0, resMax(blood));
  }

  function feedRoll() {
    const dice = S.baneFeed ? Math.max(1, Math.floor(D.feed.dice / 2)) : D.feed.dice;
    const rolls = [];
    for (let i = 0; i < dice; i++) rolls.push(randDie(6));
    const total = rolls.reduce(function (a, b) { return a + b; }, 0) + mod(scoreOf("con"));
    const six = rolls.indexOf(6) >= 0;
    if (six) gainBlood(1);
    pushLog("Кормление: " + dice + "к6 [" + rolls.join(", ") + "] " + fmt(mod(scoreOf("con"))) +
      " = " + total + " некротического; максимум хитов цели −" + total +
      (six ? " · 6 на кости: +1 кровь" : ""));
    commit();
    toastSafe("Кормление: " + total + (six ? " · +1 кровь" : ""));
  }

  function bloodHeal(formula) {
    if (!spendBlood(1)) return;
    const r = rollFormula(formula || "1d10+3");
    S.hp.current = clamp(S.hp.current + r.total, 0, S.hp.max);
    pushLog("Сила крови: −1 пункт, лечение " + r.detail + " = " + r.total);
    commit();
    toastSafe("Восстановлено " + r.total + " хитов");
  }

  function castSpell(i, free) {
    const sp = D.spells.list[i];
    if (!sp) return;
    if (free) {
      const r = resById(sp.free);
      if (!r || resAvail(r) <= 0) { toastSafe("Бесплатные использования закончились"); return; }
      S.res[r.id] = (S.res[r.id] || 0) + 1;
      pushLog("Без ячейки: " + sp.name + " (Сл " + (sourceOf(sp) ? sourceOf(sp).dc : 11) + ")");
      commit();
      toastSafe("Применено без ячейки");
      return;
    }
    if (!sp.level) {
      pushLog("Заговор: " + sp.name);
      renderLog();
      toastSafe("Заговор сотворён");
      return;
    }
    const slot = D.spells.slots.filter(function (sl) { return sl.level === sp.level; })[0];
    if (!slot) { toastSafe("Нет ячейки " + sp.level + " круга"); return; }
    if ((S.slots[sp.level] || 0) >= slot.max) { toastSafe("Нет свободных ячеек " + sp.level + " круга"); return; }
    S.slots[sp.level] = (S.slots[sp.level] || 0) + 1;
    pushLog("Ячейка " + sp.level + " круга: " + sp.name);
    commit();
    toastSafe("Потрачена ячейка " + sp.level + " круга");
  }

  document.addEventListener("click", function (e) {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;

    if (act === "hp") {
      applyHp(int(b.dataset.d, 0));
      commit();
    } else if (act === "hitdie") {
      spendHitDie();
      commit();
    } else if (act === "restShort") {
      shortRest();
    } else if (act === "restLong") {
      longRest();
    } else if (act === "exh") {
      S.exhaustion = clamp(S.exhaustion + int(b.dataset.d, 0), 0, 6);
      if (S.exhaustion >= 6) {
        S.torpor = true;
        S.hp.current = Math.min(S.hp.current, 1);
        pushLog("Истощение 6: торпор — 1 ХП, Бессознательный");
      }
      commit();
    } else if (act === "insp") {
      S.inspiration = !S.inspiration;
      commit();
    } else if (act === "cond") {
      const c = b.dataset.cond;
      const i = S.conditions.indexOf(c);
      if (i >= 0) S.conditions.splice(i, 1); else S.conditions.push(c);
      commit();
    } else if (act === "res") {
      const r = resById(b.dataset.id);
      if (!r) return;
      const max = resMax(r);
      const used = S.res[r.id] || 0;
      const avail = max - used;
      const n = int(b.dataset.n, 1);
      S.res[r.id] = n <= avail ? max - (n - 1) : max - n;
      commit();
    } else if (act === "slot") {
      const level = int(b.dataset.level, 1);
      const slot = D.spells.slots.filter(function (sl) { return sl.level === level; })[0];
      if (!slot) return;
      const used = S.slots[level] || 0;
      const avail = slot.max - used;
      const n = int(b.dataset.n, 1);
      S.slots[level] = n <= avail ? slot.max - (n - 1) : slot.max - n;
      commit();
    } else if (act === "cast") {
      castSpell(int(b.dataset.i, 0), false);
    } else if (act === "castRitual") {
      const sp = D.spells.list[int(b.dataset.i, 0)];
      if (!sp) return;
      pushLog("Ритуал: " + sp.name + " (без ячейки)");
      toastSafe("Ритуал: " + sp.name);
    } else if (act === "castFree") {
      castSpell(int(b.dataset.i, 0), true);
    } else if (act === "atkHit") {
      rollD20(int(b.dataset.hit, 0), "Атака: " + b.dataset.name);
    } else if (act === "atkDmg") {
      rollDamage(b.dataset.dmg, "Урон: " + b.dataset.name, b.dataset.type);
    } else if (act === "bloodHeal") {
      bloodHeal(b.dataset.heal);
    } else if (act === "bloodGain") {
      gainBlood(1);
      commit();
      toastSafe("＋1 пункт крови");
    } else if (act === "bloodSpend") {
      if (spendBlood(1)) { commit(); toastSafe("−1 пункт крови"); }
    } else if (act === "feed") {
      feedRoll();
    } else if (act === "baneFeed") {
      S.baneFeed = !S.baneFeed;
      commit();
    } else if (act === "sun") {
      S.sun = !S.sun;
      renderSheet();
      commit();
      toastSafe(S.sun ? "На солнце: помеха на к20" : "Тень: обычные броски");
    } else if (act === "mageArmor") {
      S.mageArmor = !S.mageArmor;
      commit();
    } else if (act === "torpor") {
      S.torpor = !S.torpor;
      if (S.torpor) {
        S.hp.current = Math.min(S.hp.current, 1);
        pushLog("Торпор: 1 ХП, Бессознательный");
      } else if (spendBlood(1)) {
        pushLog("Выход из торпора: −1 пункт крови");
      } else {
        S.torpor = true;
        toastSafe("Для выхода нужен пункт крови");
      }
      commit();
    } else if (act === "torporOff") {
      if (spendBlood(1)) {
        S.torpor = false;
        pushLog("Выход из торпора: −1 пункт крови");
        commit();
      } else {
        toastSafe("Нет пунктов крови");
      }
    } else if (act === "xpAdd") {
      const input = document.getElementById("xpAmount");
      addXp(input ? input.value : 0);
      if (input) input.value = "";
    } else if (act === "xpQuick") {
      addXp(b.dataset.n);
    } else if (act === "xpUndo") {
      undoXp();
    } else if (act === "levelGo") {
      switchLevel(b.dataset.level);
    } else if (act === "featOpen") {
      openFeat(b.dataset.feat);
    } else if (act === "counterAdd") {
      W.counters.push({
        id: "counter-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        name: "", value: 0, max: null
      });
      save();
      renderCounters();
    } else if (act === "counterRemove") {
      W.counters = W.counters.filter(function (c) { return c.id !== b.dataset.id; });
      save();
      renderCounters();
    } else if (act === "counterInc") {
      const c = W.counters.filter(function (x) { return x.id === b.dataset.id; })[0];
      if (c) { c.value = Math.max(0, Number(c.value || 0) + 1); save(); renderCounters(); }
    } else if (act === "counterDec") {
      const c = W.counters.filter(function (x) { return x.id === b.dataset.id; })[0];
      if (c) { c.value = Math.max(0, Number(c.value || 0) - 1); save(); renderCounters(); }
    } else if (act === "save") {
      const key = b.dataset.key;
      rollD20(saveBonus(key), "Спасбросок " + (byKey[key] ? byKey[key].name : key), {
        adv: (D.savesAdv || []).indexOf(key) >= 0
      });
    } else if (act === "skill") {
      const sk = D.skills[int(b.dataset.i, 0)];
      if (sk) rollD20(skillBonus(sk), sk.name, { adv: !!sk.adv });
    } else if (act === "die") {
      const sides = int(b.dataset.sides, 20);
      if (sides === 20) {
        rollD20(int(S.diceMod, 0), "к20");
      } else {
        const r = randDie(sides);
        pushLog("к" + sides + ": " + r);
        toastSafe("к" + sides + ": " + r);
      }
    } else if (act === "d20") {
      rollD20(int(S.diceMod, 0), "к20");
    } else if (act === "mode") {
      S.diceMode = b.dataset.mode;
      save();
      renderCombat();
    } else if (act === "clearLog") {
      S.log = [];
      save();
      renderLog();
    }
  });

  document.addEventListener("change", function (e) {
    if (applyCounterField(e.target)) { renderCounters(); return; }
    const f = e.target.dataset && e.target.dataset.sfield;
    if (!f) return;
    if (f === "hpCurrent") {
      S.hp.current = clamp(int(e.target.value, 0), 0, S.hp.max);
      commit();
    } else if (f === "hpMax") {
      S.hp.max = Math.max(1, int(e.target.value, S.hp.max));
      S.hp.current = clamp(S.hp.current, 0, S.hp.max);
      commit();
    } else if (f === "temp") {
      S.hp.temp = Math.max(0, int(e.target.value, 0));
      commit();
    } else if (f === "diceMod") {
      S.diceMod = e.target.value;
      save();
      renderCombat();
    }
  });

  document.addEventListener("input", function (e) {
    if (applyCounterField(e.target)) return;
    const f = e.target.dataset && e.target.dataset.sinput;
    if (!f) return;
    if (f === "notes") { S.notes = e.target.value; save(); }
    if (f === "concentration") { S.concentration = e.target.value; save(); }
  });

  /* ---------- экспорт, импорт, сброс ---------- */

  function exportAll() {
    const wallet = window.WalletApp ? window.WalletApp.getState() : null;
    const payload = {
      app: "elanor",
      version: 2,
      exportedAt: new Date().toISOString(),
      wallet: wallet,
      xp: W.xp,
      xpLog: W.xpLog,
      activeLevel: W.activeLevel,
      sheets: W.sheets
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "elanor-" + new Date().toISOString().slice(0, 10) + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    toastSafe("Файл сохранён");
  }

  function importAll(file, done) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const parsed = JSON.parse(reader.result);
        let imported = false;
        if (parsed && parsed.wallet && window.WalletApp) {
          window.WalletApp.setState(parsed.wallet);
          imported = true;
        } else if (parsed && (parsed.wallets || parsed.items)) {
          if (window.WalletApp) window.WalletApp.setState(parsed);
          imported = true;
        }
        if (parsed && parsed.sheets) {
          W = normalizeStore(parsed);
          S = W.sheets[W.activeLevel];
          D = ROOT.levels[W.activeLevel];
          save();
          imported = true;
        } else if (parsed && parsed.sheet) {
          S = normalizeSheet(parsed.sheet);
          W.sheets[W.activeLevel] = S;
          if (parsed.xp != null) W.xp = Math.max(0, int(parsed.xp, 0));
          save();
          imported = true;
        }
        if (!imported) { toastSafe("В файле нет данных приложения"); return; }
        renderAll();
        if (done) done();
        toastSafe("Импортировано");
      } catch (err) {
        toastSafe("Ошибка файла");
      }
    };
    reader.readAsText(file);
  }

  /* ---------- ссылка на данные ---------- */

  function bytesToB64url(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(text) {
    let s = String(text).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function encodeSharePayload(payload) {
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    if (typeof CompressionStream === "function") {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        const buf = await new Response(stream).arrayBuffer();
        return "z" + bytesToB64url(new Uint8Array(buf));
      } catch (e) {}
    }
    return "j" + bytesToB64url(bytes);
  }
  async function decodeShare(text) {
    const mode = text.charAt(0);
    const body = (mode === "z" || mode === "j") ? text.slice(1) : text;
    const bytes = b64urlToBytes(body);
    let json;
    if (mode === "z") {
      if (typeof DecompressionStream !== "function") throw new Error("Нет поддержки сжатия");
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      json = await new Response(stream).text();
    } else {
      json = new TextDecoder().decode(bytes);
    }
    return JSON.parse(json);
  }
  function buildSharePayload() {
    return {
      app: "elanor",
      v: 2,
      exportedAt: new Date().toISOString(),
      wallet: window.WalletApp ? window.WalletApp.getState() : null,
      xp: W.xp,
      xpLog: W.xpLog,
      activeLevel: W.activeLevel,
      sheets: W.sheets
    };
  }
  async function buildShareLink() {
    const encoded = await encodeSharePayload(buildSharePayload());
    return location.origin + location.pathname + "#d=" + encoded;
  }
  function clearShareHash() {
    try { history.replaceState(null, "", location.pathname + location.search); }
    catch (e) { location.hash = ""; }
  }
  async function copyText(text, box) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    if (box) {
      box.focus();
      box.select();
      try { return document.execCommand("copy"); } catch (e) {}
    }
    return false;
  }
  function closeOverlay(ov) {
    if (!ov) return;
    ov.remove();
    document.body.classList.remove("lock");
  }
  function openOverlay(html) {
    const ov = document.createElement("div");
    ov.className = "overlay open";
    ov.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' + html + "</div>";
    document.body.appendChild(ov);
    document.body.classList.add("lock");
    ov.addEventListener("click", function (e) {
      if (e.target === ov) closeOverlay(ov);
    });
    return ov;
  }
  async function shareLink() {
    let link;
    try { link = await buildShareLink(); }
    catch (e) { toastSafe("Не удалось создать ссылку"); return; }
    const ov = openOverlay(
      '<div class="sh-head"><div class="t">Поделиться данными</div><button class="x" data-close aria-label="Закрыть">×</button></div>' +
      '<div class="hint">Ссылка содержит текущий лист и кошелёк. Открывший её увидит эти данные.</div>' +
      '<textarea class="share-link" id="shareLinkBox" readonly rows="3" aria-label="Ссылка на данные"></textarea>' +
      '<div class="hint" id="shareLen"></div>' +
      '<button class="btn primary block" data-copy style="margin-top:8px">Скопировать ссылку</button>' +
      (navigator.share ? '<button class="btn block" data-native style="margin-top:8px">Поделиться…</button>' : "") +
      '<button class="btn block" data-close style="margin-top:8px">Закрыть</button>'
    );
    const box = ov.querySelector("#shareLinkBox");
    box.value = link;
    ov.querySelector("#shareLen").textContent = link.length > 8000
      ? "Ссылка длинная: " + link.length + " символов. Для мессенджеров надёжнее экспорт в файл."
      : "Длина ссылки: " + link.length + " символов.";
    ov.addEventListener("click", async function (e) {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-close")) { closeOverlay(ov); return; }
      if (b.hasAttribute("data-copy")) {
        const ok = await copyText(link, box);
        toastSafe(ok ? "Ссылка скопирована" : "Скопируй ссылку из поля");
        return;
      }
      if (b.hasAttribute("data-native")) {
        try {
          await navigator.share({ title: "Эланор", text: "Данные приложения «Эланор»", url: link });
        } catch (err) {}
      }
    });
    box.focus();
    box.select();
  }
  function sharedSummary(payload) {
    const level = payload.activeLevel || ROOT.current;
    const items = payload.wallet && Array.isArray(payload.wallet.items) ? payload.wallet.items.length : 0;
    const xp = Number(payload.xp) || 0;
    return D.meta.name + " · " + level + " уровень · " + xp.toLocaleString("ru-RU") + " XP · предметов: " + items;
  }
  function applySharedPayload(payload) {
    if (payload.wallet && window.WalletApp) window.WalletApp.setState(payload.wallet);
    if (payload.sheets) {
      setStoreState(payload);
    } else if (payload.sheet) {
      S = normalizeSheet(payload.sheet);
      W.sheets[W.activeLevel] = S;
      if (payload.xp != null) W.xp = Math.max(0, int(payload.xp, 0));
      save();
      renderAll();
    }
    clearShareHash();
  }
  function showImportDialog(payload) {
    const ov = openOverlay(
      '<div class="sh-head"><div class="t">Данные из ссылки</div><button class="x" data-keep aria-label="Закрыть">×</button></div>' +
      '<div class="card" style="margin-bottom:10px"><div class="eqtitle">Что в ссылке</div>' +
        '<div class="spelltext">' + esc(sharedSummary(payload)) + "</div></div>" +
      '<div class="hint">Импорт заменит текущие лист и кошелёк на этом устройстве.</div>' +
      '<button class="btn primary block" data-apply style="margin-top:10px">Импортировать</button>' +
      '<button class="btn block" data-keep style="margin-top:8px">Оставить текущие данные</button>'
    );
    ov.addEventListener("click", function (e) {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-apply")) {
        applySharedPayload(payload);
        closeOverlay(ov);
        toastSafe("Данные из ссылки загружены");
      } else if (b.hasAttribute("data-keep")) {
        closeOverlay(ov);
        clearShareHash();
      }
    });
  }
  async function handleSharedHash() {
    const m = /^#d=(.+)$/.exec(location.hash || "");
    if (!m) return;
    let payload = null;
    try { payload = await decodeShare(m[1]); }
    catch (e) { toastSafe("Ссылка с данными повреждена"); clearShareHash(); return; }
    if (!payload || payload.app !== "elanor") {
      toastSafe("В ссылке нет данных Эланор");
      clearShareHash();
      return;
    }
    showImportDialog(payload);
  }

  function resetAll(done) {
    if (!confirm("Сбросить лист и кошелёк? Это удалит всё игровое состояние.")) return;
    if (window.WalletApp) window.WalletApp.reset();
    W = normalizeStore(defStore());
    S = W.sheets[W.activeLevel];
    D = ROOT.levels[W.activeLevel];
    save();
    renderAll();
    if (done) done();
    toastSafe("Всё сброшено");
  }

  window.SheetApp = {
    getState: getSheetState,
    getStore: getStoreState,
    setState: setSheetState,
    setStore: setStoreState,
    setLevel: switchLevel,
    addXp: addXp,
    undoXp: undoXp,
    reset: resetSheet,
    exportAll: exportAll,
    importAll: importAll,
    resetAll: resetAll,
    shareLink: shareLink,
    buildShareLink: buildShareLink,
    refreshEquipment: renderEquipment
  };

  window.addEventListener("elanor:wallet-changed", renderEquipment);

  const shareBtn = document.getElementById("share");
  if (shareBtn) shareBtn.addEventListener("click", function () { shareLink(); });

  renderAll();
  if (typeof window.switchTab === "function") window.switchTab("sheet");
  handleSharedHash();
})();
