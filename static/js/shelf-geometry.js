/* ==========================================================================
   Highest Tale · shelf-geometry.js
   Mede o voo de cada livro (lombada → centro da cena). Script pequeno e
   síncrono, compartilhado por:
   - library.js (motor de animação);
   - script inline de pré-seleção (library.html), que posiciona o tomo
     indicado por ?tomo= antes do primeiro paint, inclusive para o morph da
     View Transitions na volta da leitura.
   ========================================================================== */

(function () {
  'use strict';

  const BOOK_WIDTH = 300;
  const BOOK_HEIGHT = 420;
  const BOOK_ASPECT = BOOK_HEIGHT / BOOK_WIDTH; // 1.4

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * Calcula o deslocamento (x, y) e a escala de cada lombada até o centro
   * da cena. Também grava --fly-x/--fly-y/--fly-scale em cada .book-slot,
   * que são a fonte do fallback 100% CSS (sem GSAP).
   *
   * @param {HTMLElement} scene  elemento #shelfScene
   * @param {HTMLElement[]} slots elementos .book-slot
   * @param {boolean} isMobile layout ≤ 980 px
   * @returns {{width:number,height:number,flights:Array<{x:number,y:number,scale:number}>}|null}
   */
  function measureFlights(scene, slots, isMobile) {
    if (!scene || !slots || !slots.length) return null;

    const rect = scene.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    if (!width || !height) return null;

    let targetHeight;
    let topPadding;

    if (isMobile) {
      // Capa única e centralizada; desconta o espaço das setas laterais.
      topPadding = clamp(height * 0.035, 16, 26);
      const maxWidth = Math.max(140, width - 118);
      targetHeight = Math.min(height * 0.8, 440, maxWidth * BOOK_ASPECT);
      targetHeight = Math.max(200, targetHeight);
    } else {
      // Mesa: capa em destaque no centro da cena, sem cobrir as setas.
      topPadding = clamp(height * 0.022, 10, 22);
      const maxWidth = width * 0.44;
      targetHeight = Math.min(height * 0.72, 580, maxWidth * BOOK_ASPECT);
      targetHeight = Math.max(280, targetHeight);
    }

    const targetCenterX = rect.left + width / 2;
    const targetCenterY = rect.top + topPadding + targetHeight / 2;
    const scale = targetHeight / BOOK_HEIGHT;
    const flights = [];

    slots.forEach(function (slot, index) {
      const slotRect = slot.getBoundingClientRect();
      const slotCenterX = slotRect.left + slotRect.width / 2;
      const slotCenterY = slotRect.top + slotRect.height / 2;

      const flight = {
        x: targetCenterX - slotCenterX,
        y: targetCenterY - slotCenterY,
        scale: scale
      };
      flights[index] = flight;

      slot.style.setProperty('--fly-x', flight.x.toFixed(2) + 'px');
      slot.style.setProperty('--fly-y', flight.y.toFixed(2) + 'px');
      slot.style.setProperty('--fly-scale', flight.scale.toFixed(4));
    });

    return { width: width, height: height, flights: flights };
  }

  window.BiblioShelfGeometry = {
    BOOK_WIDTH: BOOK_WIDTH,
    BOOK_HEIGHT: BOOK_HEIGHT,
    BOOK_ASPECT: BOOK_ASPECT,
    clamp: clamp,
    measureFlights: measureFlights
  };
})();
