// navigation-module.js — общая инициализация навигации и служебные функции
// Подключается на всех страницах сайта.
// Нужна потому, что скрипты внутри navigation-module.html, вставленного через
// insertAdjacentHTML, браузер не выполняет.

(function () {
    'use strict';

    // ============================================================
    // ДАТА ОБНОВЛЕНИЯ ДАННЫХ
    // Используется на главной и в предложке; на страницах каталогов
    // дата берётся из поля "updated" соответствующего JSON.
    // Не забудьте обновить её вместе с JSON-файлами.
    // ============================================================

    var DATA_UPDATED = '2026-12-29';

    function formatRuDate(value) {
        if (!value) return '';

        var date;
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
            // ISO-дата: создаём локальную дату, чтобы не было сдвига часового пояса
            date = new Date(value + 'T00:00:00');
        } else {
            date = new Date(value);
        }

        if (isNaN(date.getTime())) return String(value);

        return date.toLocaleDateString('ru-RU', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        });
    }

    function setDataUpdatedDate(value) {
        var el = document.getElementById('currentDate');
        if (el) {
            el.textContent = formatRuDate(value || DATA_UPDATED);
        }
    }

    // ============================================================
    // ИНИЦИАЛИЗАЦИЯ НАВИГАЦИИ
    // Вызывается после вставки navigation-module.html в DOM.
    // ============================================================

    var navigationListenersBound = false;

    function initNavigation() {
        // === ПОДСВЕТКА АКТИВНОЙ СТРАНИЦЫ ===
        var currentPage = window.location.pathname.split('/').pop() || 'index.html';
        if (currentPage.includes('?')) currentPage = currentPage.split('?')[0];
        if (currentPage.includes('#')) currentPage = currentPage.split('#')[0];

        var navItems = document.querySelectorAll('.nav-menu-item');
        for (var i = 0; i < navItems.length; i++) {
            var href = navItems[i].getAttribute('href');
            if (href === currentPage) {
                navItems[i].classList.add('active');
            }
        }

        if (navigationListenersBound) return;
        navigationListenersBound = true;

        // === МОДАЛКА ДОНАТА: ЗАКРЫТИЕ ПО КЛИКУ НА ФОН ===
        var modal = document.querySelector('.donate-modal');
        if (modal) {
            modal.addEventListener('click', function (e) {
                if (e.target === modal) {
                    var toggle = document.getElementById('donateToggle');
                    if (toggle) toggle.checked = false;
                }
            });
        }

        // === ЗАКРЫТИЕ ДОНАТА ПО ESC ===
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                var toggle = document.getElementById('donateToggle');
                if (toggle) toggle.checked = false;
            }
        });
    }

    window.initNavigation = initNavigation;
    window.formatRuDate = formatRuDate;
    window.setDataUpdatedDate = setDataUpdatedDate;
    window.RECONHUB_DATA_UPDATED = DATA_UPDATED;
})();
