/* ==========================================================================
   Highest Tale · library.js
   Máquina de estados da estante: seleção, voo 3D, painel, setas, teclado,
   swipe, trilho mobile e abertura do tomo.

   Motor de movimento (híbrido, em camadas):
   - GSAP anima SOMENTE as transforms de .book (voo, retorno, hover, arrasto
     e impulso de abertura no fallback). O CSS não anima transform de .book
     quando html.has-gsap está ativo.
   - CSS continua dono de hover/foco (brilho/sombra), da capa (.book-front),
     do véu, do painel e das microinterações.
   - View Transitions API (cross-document) faz o morph da capa até o emblema
     do leitor; sem suporte, o véu + abertura da capa continuam valendo.
   - Sem GSAP (script bloqueado, por exemplo), o fallback 100% CSS continua
     funcionando pelas classes de estado e variáveis --fly-*.
   ========================================================================== */

(function () {
  'use strict';

  function initLibrary() {
    const page = document.getElementById('libraryPage');
    const scene = document.getElementById('shelfScene');
    if (!page || !scene) return;

    const row = document.getElementById('shelfRow');
    if (!row) return;
    const slots = Array.from(row.querySelectorAll('.book-slot'));
    const books = slots.map(function (slot) { return slot.querySelector('.book'); });
    const count = slots.length;
    if (!count) return;

    const rail = document.getElementById('mobileRail');
    const railButtons = rail ? Array.from(rail.querySelectorAll('.rail-spine')) : [];
    const infoPanel = document.getElementById('bookInfo');
    const infoEmpty = infoPanel ? infoPanel.querySelector('[data-info="empty"]') : null;
    const infoBooks = infoPanel
      ? Array.from(infoPanel.querySelectorAll('.info-book'))
      : [];
    const veil = document.getElementById('pageVeil');
    const prevButton = document.getElementById('prevBook');
    const nextButton = document.getElementById('nextBook');
    const hint = document.getElementById('sceneHint');

    const Nav = window.BiblioNav || {};
    const Geometry = window.BiblioShelfGeometry || null;
    const gsap = window.gsap || null;
    const hasGsap = Boolean(gsap && typeof gsap.to === 'function');

    const mqMobile = window.matchMedia('(max-width: 980px)');
    const mqHover = window.matchMedia('(hover: hover) and (pointer: fine)');
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    let isMobile = mqMobile.matches;

    // A pré-seleção via ?tomo= é feita por um script inline antes do primeiro
    // paint (para o morph da View Transitions). Aqui apenas assumimos o estado.
    const initialSelected = slots.findIndex(function (slot) {
      return slot.classList.contains('is-selected');
    });
    let selectedIndex = initialSelected >= 0 ? initialSelected : null;
    let isAnimating = false;
    let openTimer = null;
    let resizeFrame = 0;
    let vtCleanupTimer = 0;

    let flights = [];
    let dragX = 0;
    let dragRot = 0;

    // Retornos em curso: slot → tween GSAP (ou timer no fallback CSS).
    const returning = new Map();

    if (hasGsap) {
      // A classe fica em <html> para que as regras CSS `html.has-gsap ...`
      // desliguem as transições de transform de .book (o GSAP assume o controle).
      document.documentElement.classList.add('has-gsap');
      gsap.config({ nullTargetWarn: false });
      books.forEach(function (book) {
        gsap.set(book, {
          transformPerspective: 2000,
          transformOrigin: '50% 50%',
          x: 0,
          y: 0,
          z: 0,
          rotationY: 90,
          scale: 1
        });
      });
    }

    /* ----------------------------------------------------------------------
       Utilidades
       ---------------------------------------------------------------------- */

    function clamp(value, min, max) {
      if (Geometry && typeof Geometry.clamp === 'function') {
        return Geometry.clamp(value, min, max);
      }
      return Math.min(max, Math.max(min, value));
    }

    function slugAt(index) {
      return books[index].dataset.book || '';
    }

    function reduceMotion() {
      if (typeof Nav.prefersReducedMotion === 'function') {
        return Nav.prefersReducedMotion();
      }
      return mqReduced.matches;
    }

    function supportsViewTransitions() {
      return (
        typeof document.startViewTransition === 'function' &&
        typeof CSS !== 'undefined' &&
        typeof CSS.supports === 'function' &&
        CSS.supports('view-transition-name: none')
      );
    }

    function shelfPose() {
      return { x: 0, y: 0, z: 0, rotationY: 90, scale: 1 };
    }

    function selectedPose(index, dx, rot) {
      const flight = flights[index] || { x: 0, y: 0, scale: 1.25 };
      return {
        x: flight.x + (dx || 0),
        y: flight.y,
        z: 0,
        rotationY: rot || 0,
        scale: flight.scale
      };
    }

    /* ----------------------------------------------------------------------
       Medição do voo: calcula, para cada lombada, o deslocamento e a escala
       até o centro da cena. A geometria vive em shelf-geometry.js e grava
       --fly-* em cada slot (usado pelo fallback CSS); aqui guardamos os
       mesmos valores em JS para os tweens do GSAP.
       ---------------------------------------------------------------------- */

    function measureFlights() {
      if (!Geometry) return;

      scene.classList.add('is-measuring');
      const result = Geometry.measureFlights(scene, slots, isMobile);
      if (result) flights = result.flights;

      // Força o navegador a aplicar os novos valores sem animar o reposicionamento.
      void scene.offsetWidth;
      scene.classList.remove('is-measuring');

      if (!hasGsap || !result || isAnimating) return;

      // Redimensionar no meio de um retorno/hover encerra o movimento e
      // reposiciona todos os livros sem animação.
      returning.forEach(function (entry, slot) {
        if (entry && typeof entry.kill === 'function') entry.kill();
        slot.classList.remove('is-returning');
      });
      returning.clear();
      books.forEach(function (book) {
        gsap.killTweensOf(book);
      });
      slots.forEach(function (slot, index) {
        if (index === selectedIndex) {
          gsap.set(books[index], selectedPose(index, dragX, dragRot));
        } else {
          gsap.set(books[index], shelfPose());
        }
      });
    }

    function scheduleMeasure() {
      if (resizeFrame) return;
      resizeFrame = window.requestAnimationFrame(function () {
        resizeFrame = 0;
        syncMode();
        measureFlights();
      });
    }

    function syncMode() {
      const nowMobile = mqMobile.matches;
      if (nowMobile !== isMobile) {
        isMobile = nowMobile;
        resetDrag();
      }
      applyTabIndex();
    }

    /* ----------------------------------------------------------------------
       Tabindex: no mobile, só o livro selecionado é alcançável por Tab;
       no desktop, todas as lombadas são focáveis.
       ---------------------------------------------------------------------- */

    function applyTabIndex() {
      books.forEach(function (book, index) {
        if (isMobile) {
          book.setAttribute('tabindex', index === selectedIndex ? '0' : '-1');
        } else {
          book.removeAttribute('tabindex');
        }
      });

      if (isMobile && document.activeElement && document.activeElement.closest) {
        const focusedBook = document.activeElement.closest('.book');
        if (focusedBook && focusedBook.getAttribute('tabindex') === '-1') {
          const activeIndex = books.indexOf(focusedBook);
          if (activeIndex !== -1) {
            const target = railButtons[activeIndex] || books[selectedIndex];
            if (target) target.focus({ preventScroll: true });
          }
        }
      }
    }

    /* ----------------------------------------------------------------------
       Estado visual: retorno, painel de pergaminho, trilho e dica.
       ---------------------------------------------------------------------- */

    function clearReturning(index) {
      const slot = slots[index];
      const entry = returning.get(slot);
      if (entry) {
        if (typeof entry.kill === 'function') entry.kill();
        else window.clearTimeout(entry);
        returning.delete(slot);
      }
      slot.classList.remove('is-returning');
    }

    function markReturning(index) {
      const slot = slots[index];
      const book = books[index];
      clearReturning(index);

      // Fallback 100% CSS: a classe .is-returning dispara a transição de volta.
      if (!hasGsap) {
        slot.classList.add('is-returning');
        const timer = window.setTimeout(function () {
          if (returning.get(slot) === timer) returning.delete(slot);
          slot.classList.remove('is-returning');
        }, 1050);
        returning.set(slot, timer);
        return;
      }

      if (reduceMotion()) {
        gsap.set(book, shelfPose());
        return;
      }

      slot.classList.add('is-returning');
      const tween = gsap.to(book, {
        x: 0,
        y: 0,
        z: 0,
        rotationY: 90,
        scale: 1,
        duration: 0.88,
        ease: 'power3.out',
        overwrite: 'auto',
        onComplete: function () {
          if (returning.get(slot) === tween) returning.delete(slot);
          slot.classList.remove('is-returning');
        }
      });
      returning.set(slot, tween);
    }

    function updateInfo() {
      if (!infoPanel) return;

      if (infoEmpty) infoEmpty.hidden = selectedIndex !== null;

      infoBooks.forEach(function (article) {
        const match =
          selectedIndex !== null && article.dataset.info === slugAt(selectedIndex);
        article.hidden = !match;
      });

      if (selectedIndex === null) {
        infoPanel.style.removeProperty('--info-accent');
      } else {
        const primary = slots[selectedIndex].style
          .getPropertyValue('--book-primary')
          .trim();
        if (primary) infoPanel.style.setProperty('--info-accent', primary);
      }

      infoPanel.scrollTop = 0;

      if (hint) {
        const hasContent =
          selectedIndex !== null && books[selectedIndex].getAttribute('href') !== '#';
        hint.textContent =
          selectedIndex === null
            ? 'Passe o cursor sobre as lombadas · clique ou use as setas'
            : hasContent
              ? 'Clique na capa para abrir o tomo · setas para trocar de livro'
              : 'Tomo em preparação · setas para trocar de livro';
      }
    }

    function updateRail() {
      railButtons.forEach(function (button, index) {
        button.setAttribute('aria-pressed', index === selectedIndex ? 'true' : 'false');
      });
    }

    /* ----------------------------------------------------------------------
       View Transitions: nomes temporários para o morph capa ↔ emblema.
       - is-vt-source: livro selecionado que está abrindo (página antiga).
       - is-vt-target: livro pré-selecionado ao voltar da leitura (página nova).
       ---------------------------------------------------------------------- */

    function clearVtTargets() {
      slots.forEach(function (slot) {
        slot.classList.remove('is-vt-target');
      });
    }

    function armVtCleanup() {
      const hasTarget = slots.some(function (slot) {
        return slot.classList.contains('is-vt-target');
      });
      if (!hasTarget) return;

      if (vtCleanupTimer) window.clearTimeout(vtCleanupTimer);
      vtCleanupTimer = window.setTimeout(function () {
        vtCleanupTimer = 0;
        clearVtTargets();
      }, 1600);

      window.addEventListener('pagereveal', function onReveal(event) {
        window.removeEventListener('pagereveal', onReveal);
        const transition = event.viewTransition;
        if (transition && transition.finished && typeof transition.finished.then === 'function') {
          transition.finished.then(clearVtTargets, clearVtTargets);
        } else {
          clearVtTargets();
        }
      });
    }

    /* ----------------------------------------------------------------------
       Arrasto (swipe): feedback visual do livro selecionado.
       ---------------------------------------------------------------------- */

    function resetDrag() {
      scene.classList.remove('is-dragging');
      dragX = 0;
      dragRot = 0;
      scene.style.setProperty('--drag-x', '0px');
      scene.style.setProperty('--drag-rot', '0deg');
    }

    function settleSelectedFromDrag() {
      if (!hasGsap || selectedIndex === null) return;
      const pose = selectedPose(selectedIndex, 0, 0);

      if (reduceMotion()) {
        gsap.set(books[selectedIndex], pose);
        return;
      }

      gsap.to(books[selectedIndex], {
        x: pose.x,
        y: pose.y,
        z: 0,
        rotationY: 0,
        scale: pose.scale,
        duration: 0.55,
        ease: 'back.out(1.6)',
        overwrite: 'auto'
      });
    }

    /* ----------------------------------------------------------------------
       Seleção
       ---------------------------------------------------------------------- */

    function selectBook(index, options) {
      options = options || {};
      if (isAnimating) return;

      const normalized = ((index % count) + count) % count;
      if (normalized === selectedIndex) return;

      const previous = selectedIndex;
      clearVtTargets();

      if (previous !== null) {
        slots[previous].classList.remove('is-selected', 'is-opening', 'is-vt-source');
        markReturning(previous);
      }

      selectedIndex = normalized;
      const slot = slots[normalized];
      const book = books[normalized];
      clearReturning(normalized);
      slot.classList.remove('is-opening', 'is-vt-source');
      slot.classList.add('is-selected');

      resetDrag();
      scene.classList.add('has-selection');

      updateInfo();
      updateRail();
      applyTabIndex();

      if (hasGsap) {
        const pose = selectedPose(normalized, 0, 0);
        if (reduceMotion()) {
          gsap.set(book, pose);
        } else {
          gsap.to(book, {
            x: pose.x,
            y: pose.y,
            z: 0,
            rotationY: 0,
            scale: pose.scale,
            duration: 0.92,
            ease: 'back.out(1.12)',
            overwrite: 'auto'
          });
        }
      }

      if (options.focusBook) {
        books[normalized].focus({ preventScroll: true });
      }
    }

    function clearSelection() {
      if (isAnimating || selectedIndex === null) return;

      const previous = selectedIndex;
      clearVtTargets();
      slots[previous].classList.remove('is-selected', 'is-opening', 'is-vt-source');
      markReturning(previous);
      selectedIndex = null;

      resetDrag();
      scene.classList.remove('has-selection');

      updateInfo();
      updateRail();
      applyTabIndex();

      if (isMobile && document.activeElement && document.activeElement.closest) {
        const focusedBook = document.activeElement.closest('.book');
        if (focusedBook) {
          const button = railButtons[previous];
          if (button) button.focus({ preventScroll: true });
        }
      }
    }

    function step(direction) {
      if (isAnimating) return;
      if (selectedIndex === null) {
        selectBook(direction > 0 ? 0 : count - 1);
        return;
      }
      selectBook(selectedIndex + direction);
    }

    /* ----------------------------------------------------------------------
       Abertura do tomo.
       Com View Transitions: morph nativo imediato (capa → emblema do leitor).
       Sem suporte: capa gira, livro sobe, véu cobre a cena e navega em 680 ms.
       ---------------------------------------------------------------------- */

    function openBook(index, hrefOverride) {
      if (isAnimating) return;
      const slot = slots[index];
      const link = books[index];
      if (!slot || !link) return;

      const href = hrefOverride || link.getAttribute('href');
      if (!href || href === '#') return;

      isAnimating = true;
      resetDrag();
      clearVtTargets();

      if (reduceMotion()) {
        window.location.href = href;
        return;
      }

      if (supportsViewTransitions()) {
        // O nome view-transition-name de .book-front vem de .is-vt-source.
        // Navegar já faz o snapshot antigo capturar a capa fechada no centro.
        slot.classList.add('is-vt-source');
        window.location.href = href;
        return;
      }

      slot.classList.add('is-opening');
      if (veil) veil.classList.add('is-active');

      if (hasGsap) {
        const pose = selectedPose(index, 6, -5);
        gsap.to(books[index], {
          x: pose.x,
          y: pose.y - 10,
          z: 0,
          rotationY: -5,
          scale: pose.scale + 0.045,
          duration: 0.6,
          ease: 'power3.out',
          overwrite: 'auto'
        });
      }

      const delay = 680;
      openTimer = window.setTimeout(function () {
        openTimer = null;
        window.location.href = href;
      }, delay);
    }

    /* ----------------------------------------------------------------------
       Hover: o livro é puxado alguns milímetros para fora da estante.
       No fallback CSS isso é feito por :hover; com GSAP, por tweens em .book.
       Brilho e sombra da lombada continuam por conta do CSS.
       ---------------------------------------------------------------------- */

    function bindHover() {
      if (!hasGsap) return;

      slots.forEach(function (slot, index) {
        slot.addEventListener('pointerenter', function (event) {
          if (isMobile || isAnimating || reduceMotion() || !mqHover.matches) return;
          if (event.pointerType && event.pointerType !== 'mouse') return;
          if (slot.classList.contains('is-selected') || slot.classList.contains('is-returning')) return;
          if (scene.classList.contains('is-dragging')) return;

          gsap.to(books[index], {
            x: 0,
            y: -9,
            z: 26,
            rotationY: 90,
            scale: 1,
            duration: 0.42,
            ease: 'power2.out',
            overwrite: 'auto'
          });
        });

        slot.addEventListener('pointerleave', function () {
          if (isMobile || !mqHover.matches) return;
          if (slot.classList.contains('is-selected') || slot.classList.contains('is-returning')) return;

          if (reduceMotion() || isAnimating) {
            gsap.set(books[index], shelfPose());
            return;
          }

          gsap.to(books[index], {
            x: 0,
            y: 0,
            z: 0,
            rotationY: 90,
            scale: 1,
            duration: 0.5,
            ease: 'power2.out',
            overwrite: 'auto'
          });
        });
      });
    }

    /* ----------------------------------------------------------------------
       Eventos: livros, setas, trilho, CTA do painel
       ---------------------------------------------------------------------- */

    function isModifiedClick(event) {
      return (
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        event.button !== 0
      );
    }

    // O clique é ouvido na vaga (.book-slot), que é um plano 2D e recebe o
    // ponteiro mesmo com o livro girado 90° em 3D. Cliques na capa voadora e
    // o Enter no link .book borbulham até aqui.
    slots.forEach(function (slot, index) {
      slot.addEventListener('click', function (event) {
        if (isModifiedClick(event)) return;
        event.preventDefault();
        if (isAnimating) return;

        if (index === selectedIndex) {
          openBook(index);
        } else {
          selectBook(index);
        }
      });
    });

    books.forEach(function (book) {
      book.addEventListener('dragstart', function (event) {
        event.preventDefault();
      });
    });

    if (prevButton) {
      prevButton.addEventListener('click', function () {
        step(-1);
      });
    }
    if (nextButton) {
      nextButton.addEventListener('click', function () {
        step(1);
      });
    }

    railButtons.forEach(function (button, index) {
      button.addEventListener('click', function () {
        if (isAnimating) return;
        if (index === selectedIndex) openBook(index);
        else selectBook(index);
      });
    });

    if (infoPanel) {
      infoPanel.addEventListener('click', function (event) {
        if (!event.target.closest) return;
        const cta = event.target.closest('[data-open-book]');
        if (!cta) return;
        if (isModifiedClick(event)) return;
        if (selectedIndex === null) return;

        event.preventDefault();
        openBook(selectedIndex, cta.getAttribute('href'));
      });
    }

    /* ----------------------------------------------------------------------
       Teclado: ← → percorrem a estante; Esc fecha a capa; Enter abre.
       ---------------------------------------------------------------------- */

    document.addEventListener('keydown', function (event) {
      if (event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const target = event.target;
      const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        (target && target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'Escape') {
        if (selectedIndex !== null) {
          event.preventDefault();
          clearSelection();
        }
      } else if (event.key === 'Enter') {
        const isBody = !target || target === document.body;
        if (isBody && selectedIndex !== null && !isAnimating) {
          event.preventDefault();
          openBook(selectedIndex);
        }
      }
    });

    /* ----------------------------------------------------------------------
       Gesto de arrastar na cena (toque ou mouse).
       O SwipeNav continua sendo o reconhecedor (limiares, flick, supressão de
       clique); o GSAP só dá o feedback visual e a volta com mola.
       ---------------------------------------------------------------------- */

    let swipe = null;
    if (typeof Nav.SwipeNav === 'function') {
      swipe = new Nav.SwipeNav(scene, {
        threshold: 44,
        restraint: 1.15,
        onStart: function () {
          if (isAnimating) return;
          scene.classList.add('is-dragging');
          if (hasGsap && selectedIndex !== null) {
            gsap.killTweensOf(books[selectedIndex]);
          }
        },
        onMove: function (info) {
          if (isAnimating) return;
          const dx = info.dx;
          if (isMobile) {
            dragX = clamp(dx * 0.42, -84, 84);
            dragRot = clamp(dx * 0.035, -7, 7);
          } else {
            dragX = clamp(dx * 0.22, -42, 42);
            dragRot = clamp(dx * 0.02, -4, 4);
          }
          scene.style.setProperty('--drag-x', dragX.toFixed(1) + 'px');
          scene.style.setProperty('--drag-rot', dragRot.toFixed(2) + 'deg');

          if (hasGsap && selectedIndex !== null) {
            const pose = selectedPose(selectedIndex, dragX, dragRot);
            gsap.set(books[selectedIndex], {
              x: pose.x,
              y: pose.y,
              z: 0,
              rotationY: dragRot,
              scale: pose.scale
            });
          }
        },
        onEnd: function (info) {
          resetDrag();
          if (isAnimating) return;
          if (info.passed) step(info.direction);
          else settleSelectedFromDrag();
        },
        onCancel: function () {
          resetDrag();
          settleSelectedFromDrag();
        }
      });
    }

    /* ----------------------------------------------------------------------
       Redimensionamento, fontes e restauração do histórico
       ---------------------------------------------------------------------- */

    window.addEventListener('resize', scheduleMeasure, { passive: true });
    window.addEventListener('orientationchange', scheduleMeasure);
    window.addEventListener('load', scheduleMeasure);

    if (typeof mqMobile.addEventListener === 'function') {
      mqMobile.addEventListener('change', scheduleMeasure);
    } else if (typeof mqMobile.addListener === 'function') {
      mqMobile.addListener(scheduleMeasure);
    }

    if (typeof mqReduced.addEventListener === 'function') {
      mqReduced.addEventListener('change', scheduleMeasure);
    } else if (typeof mqReduced.addListener === 'function') {
      mqReduced.addListener(scheduleMeasure);
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(scheduleMeasure);
    }

    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(scheduleMeasure);
      observer.observe(scene);
    }

    window.addEventListener('pageshow', function (event) {
      if (!event.persisted) return;

      isAnimating = false;
      if (openTimer) {
        window.clearTimeout(openTimer);
        openTimer = null;
      }

      clearVtTargets();
      slots.forEach(function (slot) {
        slot.classList.remove('is-opening', 'is-vt-source');
      });
      if (veil) veil.classList.remove('is-active');

      returning.forEach(function (entry, slot) {
        if (entry && typeof entry.kill === 'function') entry.kill();
        else window.clearTimeout(entry);
        slot.classList.remove('is-returning');
      });
      returning.clear();

      if (hasGsap) {
        books.forEach(function (book) {
          gsap.killTweensOf(book);
        });
      }

      resetDrag();
      scheduleMeasure();
    });

    /* ----------------------------------------------------------------------
       Inicialização
       ---------------------------------------------------------------------- */

    bindHover();
    syncMode();
    measureFlights();
    if (selectedIndex !== null) scene.classList.add('has-selection');
    updateInfo();
    updateRail();
    armVtCleanup();

    document.documentElement.classList.remove('is-booting');
    page.classList.remove('is-booting');

    // Exposto apenas para depuração no console e testes.
    page.__library = {
      select: selectBook,
      clear: clearSelection,
      open: openBook,
      measure: measureFlights,
      hasGsap: hasGsap,
      viewTransitions: supportsViewTransitions,
      destroy: function () {
        if (swipe) swipe.destroy();
        if (openTimer) window.clearTimeout(openTimer);
        if (vtCleanupTimer) window.clearTimeout(vtCleanupTimer);
        if (hasGsap) {
          books.forEach(function (book) {
            gsap.killTweensOf(book);
          });
        }
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLibrary);
  } else {
    initLibrary();
  }
})();
