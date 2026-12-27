/* ==========================================================================
   Highest Tale · daytime.js
   Ciclo dia/noite do salão a partir do relógio local do dispositivo.

   - A roda do dia (daytime.svg) dá uma volta completa a cada 24 h:
     0 h = sol embaixo (meia-noite), 6 h = esquerda, 12 h = topo, 18 h = direita.
   - O ângulo é acumulativo: na virada de 360° para 0° a roda continua no
     mesmo sentido, sem saltos; a cada segundo o CSS completa a fração até o
     próximo segundo com uma transição linear curta.
   - O céu, as nuvens, as estrelas, as colinas e a iluminação do cenário são
     interpolados entre quadros-chave do dia (variáveis CSS em .library-page).
   - A primeira aplicação é síncrona, antes do primeiro paint (script sem
     defer no fim de library.html): a roda já nasce na orientação do horário.
   - Com prefers-reduced-motion a roda continua correta, porém sem transição.
   ========================================================================== */

(function () {
  'use strict';

  const page = document.getElementById('libraryPage');
  const sky = document.getElementById('hallSky');
  if (!page || !sky) return;

  /* Quadros-chave do dia (hora local). Cores em hexadecimal; valores
     numéricos interpolados linearmente. A lista fecha o ciclo em 24 h. */
  const KEYS = [
    {
      h: 0,
      top: '#060b1c', mid: '#0c1832', horizon: '#1b2c4c',
      bloom: '#33528a', bloomOp: 0.22,
      stars: 0.95, cloud: '#7d93c0', cloudOp: 0.12,
      hillFar: '#0e1a34', hillNear: '#070d1e',
      warm: 0.06, day: 0, night: 0.5,
      beam: '#7fa6e0', beamOp: 0.05,
      halo: '#86a8e0', haloOp: 0.26
    },
    {
      h: 4.5,
      top: '#0a1330', mid: '#1f2f58', horizon: '#5d4f74',
      bloom: '#c97a80', bloomOp: 0.26,
      stars: 0.62, cloud: '#a58ea8', cloudOp: 0.18,
      hillFar: '#17233f', hillNear: '#0b1224',
      warm: 0.1, day: 0.03, night: 0.42,
      beam: '#98a6d6', beamOp: 0.05,
      halo: '#b39ad8', haloOp: 0.28
    },
    {
      h: 6,
      top: '#2c4776', mid: '#7286b0', horizon: '#f8b074',
      bloom: '#ffab60', bloomOp: 0.6,
      stars: 0.14, cloud: '#ffc9a2', cloudOp: 0.3,
      hillFar: '#3c3e5e', hillNear: '#1d1f3a',
      warm: 0.26, day: 0.26, night: 0.16,
      beam: '#ffc48a', beamOp: 0.11,
      halo: '#ffc48a', haloOp: 0.34
    },
    {
      h: 8,
      top: '#3a6ca4', mid: '#84aad0', horizon: '#f7e0bb',
      bloom: '#fff0cf', bloomOp: 0.32,
      stars: 0, cloud: '#fff1dc', cloudOp: 0.4,
      hillFar: '#3f5c76', hillNear: '#1e3648',
      warm: 0.16, day: 0.62, night: 0.05,
      beam: '#ffe6bd', beamOp: 0.12,
      halo: '#ffe9c4', haloOp: 0.3
    },
    {
      h: 12,
      top: '#2d6ba8', mid: '#6fa3d0', horizon: '#d0e4f2',
      bloom: '#ffffff', bloomOp: 0.22,
      stars: 0, cloud: '#ffffff', cloudOp: 0.34,
      hillFar: '#3a617c', hillNear: '#1c3a4e',
      warm: 0.08, day: 0.72, night: 0.02,
      beam: '#eaf4ff', beamOp: 0.1,
      halo: '#fff6dc', haloOp: 0.26
    },
    {
      h: 16.5,
      top: '#34699e', mid: '#7ea4cc', horizon: '#f6d6a6',
      bloom: '#ffe2b0', bloomOp: 0.34,
      stars: 0, cloud: '#ffe9c9', cloudOp: 0.34,
      hillFar: '#3f5c76', hillNear: '#1d3548',
      warm: 0.18, day: 0.6, night: 0.05,
      beam: '#ffe2b4', beamOp: 0.12,
      halo: '#ffe4b8', haloOp: 0.3
    },
    {
      h: 18,
      top: '#2e3f70', mid: '#8a6f8a', horizon: '#f59052',
      bloom: '#ff9a52', bloomOp: 0.62,
      stars: 0.1, cloud: '#ffb886', cloudOp: 0.34,
      hillFar: '#3b3358', hillNear: '#1b1734',
      warm: 0.28, day: 0.22, night: 0.18,
      beam: '#ffb87e', beamOp: 0.12,
      halo: '#ffb87e', haloOp: 0.36
    },
    {
      h: 19.5,
      top: '#121e44', mid: '#313b68', horizon: '#8d4f62',
      bloom: '#c0626a', bloomOp: 0.3,
      stars: 0.58, cloud: '#b07a94', cloudOp: 0.2,
      hillFar: '#1a2546', hillNear: '#0c1328',
      warm: 0.13, day: 0.05, night: 0.4,
      beam: '#a99ac8', beamOp: 0.06,
      halo: '#c79ad8', haloOp: 0.28
    },
    {
      h: 21,
      top: '#060b1c', mid: '#0c1832', horizon: '#1b2c4c',
      bloom: '#33528a', bloomOp: 0.22,
      stars: 0.95, cloud: '#7d93c0', cloudOp: 0.12,
      hillFar: '#0e1a34', hillNear: '#070d1e',
      warm: 0.06, day: 0, night: 0.5,
      beam: '#7fa6e0', beamOp: 0.05,
      halo: '#86a8e0', haloOp: 0.26
    }
  ];

  // Fecha o ciclo com o quadro das 0 h transladado para as 24 h.
  const NIGHT = KEYS[0];
  KEYS.push(Object.assign({}, NIGHT, { h: 24 }));

  const COLOR_FIELDS = ['top', 'mid', 'horizon', 'bloom', 'cloud', 'hillFar', 'hillNear', 'beam', 'halo'];
  const NUMBER_FIELDS = ['bloomOp', 'stars', 'cloudOp', 'warm', 'day', 'night', 'beamOp', 'haloOp'];
  const CSS_VARS = {
    top: '--sky-top',
    mid: '--sky-mid',
    horizon: '--sky-horizon',
    bloom: '--sky-bloom',
    bloomOp: '--sky-bloom-opacity',
    stars: '--sky-stars',
    cloud: '--cloud-color',
    cloudOp: '--cloud-opacity',
    hillFar: '--hill-far',
    hillNear: '--hill-near',
    beam: '--beam-color',
    beamOp: '--beam-opacity',
    halo: '--sky-halo',
    haloOp: '--sky-halo-opacity',
    warm: '--hall-warm',
    day: '--hall-day',
    night: '--hall-night'
  };

  /* ------------------------------------------------------------------------
     Utilidades
     ------------------------------------------------------------------------ */

  function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  function mixRgb(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t)
    ];
  }

  function rgbString(rgb) {
    return 'rgb(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ')';
  }

  function rgbaString(rgb, alpha) {
    return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + alpha.toFixed(3) + ')';
  }

  function round(value, digits) {
    return Number(value.toFixed(digits));
  }

  // Pré-converte as cores dos quadros-chave para RGB.
  KEYS.forEach(function (key) {
    COLOR_FIELDS.forEach(function (field) {
      key[field + 'Rgb'] = hexToRgb(key[field]);
    });
  });

  // Horas decimais do dia local, contínuas (inclui milissegundos).
  function localHours(date) {
    return (
      date.getHours() +
      date.getMinutes() / 60 +
      date.getSeconds() / 3600 +
      date.getMilliseconds() / 3600000
    );
  }

  // Interpola a paleta entre os dois quadros-chave que cercam `hours`.
  function paletteAt(hours) {
    let index = 0;
    for (let i = 0; i < KEYS.length - 1; i++) {
      if (hours >= KEYS[i].h && hours <= KEYS[i + 1].h) {
        index = i;
        break;
      }
    }
    const from = KEYS[index];
    const to = KEYS[index + 1];
    const span = to.h - from.h || 1;
    const t = Math.min(1, Math.max(0, (hours - from.h) / span));

    const out = {};
    COLOR_FIELDS.forEach(function (field) {
      out[field] = mixRgb(from[field + 'Rgb'], to[field + 'Rgb'], t);
    });
    NUMBER_FIELDS.forEach(function (field) {
      out[field] = from[field] + (to[field] - from[field]) * t;
    });
    return out;
  }

  /* ------------------------------------------------------------------------
     Aplicação das variáveis
     ------------------------------------------------------------------------ */

  const rootStyle = page.style;
  const reducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };

  let lastRawAngle = null;   // último ângulo bruto (0–360°)
  let wheelAngle = 0;        // ângulo acumulado, sem saltos na virada do dia

  function applyPalette(palette) {
    rootStyle.setProperty(CSS_VARS.top, rgbString(palette.top));
    rootStyle.setProperty(CSS_VARS.mid, rgbString(palette.mid));
    rootStyle.setProperty(CSS_VARS.horizon, rgbString(palette.horizon));
    rootStyle.setProperty(CSS_VARS.bloom, rgbString(palette.bloom));
    rootStyle.setProperty(CSS_VARS.bloomOp, round(palette.bloomOp, 3));
    rootStyle.setProperty(CSS_VARS.stars, round(palette.stars, 3));
    rootStyle.setProperty(CSS_VARS.cloud, rgbString(palette.cloud));
    rootStyle.setProperty(CSS_VARS.cloudOp, round(palette.cloudOp, 3));
    rootStyle.setProperty(CSS_VARS.hillFar, rgbString(palette.hillFar));
    rootStyle.setProperty(CSS_VARS.hillNear, rgbString(palette.hillNear));
    rootStyle.setProperty(CSS_VARS.beam, rgbString(palette.beam));
    rootStyle.setProperty(CSS_VARS.beamOp, round(palette.beamOp, 3));
    rootStyle.setProperty(CSS_VARS.halo, rgbString(palette.halo));
    rootStyle.setProperty(CSS_VARS.haloOp, round(palette.haloOp, 3));
    rootStyle.setProperty(CSS_VARS.warm, round(palette.warm, 3));
    rootStyle.setProperty(CSS_VARS.day, round(palette.day, 3));
    rootStyle.setProperty(CSS_VARS.night, round(palette.night, 3));

    // As velas ganham força à noite; a luz azul da janela também.
    rootStyle.setProperty('--glow-warm', round(0.5 + palette.night * 0.85, 3));
    rootStyle.setProperty('--glow-cool', round(0.32 + palette.night * 1.0, 3));

    // Luz ambiente sobre o conteúdo (livros, estante e painel): sempre suave
    // para não comprometer a leitura do pergaminho.
    rootStyle.setProperty('--hall-warm-tint', round(palette.warm * 0.46, 3));
    rootStyle.setProperty('--hall-day-tint', round(palette.day * 0.06, 3));
    rootStyle.setProperty('--hall-cool-tint', round(palette.night * 0.12, 3));
  }

  function applyRotation(hours) {
    const raw = (hours * 15) % 360;
    if (lastRawAngle === null) {
      wheelAngle = raw;
    } else {
      let delta = raw - lastRawAngle;
      // Viradas de 360° → 0° (e ajustes para trás no relógio) giram pelo
      // caminho mais curto, mantendo o movimento contínuo.
      if (delta > 180) delta -= 360;
      else if (delta < -180) delta += 360;
      wheelAngle += delta;
    }
    lastRawAngle = raw;
    page.style.setProperty('--sky-angle', wheelAngle.toFixed(4) + 'deg');
  }

  function currentState(date) {
    const hours = localHours(date);
    applyPalette(paletteAt(hours));
    applyRotation(hours);
    return { hours: hours, angle: wheelAngle };
  }

  let lastState = { hours: 0, angle: 0 };

  /* ------------------------------------------------------------------------
     Relógio: atualiza a cada segundo, alinhado à virada do segundo local
     ------------------------------------------------------------------------ */

  let timer = 0;
  let live = false;

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
  }

  function schedule() {
    clearTimer();
    const now = new Date();
    // Pequena folga para o navegador não atrasar a atualização além do
    // término da transição CSS (1,05 s); a roda permanece em movimento.
    const delay = 1000 - now.getMilliseconds() + 20;
    timer = setTimeout(tick, delay);
  }

  function tick() {
    const now = new Date();
    lastState = currentState(now);
    page.dataset.skyHour = lastState.hours.toFixed(3);
    schedule();
  }

  // Salto instantâneo (aba volta do segundo plano, relógio mudou etc.):
  // aplica o estado sem animar o deslocamento acumulado.
  function snap() {
    page.classList.add('is-sky-snap');
    lastRawAngle = null;
    const now = new Date();
    lastState = currentState(now);
    page.dataset.skyHour = lastState.hours.toFixed(3);
    // Força o recálculo de estilo para o próximo quadro já sem transição.
    void page.offsetWidth;
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        page.classList.remove('is-sky-snap');
      });
    });
  }

  function goLive() {
    if (live) return;
    live = true;
    page.classList.add('is-sky-live');
  }

  function start() {
    snap();
    schedule();
    // A transição só é ligada depois do primeiro paint: a roda já nasceu
    // na orientação certa e não "gira" para alcançá-la ao carregar.
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(goLive);
    });
  }

  // Pausa o timer com a aba oculta e ressincroniza ao voltar.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      clearTimer();
    } else {
      snap();
      schedule();
    }
  });

  // Mudança no relógio do sistema (fuso, horário de verão, ajuste manual):
  // ressincroniza sem saltos assim que possível.
  window.addEventListener('focus', function () {
    const now = new Date();
    if (lastState.hours && Math.abs(localHours(now) - lastState.hours) > 0.002) {
      snap();
    }
  });

  if (reducedMotion && typeof reducedMotion.addEventListener === 'function') {
    reducedMotion.addEventListener('change', function () {
      page.classList.toggle('is-sky-reduced', reducedMotion.matches);
    });
  }
  page.classList.toggle('is-sky-reduced', Boolean(reducedMotion && reducedMotion.matches));

  start();

  // Gancho discreto para diagnóstico e testes visuais.
  window.BiblioDaytime = {
    refresh: function () { lastState = currentState(new Date()); },
    state: function () { return { hours: lastState.hours, angle: lastState.angle }; }
  };
})();
