/* ==========================================================================
   Highest Tale · navigation.js
   Utilitários compartilhados: gesto de arrastar (swipe), leitura e índice.
   Carregado em todas as páginas; a estante complementa com library.js.
   ========================================================================== */

(function () {
  'use strict';

  const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mqDrawer = window.matchMedia('(max-width: 960px)');

  function prefersReducedMotion() {
    return mqReduced.matches;
  }

  /* ------------------------------------------------------------------------
     SwipeNav — reconhece arrastos horizontais com Pointer Events.
     Mantém o clique normal intacto quando não houve arrasto e o suprime
     logo depois de um swipe, para não selecionar/abrir o livro sem querer.
     ------------------------------------------------------------------------ */
  class SwipeNav {
    constructor(element, options) {
      if (!element) throw new Error('SwipeNav: elemento não informado.');
      this.el = element;
      this.opts = Object.assign(
        {
          threshold: 44,      // distância mínima (px) para considerar um swipe
          restraint: 1.15,    // o quanto o eixo X deve superar o eixo Y
          startTolerance: 8,  // movimento mínimo para começar a rastrear
          onStart: null,
          onMove: null,
          onEnd: null,
          onCancel: null
        },
        options || {}
      );

      this.pointerId = null;
      this.startX = 0;
      this.startY = 0;
      this.lastX = 0;
      this.lastTime = 0;
      this.tracking = false;
      this.dragging = false;
      this.suppressUntil = 0;

      this._onDown = this._onDown.bind(this);
      this._onMove = this._onMove.bind(this);
      this._onUp = this._onUp.bind(this);
      this._onCancel = this._onCancel.bind(this);
      this._onClickCapture = this._onClickCapture.bind(this);

      this.el.addEventListener('pointerdown', this._onDown, { passive: true });
      this.el.addEventListener('click', this._onClickCapture, true);
    }

    _isInteractive(target) {
      if (!target || typeof target.closest !== 'function') return false;
      return Boolean(
        target.closest('button, input, textarea, select, [data-swipe-ignore]')
      );
    }

    _onDown(event) {
      if (this.pointerId !== null) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (this._isInteractive(event.target)) return;

      this.pointerId = event.pointerId;
      this.startX = event.clientX;
      this.startY = event.clientY;
      this.lastX = event.clientX;
      this.lastTime = performance.now();
      this.tracking = true;
      this.dragging = false;

      window.addEventListener('pointermove', this._onMove, { passive: false });
      window.addEventListener('pointerup', this._onUp);
      window.addEventListener('pointercancel', this._onCancel);
    }

    _detach() {
      window.removeEventListener('pointermove', this._onMove);
      window.removeEventListener('pointerup', this._onUp);
      window.removeEventListener('pointercancel', this._onCancel);
    }

    _onMove(event) {
      if (!this.tracking || event.pointerId !== this.pointerId) return;

      const dx = event.clientX - this.startX;
      const dy = event.clientY - this.startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!this.dragging) {
        if (absX < this.opts.startTolerance && absY < this.opts.startTolerance) {
          return;
        }
        // Gesto claramente vertical: solta o ponteiro para a rolagem natural.
        if (absY > absX * 0.92) {
          this._finish(false);
          return;
        }
        if (absX < this.opts.startTolerance) return;
        this.dragging = true;
        if (typeof this.opts.onStart === 'function') {
          this.opts.onStart({ dx: dx, dy: dy, event: event });
        }
      }

      if (event.cancelable) event.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - this.lastTime);
      this.velocityX = (event.clientX - this.lastX) / dt;
      this.lastX = event.clientX;
      this.lastTime = now;

      if (typeof this.opts.onMove === 'function') {
        this.opts.onMove({ dx: dx, dy: dy, event: event });
      }
    }

    _onUp(event) {
      if (!this.tracking || event.pointerId !== this.pointerId) return;

      const dx = event.clientX - this.startX;
      const dy = event.clientY - this.startY;
      const wasDragging = this.dragging;
      const velocity = this.velocityX || 0;

      this._finish(true);

      if (!wasDragging) return;

      // Um arrasto não deve virar clique no livro que está sob o dedo.
      this.suppressUntil = performance.now() + 420;

      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      const passed =
        absX >= this.opts.threshold && absX > absY * this.opts.restraint;
      const flick = absX > 26 && Math.abs(velocity) > 0.45 && absX > absY;

      if (typeof this.opts.onEnd === 'function') {
        this.opts.onEnd({
          dx: dx,
          dy: dy,
          velocity: velocity,
          passed: passed || flick,
          direction: dx < 0 ? 1 : -1
        });
      }
    }

    _onCancel(event) {
      if (!this.tracking || event.pointerId !== this.pointerId) return;
      const wasDragging = this.dragging;
      this._finish(false);
      if (wasDragging && typeof this.opts.onCancel === 'function') {
        this.opts.onCancel();
      }
    }

    _finish(completed) {
      this._detach();
      this.tracking = false;
      this.dragging = false;
      this.pointerId = null;
      if (!completed) {
        this.startX = this.lastX = 0;
      }
    }

    _onClickCapture(event) {
      if (performance.now() < this.suppressUntil) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') {
          event.stopImmediatePropagation();
        }
      }
    }

    destroy() {
      this._detach();
      this.el.removeEventListener('pointerdown', this._onDown);
      this.el.removeEventListener('click', this._onClickCapture, true);
      this.tracking = false;
      this.dragging = false;
      this.pointerId = null;
    }
  }

  /* ------------------------------------------------------------------------
     Página de leitura: índice em gaveta, progresso, voltar ao topo e atalhos.
     ------------------------------------------------------------------------ */
  function initReader() {
    const tocToggle = document.getElementById('tocToggle');
    const sidebar = document.getElementById('bookSidebar');
    const scrim = document.getElementById('sidebarScrim');
    const tocClose = document.getElementById('tocClose');
    const progressBar = document.getElementById('readingProgress');
    const backToTop = document.getElementById('backToTop');
    const sheet = document.getElementById('readingSheet');
    const header = document.getElementById('readerHeader');

    if (!sidebar) return;

    let drawerOpen = false;
    let lastFocused = null;

    function focusableInSidebar() {
      return Array.from(
        sidebar.querySelectorAll(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter(function (el) {
        return el.offsetParent !== null || el === document.activeElement;
      });
    }

    function openDrawer() {
      if (drawerOpen || !tocToggle) return;
      drawerOpen = true;
      lastFocused = document.activeElement;
      sidebar.classList.add('is-open');
      if (scrim) scrim.hidden = false;
      tocToggle.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      // Espera a transição começar para mover o foco sem "saltos" no iOS.
      window.setTimeout(function () {
        if (drawerOpen && tocClose) tocClose.focus();
      }, 60);
    }

    function closeDrawer(restoreFocus) {
      if (!drawerOpen) return;
      drawerOpen = false;
      sidebar.classList.remove('is-open');
      if (scrim) scrim.hidden = true;
      if (tocToggle) tocToggle.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
      if (restoreFocus !== false) {
        const target = lastFocused && document.contains(lastFocused) ? lastFocused : tocToggle;
        if (target) target.focus({ preventScroll: true });
      }
    }

    if (tocToggle) {
      tocToggle.addEventListener('click', function () {
        if (drawerOpen) closeDrawer();
        else openDrawer();
      });
    }
    if (tocClose) tocClose.addEventListener('click', function () { closeDrawer(); });
    if (scrim) scrim.addEventListener('click', function () { closeDrawer(); });

    // Fechar a gaveta ao voltar para o layout com índice fixo.
    const onBreakpoint = function (event) {
      if (!event.matches) closeDrawer(false);
    };
    if (typeof mqDrawer.addEventListener === 'function') {
      mqDrawer.addEventListener('change', onBreakpoint);
    } else if (typeof mqDrawer.addListener === 'function') {
      mqDrawer.addListener(onBreakpoint);
    }

    // Foco preso dentro da gaveta enquanto ela está aberta.
    sidebar.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab' || !drawerOpen) return;
      const items = focusableInSidebar();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    /* Progresso de leitura + botão "voltar ao topo" */
    let ticking = false;

    function updateScrollUI() {
      ticking = false;
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const max = Math.max(0, doc.scrollHeight - window.innerHeight);
      const ratio = max > 0 ? Math.min(1, Math.max(0, scrollTop / max)) : 0;

      if (progressBar) {
        progressBar.style.width = (ratio * 100).toFixed(2) + '%';
      }
      if (backToTop) {
        backToTop.hidden = scrollTop < 560;
      }
      if (header) {
        header.classList.toggle('is-scrolled', scrollTop > 12);
      }
    }

    function requestScrollUpdate() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateScrollUI);
    }

    window.addEventListener('scroll', requestScrollUpdate, { passive: true });
    window.addEventListener('resize', requestScrollUpdate, { passive: true });
    updateScrollUI();

    if (backToTop) {
      backToTop.addEventListener('click', function () {
        window.scrollTo({
          top: 0,
          behavior: prefersReducedMotion() ? 'auto' : 'smooth'
        });
      });
    }

    /* Atalhos: setas trocam de capítulo; Esc fecha o índice. */
    function isTypingTarget(target) {
      if (!target) return false;
      const tag = target.tagName ? target.tagName.toLowerCase() : '';
      return (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target.isContentEditable
      );
    }

    document.addEventListener('keydown', function (event) {
      if (event.defaultPrevented) return;

      if (event.key === 'Escape' && drawerOpen) {
        event.preventDefault();
        closeDrawer();
        return;
      }

      if (drawerOpen) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTypingTarget(event.target)) return;
      if (!sheet) return;

      if (event.key === 'ArrowLeft') {
        const prev = sheet.dataset.prevUrl;
        if (prev) {
          event.preventDefault();
          window.location.href = prev;
        }
      } else if (event.key === 'ArrowRight') {
        const next = sheet.dataset.nextUrl;
        if (next) {
          event.preventDefault();
          window.location.href = next;
        }
      }
    });

    // Se a página voltar do cache do navegador, garante que a gaveta está fechada.
    window.addEventListener('pageshow', function () {
      closeDrawer(false);
      updateScrollUI();
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  function init() {
    if (document.body && document.body.dataset.page === 'book') {
      initReader();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.BiblioNav = {
    SwipeNav: SwipeNav,
    prefersReducedMotion: prefersReducedMotion,
    initReader: initReader
  };
})();
