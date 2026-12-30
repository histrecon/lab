// catalog-module.js - Единый модуль для страниц каталога
// Версия 4.0 — компактные карточки, всплывающее окно, порционная отрисовка,
//              делегирование событий, оптимизация карты, ленивые справки

(function() {
    'use strict';

    // ============================================================
    // КОНФИГУРАЦИЯ
    // ============================================================

    const CONFIG = {
        types: {
            clubs: {
                dataFile: 'clubs.json',
                containerId: 'clubsContainer',
                statsId: 'stats',
                totalId: 'totalClubs',
                cardClass: 'club-card',
                dataKey: 'clubs',
                itemForms: ['клуб', 'клуба', 'клубов'],
                itemName: 'клубов',
                itemPrefix: 'club',
                emptyMessage: 'Клубы не найдены'
            },
            festivals: {
                dataFile: 'festivals.json',
                containerId: 'festivalsContainer',
                statsId: 'stats',
                totalId: 'totalFestivals',
                cardClass: 'festival-card',
                dataKey: 'festivals',
                itemForms: ['мероприятие', 'мероприятия', 'мероприятий'],
                itemName: 'мероприятий',
                itemPrefix: 'festival',
                emptyMessage: 'Мероприятия не найдены'
            },
            shops: {
                dataFile: 'shops.json',
                containerId: 'shopsContainer',
                statsId: 'stats',
                totalId: 'totalShops',
                cardClass: 'shop-card',
                dataKey: 'shops',
                itemForms: ['магазин', 'магазина', 'магазинов'],
                itemName: 'магазинов',
                itemPrefix: 'shop',
                emptyMessage: 'Магазины не найдены'
            }
        },
        map: {
            defaultCenter: [55.7558, 37.6176],
            defaultZoom: 4,
            cityZoom: 12
        },
        list: {
            pageSize: 40
        },
        // Справки грузятся только по клику на свою кнопку
        helpModals: {
            tagsInfoButton: { src: 'tags-info.js', api: 'tagsModal' },
            specInfoButton: { src: 'specialization-info.js', api: 'specModal' }
        }
    };

    // ============================================================
    // ХРОНОЛОГИЧЕСКАЯ СОРТИРОВКА ЭПОХ
    // ============================================================

    function sortErasChronologically(erasSet) {
        const centuriesOrder = [
            'XV в. до н.э.', 'XIV в. до н.э.', 'XIII в. до н.э.', 'VI в. до н.э.', 'V в. до н.э.', 'IV в. до н.э.', 'III в. до н.э.',
            'II в. до н.э.', 'I в. до н.э.',
            'I в.', 'II в.', 'III в.', 'IV в.', 'V в.', 'VI в.', 'VII в.',
            'VIII в.', 'IX в.', 'X в.', 'XI в.', 'XII в.', 'XIII в.', 'XIV в.',
            'XV в.', 'XVI в.', 'XVII в.', 'XVIII в.', 'XIX в.', 'XX в.', 'XXI в.'
        ];

        const periodsOrder = [
            'Древний Египет', 'Хеттское царство', 'Древняя Греция', 'Древний Рим', 'Античность',
            'Великое Переселение народов', 'Средневековье', 'Новое время', 'Эпоха Петра I',
            'Наполеоника', 'ACW', 'ПМВ', 'Гражданская война', 'ВОВ', 'Афганская война',
            'Япония', 'Монголы', 'СМБ', 'БИФ', 'ИСБ', 'СБ', 'HEMA', 'Ролевка', 'Мультивек'
        ];

        const fullOrder = [...centuriesOrder, ...periodsOrder];

        return Array.from(erasSet).sort((a, b) => {
            const indexA = fullOrder.indexOf(a);
            const indexB = fullOrder.indexOf(b);

            if (indexA !== -1 && indexB !== -1) return indexA - indexB;
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;

            return a.localeCompare(b);
        });
    }

    // ============================================================
    // ВЗАИМОЗАМЕНЯЕМОСТЬ ТЕГОВ (Античность <-> Греция/Рим)
    // ============================================================

    function matchesEraWithSubstitution(itemEras, selectedEra) {
        if (!itemEras) return false;
        if (selectedEra === '') return true;

        // Прямое совпадение
        if (itemEras.includes(selectedEra)) return true;

        // Логика взаимозаменяемости
        const lowerSelected = selectedEra.toLowerCase();
        const lowerEras = itemEras.map(e => e.toLowerCase());

        // Если выбрана Античность -> ищем Рим или Грецию
        if (lowerSelected === 'античность') {
            return lowerEras.includes('древний рим') || lowerEras.includes('древняя греция');
        }

        // Если выбрана Греция или Рим -> ищем Античность
        if (lowerSelected === 'древняя греция' || lowerSelected === 'древний рим') {
            return lowerEras.includes('античность');
        }

        return false;
    }

    // ============================================================
    // СОСТОЯНИЕ
    // ============================================================

    const state = {
        type: null,
        config: null,
        allItems: [],
        filteredItems: [],
        itemsById: new Map(),
        countries: new Set(),
        regions: new Set(),
        cities: new Set(),
        eras: new Set(),
        specializations: new Set(),
        map: null,
        cityMarkers: {},
        markersKey: '',
        // порционная отрисовка
        renderedCount: 0,
        loadMore: null,
        // модальное окно карточки
        modalEl: null,
        modalItemId: null,
        lastFocused: null,
        // лайтбокс
        lightboxEl: null,
        lightboxReturnFocus: null,
        // загруженные скрипты справок
        scripts: {}
    };

    // ============================================================
    // ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
    // ============================================================

    const PLACEHOLDER_GLYPH = 'Ⱑ';
    const CLOSE_ICON_SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
        'stroke-width="2.5" stroke-linecap="round" aria-hidden="true">' +
        '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

    function esc(value) {
        if (value === null || value === undefined) return '';
        return String(value).replace(/[&<>"']/g, function(ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    // Разрешаем http(s), относительные пути и data:image; всё опасное отбрасываем
    function safeUrl(url) {
        if (!url) return '';
        const u = String(url).trim();
        if (!u) return '';
        if (/^(javascript|vbscript):/i.test(u)) return '';
        if (/^data:/i.test(u) && !/^data:image\//i.test(u)) return '';
        return u;
    }

    // Склонение: 1 клуб / 2 клуба / 5 клубов
    function plural(n, forms) {
        const n10 = n % 10;
        const n100 = n % 100;
        if (n10 === 1 && n100 !== 11) return forms[0];
        if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
        return forms[2];
    }

    // «в 1 городе» / «в 5 городах»
    function countIn(n, one, many) {
        const n10 = n % 10;
        const n100 = n % 100;
        return n + ' ' + ((n10 === 1 && n100 !== 11) ? one : many);
    }

    function getCatalogType() {
        const path = window.location.pathname.split('/').pop() || '';
        if (path.includes('clubs')) return 'clubs';
        if (path.includes('festivals')) return 'festivals';
        if (path.includes('shops')) return 'shops';
        return null;
    }

    function getConfig() {
        const type = getCatalogType();
        if (!type || !CONFIG.types[type]) {
            console.error('Неизвестный тип каталога:', type);
            return null;
        }
        return CONFIG.types[type];
    }

    function hasCityCoordinates() {
        return typeof cityCoordinates !== 'undefined';
    }

    function getCityCoordinates(city) {
        if (hasCityCoordinates() && cityCoordinates[city]) {
            return cityCoordinates[city];
        }
        return null;
    }

    function getItemRegion(city) {
        if (typeof cityRegions !== 'undefined' && cityRegions[city]) {
            return cityRegions[city];
        }
        return 'Не указан';
    }

    window.setCurrentDate = function(updatedDate) {
        if (typeof window.setDataUpdatedDate === 'function') {
            window.setDataUpdatedDate(updatedDate);
        }
    };

    function getSearchTerm() {
        const input = document.getElementById('searchInput');
        return input ? input.value.toLowerCase().trim() : '';
    }

    function isSearchInDescriptionEnabled() {
        const checkbox = document.getElementById('searchInDescription');
        return checkbox ? checkbox.checked : true;
    }

    function getFilterValue(id) {
        const el = document.getElementById(id);
        return el ? el.value : '';
    }

    // Специализации хранятся в данных в нижнем регистре — для показа
    // делаем каждую часть списка с заглавной буквы.
    function formatSpecTokens(spec) {
        if (!spec) return [];
        return String(spec).split(',')
            .map(part => part.trim())
            .filter(part => part !== '')
            .map(part => part.charAt(0).toUpperCase() + part.slice(1));
    }

    function formatSpecialization(spec) {
        return formatSpecTokens(spec).join(', ');
    }

    // ============================================================
    // КАРТИНКИ ЭЛЕМЕНТА
    //   Клубы:       знамя (banner) + щит (shield) — в карточке одна, в окне обе
    //   Мероприятия и магазины: одна аватарка (avatar)
    //   Старое поле emblem поддерживается как запасное
    // ============================================================

    function getItemImages(item) {
        const banner = safeUrl(item.banner) || safeUrl(item.emblem);
        const shield = safeUrl(item.shield);
        const avatar = safeUrl(item.avatar) || safeUrl(item.emblem);

        if (state.type === 'clubs') {
            return {
                banner: banner,
                shield: shield,
                // в карточке показываем знамя, если его нет — щит
                card: banner || shield,
                cardLabel: banner ? 'Знамя' : (shield ? 'Щит' : '')
            };
        }

        return {
            banner: '',
            shield: '',
            card: avatar,
            cardLabel: avatar ? 'Аватарка' : ''
        };
    }

    // ============================================================
    // АВАТАР В КАРТОЧКЕ: знамя -> щит -> серый круг с Ⱑ
    // ============================================================

    function renderAvatar(item, size) {
        const img = getItemImages(item);

        if (img.card) {
            const label = img.cardLabel + ': ' + item.name;
            return '<img class="avatar-img" src="' + esc(img.card) + '" alt="' + esc(label) + '"' +
                ' width="' + size + '" height="' + size + '" loading="lazy" decoding="async">';
        }
        return '<span class="avatar-placeholder" aria-hidden="true">' + PLACEHOLDER_GLYPH + '</span>';
    }

    // ============================================================
    // СОЗДАНИЕ КАРТОЧКИ (компактная, строкой HTML)
    // ============================================================

    function renderFooterLinks(item) {
        let html = '';

        const vk = safeUrl(item.vk);
        if (vk) {
            html += '<a class="card-link card-link--vk" href="' + esc(vk) + '" target="_blank" rel="noopener noreferrer">' +
                '<span>VK</span><span aria-hidden="true">→</span></a>';
        }

        const site = safeUrl(item.website);
        if (site) {
            html += '<a class="card-link card-link--site" href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">' +
                '<span aria-hidden="true">🌐</span><span>Сайт</span></a>';
        }

        return html;
    }

    function renderEraTags(eras) {
        const list = (eras || []).filter(e => e && String(e).trim() !== '');
        if (!list.length) return '';
        return list.map(e => '<span class="era-tag">' + esc(e) + '</span>').join('');
    }

    function renderSpecTags(spec, limit) {
        const tokens = formatSpecTokens(spec);
        if (!tokens.length) return '';

        const shown = limit ? tokens.slice(0, limit) : tokens;
        let html = shown.map(t => '<span class="spec-tag">' + esc(t) + '</span>').join('');

        if (limit && tokens.length > shown.length) {
            html += '<span class="spec-more">+' + (tokens.length - shown.length) + ' ещё</span>';
        }
        return html;
    }

    function renderCardHtml(item) {
        const config = state.config;
        const name = esc(item.name);
        const city = esc(item.city);
        const country = esc(item.country);
        const id = esc(item.id);

        let tags = renderEraTags(item.eras);
        if (state.type === 'shops' && item.specialization) {
            tags += renderSpecTags(item.specialization, 3);
        }

        return '<article class="' + config.cardClass + ' compact-card" data-id="' + id + '">' +
            '<div class="card-top">' +
                '<div class="card-avatar">' + renderAvatar(item, 64) + '</div>' +
                '<div class="card-titles">' +
                    '<h3 class="card-name">' +
                        '<button type="button" class="card-open-btn" data-action="open" aria-label="Подробнее: ' + name + '">' + name + '</button>' +
                    '</h3>' +
                    '<button type="button" class="card-location" data-action="city" data-city="' + city + '">' +
                        '<span aria-hidden="true">📍</span><span>' + city + ', ' + country + '</span>' +
                    '</button>' +
                '</div>' +
            '</div>' +
            (tags ? '<div class="card-tags">' + tags + '</div>' : '') +
            '<div class="card-foot">' +
                '<div class="card-links">' + renderFooterLinks(item) + '</div>' +
                '<div class="card-id">ID: ' + id + '</div>' +
            '</div>' +
        '</article>';
    }

    // ============================================================
    // ПОРЦИОННАЯ ОТРИСОВКА СПИСКА
    // ============================================================

    function renderList(reset) {
        const config = state.config;
        const container = document.getElementById(config.containerId);
        if (!container) return;

        if (reset) {
            state.renderedCount = 0;
            container.innerHTML = '';
        }

        const total = state.filteredItems.length;

        if (total === 0) {
            container.innerHTML = '<div class="no-results">' +
                '<h3>' + esc(config.emptyMessage) + '</h3>' +
                '<p>Попробуйте изменить параметры поиска или фильтры</p>' +
                '</div>';
            updateLoadMore();
            return;
        }

        const start = state.renderedCount;
        const end = Math.min(start + CONFIG.list.pageSize, total);
        if (start >= total) {
            updateLoadMore();
            return;
        }

        // Одна вставка строкой на всю порцию — быстрее, чем создавать узлы по одному
        let html = '';
        for (let i = start; i < end; i++) {
            html += renderCardHtml(state.filteredItems[i]);
        }
        container.insertAdjacentHTML('beforeend', html);
        state.renderedCount = end;

        updateLoadMore();
    }

    function initLoadMore() {
        const container = document.getElementById(state.config.containerId);
        if (!container || state.loadMore) return;

        const wrap = document.createElement('div');
        wrap.className = 'load-more-wrap';
        wrap.innerHTML =
            '<button type="button" class="load-more-btn" data-action="load-more">Показать ещё</button>' +
            '<div class="load-sentinel" aria-hidden="true"></div>';

        container.insertAdjacentElement('afterend', wrap);

        const btn = wrap.querySelector('.load-more-btn');
        btn.addEventListener('click', function() {
            renderList(false);
        });

        state.loadMore = {
            wrap: wrap,
            btn: btn,
            sentinel: wrap.querySelector('.load-sentinel'),
            observer: null
        };

        if ('IntersectionObserver' in window) {
            state.loadMore.observer = new IntersectionObserver(function(entries) {
                if (entries.some(e => e.isIntersecting)) {
                    renderList(false);
                }
            }, { rootMargin: '600px 0px' });
        }
    }

    function updateLoadMore() {
        const lm = state.loadMore;
        if (!lm) return;

        const remaining = state.filteredItems.length - state.renderedCount;

        if (remaining <= 0) {
            lm.wrap.hidden = true;
            if (lm.observer) lm.observer.unobserve(lm.sentinel);
            return;
        }

        lm.wrap.hidden = false;
        lm.btn.textContent = 'Показать ещё ' + Math.min(CONFIG.list.pageSize, remaining);

        if (lm.observer) {
            // перезапуск наблюдения, чтобы подхватить видимую позицию
            lm.observer.unobserve(lm.sentinel);
            lm.observer.observe(lm.sentinel);
        }
    }

    // Один обработчик клика на весь список (делегирование событий)
    function bindListEvents() {
        const container = document.getElementById(state.config.containerId);
        if (!container) return;

        container.addEventListener('click', function(e) {
            // Ссылки VK/Сайт работают как обычно
            if (e.target.closest('a')) return;

            const cityBtn = e.target.closest('[data-action="city"]');
            if (cityBtn) {
                window.selectCity(cityBtn.dataset.city);
                return;
            }

            const card = e.target.closest('[data-id]');
            if (card) {
                openItemModal(card.dataset.id);
            }
        });
    }

    // ============================================================
    // МОДАЛЬНОЕ ОКНО КАРТОЧКИ
    // ============================================================

    function renderModalFigure(label, src, name) {
        const alt = label + ': ' + name;
        return '<figure class="item-modal-figure">' +
            '<button type="button" class="item-modal-imgbtn" data-lightbox-src="' + esc(src) + '"' +
                ' data-lightbox-alt="' + esc(alt) + '" aria-label="Открыть изображение крупно">' +
                '<img class="item-modal-img" src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async">' +
            '</button>' +
            '<figcaption>' + esc(label) + '</figcaption>' +
        '</figure>';
    }

    function renderEmptyFigure(caption) {
        return '<figure class="item-modal-figure item-modal-figure--empty">' +
            '<span class="avatar-placeholder avatar-placeholder--lg" aria-hidden="true">' + PLACEHOLDER_GLYPH + '</span>' +
            '<figcaption>' + esc(caption) + '</figcaption>' +
        '</figure>';
    }

    // Картинки в окне: у клубов знамя и щит, у мероприятий и магазинов — одна аватарка
    function renderModalImages(item) {
        const img = getItemImages(item);

        if (state.type === 'clubs') {
            let figures = '';
            if (img.banner) figures += renderModalFigure('Знамя', img.banner, item.name);
            if (img.shield) figures += renderModalFigure('Щит', img.shield, item.name);
            return figures || renderEmptyFigure('Знамя и щит пока не добавлены');
        }

        return img.card
            ? renderModalFigure('Аватарка', img.card, item.name)
            : renderEmptyFigure('Аватарка пока не добавлена');
    }

    function renderModalContent(item) {
        const figures = renderModalImages(item);

        const erasHtml = renderEraTags(item.eras) || '<span class="item-modal-muted">Не указано</span>';

        let specSection = '';
        if (item.specialization) {
            const specHtml = renderSpecTags(item.specialization);
            if (specHtml) {
                specSection = '<section class="item-modal-section">' +
                    '<div class="item-modal-label">🛠️ Специализация</div>' +
                    '<div class="card-tags">' + specHtml + '</div>' +
                '</section>';
            }
        }

        const description = (item.description && String(item.description).trim())
            ? item.description
            : 'Описание отсутствует';

        return '<div class="item-modal-images">' + figures + '</div>' +
            '<h2 class="item-modal-title" id="itemModalTitle">' + esc(item.name) + '</h2>' +
            '<div class="item-modal-location">' +
                '📍 ' + esc(item.city) + ', ' + esc(item.country) + ' · ' + esc(getItemRegion(item.city)) +
            '</div>' +
            '<section class="item-modal-section">' +
                '<div class="item-modal-label">🏰 Исторические эпохи</div>' +
                '<div class="card-tags">' + erasHtml + '</div>' +
            '</section>' +
            specSection +
            '<section class="item-modal-section">' +
                '<div class="item-modal-label">📝 Описание</div>' +
                '<div class="item-modal-desc">' + esc(description) + '</div>' +
            '</section>' +
            '<div class="item-modal-footer">' +
                '<div class="card-links">' + renderFooterLinks(item) + '</div>' +
                '<button type="button" class="item-modal-mapbtn" data-action="show-city" data-city="' + esc(item.city) + '">' +
                    '🗺️ Показать на карте' +
                '</button>' +
                '<div class="item-modal-id">ID: ' + esc(item.id) + '</div>' +
            '</div>';
    }

    function ensureItemModal() {
        if (state.modalEl) return state.modalEl;

        const overlay = document.createElement('div');
        overlay.className = 'item-modal-overlay';
        overlay.id = 'itemModal';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'itemModalTitle');
        overlay.innerHTML =
            '<div class="item-modal-content">' +
                '<button type="button" class="item-modal-close" data-action="close-item" aria-label="Закрыть">' +
                    CLOSE_ICON_SVG +
                '</button>' +
                '<div class="item-modal-body" id="itemModalBody"></div>' +
            '</div>';

        overlay.addEventListener('click', function(e) {
            if (e.target === overlay) {
                closeItemModal();
                return;
            }
            if (e.target.closest('[data-action="close-item"]')) {
                closeItemModal();
                return;
            }
            const imgBtn = e.target.closest('[data-lightbox-src]');
            if (imgBtn) {
                openLightbox(imgBtn.dataset.lightboxSrc, imgBtn.dataset.lightboxAlt || '');
                return;
            }
            const cityBtn = e.target.closest('[data-action="show-city"]');
            if (cityBtn) {
                const city = cityBtn.dataset.city;
                closeItemModal();
                window.selectCity(city);
            }
        });

        document.body.appendChild(overlay);
        state.modalEl = overlay;
        return overlay;
    }

    function itemHash(itemId) {
        return '#' + state.config.itemPrefix + '-' + itemId;
    }

    function parseItemHash() {
        const match = window.location.hash.match(/^#([a-z]+)-(\d+)$/i);
        if (!match) return null;
        if (!state.config || match[1].toLowerCase() !== state.config.itemPrefix) return null;
        return match[2];
    }

    function openItemModal(itemId, options) {
        options = options || {};
        const item = state.itemsById.get(String(itemId));
        if (!item) return;

        const modal = ensureItemModal();
        modal.querySelector('#itemModalBody').innerHTML = renderModalContent(item);

        state.modalItemId = item.id;
        if (!modal.classList.contains('active')) {
            state.lastFocused = document.activeElement;
        }
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';

        const hash = itemHash(item.id);
        if (options.updateHash !== false && window.location.hash !== hash) {
            try {
                window.history.pushState({ itemModal: item.id }, '', hash);
            } catch (e) { /* file:// в некоторых браузерах запрещает pushState */ }
        }

        const closeBtn = modal.querySelector('.item-modal-close');
        if (closeBtn) closeBtn.focus();
    }

    function closeItemModal(fromHistory) {
        const modal = state.modalEl;
        if (!modal || !modal.classList.contains('active')) return;

        modal.classList.remove('active');
        state.modalItemId = null;

        if (state.lightboxEl) {
            state.lightboxEl.classList.remove('active');
        }
        document.body.style.overflow = '';

        if (!fromHistory) {
            if (window.history.state && window.history.state.itemModal) {
                window.history.back();
            } else if (window.location.hash) {
                try {
                    window.history.replaceState(null, '', window.location.pathname + window.location.search);
                } catch (e) { /* игнорируем */ }
            }
        }

        if (state.lastFocused && document.contains(state.lastFocused)) {
            state.lastFocused.focus();
        }
        state.lastFocused = null;
    }

    function syncFromLocation() {
        if (!state.config) return;
        const id = parseItemHash();
        if (id) {
            openItemModal(id, { updateHash: false });
        } else if (state.modalEl && state.modalEl.classList.contains('active')) {
            closeItemModal(true);
        }
    }

    // ============================================================
    // ЛАЙТБОКС (просмотр герба/щита крупно)
    // ============================================================

    function ensureLightbox() {
        if (state.lightboxEl) return state.lightboxEl;

        const el = document.createElement('div');
        el.className = 'lightbox';
        el.id = 'imgLightbox';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-label', 'Просмотр изображения');
        el.innerHTML =
            '<button type="button" class="lightbox-close" aria-label="Закрыть">' + CLOSE_ICON_SVG + '</button>' +
            '<img class="lightbox-img" src="" alt="">';

        el.addEventListener('click', function() {
            closeLightbox();
        });

        document.body.appendChild(el);
        state.lightboxEl = el;
        return el;
    }

    function openLightbox(src, alt) {
        const el = ensureLightbox();
        const img = el.querySelector('.lightbox-img');
        img.src = src;
        img.alt = alt || '';
        state.lightboxReturnFocus = document.activeElement;
        el.classList.add('active');
        document.body.style.overflow = 'hidden';
        const closeBtn = el.querySelector('.lightbox-close');
        if (closeBtn) closeBtn.focus();
    }

    function closeLightbox() {
        const el = state.lightboxEl;
        if (!el || !el.classList.contains('active')) return;

        el.classList.remove('active');

        // если окно клуба ещё открыто — прокрутку не возвращаем
        if (!state.modalEl || !state.modalEl.classList.contains('active')) {
            document.body.style.overflow = '';
        }
        if (state.lightboxReturnFocus && document.contains(state.lightboxReturnFocus)) {
            state.lightboxReturnFocus.focus();
        }
        state.lightboxReturnFocus = null;
    }

    // Один обработчик клавиш на всю страницу
    function initGlobalKeys() {
        document.addEventListener('keydown', function(e) {
            if (e.key !== 'Escape') return;

            if (state.lightboxEl && state.lightboxEl.classList.contains('active')) {
                closeLightbox();
                return;
            }
            if (state.modalEl && state.modalEl.classList.contains('active')) {
                closeItemModal();
            }
        });
    }

    // ============================================================
    // СТАТИСТИКА
    // ============================================================

    function updateStats() {
        const config = state.config;
        const statsElement = document.getElementById(config.statsId);
        const totalElement = document.getElementById(config.totalId);

        if (totalElement) {
            totalElement.textContent = state.allItems.length;
        }

        if (!statsElement) return;

        const total = state.allItems.length;
        const found = state.filteredItems.length;

        if (found === total) {
            statsElement.innerHTML = 'Показаны все <strong>' + total + '</strong> ' + plural(total, config.itemForms);
        } else {
            const uniqueCities = new Set(state.filteredItems.map(item => item.city)).size;
            const uniqueRegions = new Set(state.filteredItems.map(item => getItemRegion(item.city))).size;

            let extraInfo = '<small>в ' + countIn(uniqueCities, 'городе', 'городах') +
                ', ' + countIn(uniqueRegions, 'регионе', 'регионах');

            if (state.type === 'shops') {
                const specs = new Set();
                state.filteredItems.forEach(item => {
                    if (item.specialization) {
                        item.specialization.split(',').forEach(s => {
                            s = s.trim();
                            if (s) specs.add(s.toLowerCase());
                        });
                    }
                });
                extraInfo += ', ' + specs.size + ' ' + plural(specs.size, ['специализация', 'специализации', 'специализаций']);
            }
            extraInfo += '</small>';

            statsElement.innerHTML = 'Найдено <strong>' + found + '</strong> ' + plural(found, config.itemForms) +
                ' из <strong>' + total + '</strong><br>' + extraInfo;
        }
    }

    // ============================================================
    // ФИЛЬТРЫ
    // ============================================================

    function initFilters() {
        const countryFilter = document.getElementById('countryFilter');
        const regionFilter = document.getElementById('regionFilter');
        const cityFilter = document.getElementById('cityFilter');
        const eraFilter = document.getElementById('eraFilter');
        const resetButton = document.getElementById('resetButton');

        const sortAndAppend = (set, element) => {
            if (!element) return;
            while (element.options.length > 1) element.remove(1);
            Array.from(set).sort().forEach(value => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = value;
                element.appendChild(option);
            });
        };

        sortAndAppend(state.countries, countryFilter);
        updateRegionFilterByCountry();
        updateCityFilterByRegion();

        if (eraFilter) {
            while (eraFilter.options.length > 1) eraFilter.remove(1);
            const sortedEras = sortErasChronologically(state.eras);
            sortedEras.forEach(value => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = value;
                eraFilter.appendChild(option);
            });
        }

        if (state.type === 'shops') {
            const specFilter = document.getElementById('specializationFilter');
            if (specFilter) {
                while (specFilter.options.length > 1) specFilter.remove(1);
                Array.from(state.specializations).sort().forEach(spec => {
                    const option = document.createElement('option');
                    option.value = spec;
                    option.textContent = formatSpecialization(spec);
                    specFilter.appendChild(option);
                });
            }
        }

        const searchInput = document.getElementById('searchInput');
        if (searchInput) {
            let timeout;
            searchInput.addEventListener('input', function() {
                clearTimeout(timeout);
                timeout = setTimeout(applyFilters, 300);
            });
        }

        const descCheckbox = document.getElementById('searchInDescription');
        if (descCheckbox) {
            descCheckbox.addEventListener('change', function() {
                if (getSearchTerm() !== '') {
                    applyFilters();
                }
            });
        }

        countryFilter?.addEventListener('change', function() {
            updateRegionFilterByCountry();
            updateCityFilterByRegion();
            applyFilters();
            if (state.map) {
                const selectedRegion = getFilterValue('regionFilter');
                const selectedCountry = this.value;
                if (selectedRegion) {
                    centerMapOnRegion(selectedRegion);
                } else if (selectedCountry) {
                    centerMapOnCountry(selectedCountry);
                } else {
                    state.map.setView(CONFIG.map.defaultCenter, CONFIG.map.defaultZoom);
                }
            }
        });

        regionFilter?.addEventListener('change', function() {
            updateCityFilterByRegion();
            applyFilters();

            const selectedRegion = this.value;
            const selectedCountry = getFilterValue('countryFilter');
            if (selectedRegion && state.map) {
                centerMapOnRegion(selectedRegion);
            } else if (selectedCountry && state.map) {
                centerMapOnCountry(selectedCountry);
            } else if (state.map) {
                state.map.setView(CONFIG.map.defaultCenter, CONFIG.map.defaultZoom);
            }
        });

        cityFilter?.addEventListener('change', function() {
            applyFilters();
            const selectedCity = this.value;
            if (selectedCity && state.map) {
                centerMapOnCity(selectedCity);
            }
        });

        eraFilter?.addEventListener('change', applyFilters);

        const specFilter = document.getElementById('specializationFilter');
        if (specFilter) specFilter.addEventListener('change', applyFilters);

        resetButton?.addEventListener('click', resetFilters);
    }

    // Список регионов зависит от выбранной страны
    function updateRegionFilterByCountry() {
        const regionFilter = document.getElementById('regionFilter');
        if (!regionFilter) return;

        const selectedCountry = getFilterValue('countryFilter');
        const currentRegion = regionFilter.value;

        while (regionFilter.options.length > 1) regionFilter.remove(1);

        const regionsToShow = new Set();
        state.allItems.forEach(item => {
            if (selectedCountry === '' || item.country === selectedCountry) {
                regionsToShow.add(getItemRegion(item.city));
            }
        });

        Array.from(regionsToShow).sort().forEach(region => {
            const option = document.createElement('option');
            option.value = region;
            option.textContent = region;
            regionFilter.appendChild(option);
        });

        if (currentRegion && regionsToShow.has(currentRegion)) {
            regionFilter.value = currentRegion;
        } else {
            regionFilter.value = '';
        }
    }

    // Список городов зависит от выбранной страны и региона
    function updateCityFilterByRegion() {
        const selectedCountry = getFilterValue('countryFilter');
        const selectedRegion = getFilterValue('regionFilter');
        const cityFilter = document.getElementById('cityFilter');
        if (!cityFilter) return;

        const currentCity = cityFilter.value;

        while (cityFilter.options.length > 1) cityFilter.remove(1);

        const citiesToShow = new Set();
        state.allItems.forEach(item => {
            if (selectedCountry !== '' && item.country !== selectedCountry) return;
            if (selectedRegion !== '' && getItemRegion(item.city) !== selectedRegion) return;
            citiesToShow.add(item.city);
        });

        Array.from(citiesToShow).sort().forEach(city => {
            const option = document.createElement('option');
            option.value = city;
            option.textContent = city;
            cityFilter.appendChild(option);
        });

        if (currentCity && citiesToShow.has(currentCity)) {
            cityFilter.value = currentCity;
        } else {
            cityFilter.value = '';
        }
    }

    function applyFilters() {
        const searchTerm = getSearchTerm();
        const searchInDescription = isSearchInDescriptionEnabled();
        const selectedCountry = getFilterValue('countryFilter');
        const selectedRegion = getFilterValue('regionFilter');
        const selectedCity = getFilterValue('cityFilter');
        const selectedEra = getFilterValue('eraFilter');
        const selectedSpecialization = getFilterValue('specializationFilter');

        // 1. Отбираем подходящие элементы
        let filtered = state.allItems.filter(item => {
            // --- ПОИСК ---
            let matchesSearch = true;
            if (searchTerm !== '') {
                const itemRegion = getItemRegion(item.city);
                const baseMatch =
                    (item.name && item.name.toLowerCase().includes(searchTerm)) ||
                    (item.city && item.city.toLowerCase().includes(searchTerm)) ||
                    (itemRegion && itemRegion.toLowerCase().includes(searchTerm)) ||
                    (item.country && item.country.toLowerCase().includes(searchTerm)) ||
                    (item.specialization && item.specialization.toLowerCase().includes(searchTerm));

                const descriptionMatch = searchInDescription &&
                    item.description &&
                    item.description.toLowerCase().includes(searchTerm);

                matchesSearch = baseMatch || descriptionMatch;
            }

            // --- ФИЛЬТРЫ ---
            const matchesCountry = selectedCountry === '' || item.country === selectedCountry;
            const matchesCity = selectedCity === '' || item.city === selectedCity;
            const itemRegion = getItemRegion(item.city);
            const matchesRegion = selectedRegion === '' || itemRegion === selectedRegion;

            // --- ЭПОХИ ---
            let matchesEra = true;
            if (selectedEra !== '') {
                const itemEras = item.eras || [];
                const hasExactEra = matchesEraWithSubstitution(itemEras, selectedEra);
                const hasMultiEra = itemEras.some(era => era.toLowerCase().includes('мультивек'));

                // Список направлений (пишем так, как они выглядят на сайте, для удобства чтения)
                const strictEras = ['СМБ', 'БИФ', 'ИСБ', 'СБ', 'HEMA', 'Ролевка'];

                // Приводим всё к нижнему регистру при проверке, чтобы избежать ошибок с регистром
                const isStrictEra = strictEras.some(era => era.toLowerCase() === selectedEra.toLowerCase());

                if (isStrictEra) {
                    // Если выбрано строгое направление, Мультивек игнорируем
                    matchesEra = hasExactEra;
                } else {
                    // В остальных случаях Мультивек разрешен
                    matchesEra = hasExactEra || hasMultiEra;
                }
            }

            const matchesSpecialization = selectedSpecialization === '' ||
                (item.specialization && item.specialization.toLowerCase().includes(selectedSpecialization.toLowerCase()));

            return matchesSearch && matchesCountry && matchesRegion && matchesCity && matchesEra && matchesSpecialization;
        });

        // 2. Сортируем: сначала те, у кого есть точное совпадение эпохи (или взаимозаменяемое),
        //    потом те, у кого только Мультивек.
        if (selectedEra !== '') {
            filtered.sort((a, b) => {
                const aEras = a.eras || [];
                const bEras = b.eras || [];

                const aExact = matchesEraWithSubstitution(aEras, selectedEra);
                const bExact = matchesEraWithSubstitution(bEras, selectedEra);

                if (aExact && !bExact) return -1;
                if (!aExact && bExact) return 1;
                return 0;
            });
        }

        // 3. Сохраняем отфильтрованный массив
        state.filteredItems = filtered;

        // 4. Обновляем интерфейс
        renderList(true);
        updateStats();

        // 5. Обновляем маркеры на карте (перестраиваются, только если изменился набор)
        addCityMarkers(state.filteredItems);
    }

    function resetFilters() {
        document.getElementById('searchInput').value = '';
        document.getElementById('countryFilter').value = '';
        document.getElementById('regionFilter').value = '';
        document.getElementById('cityFilter').value = '';
        document.getElementById('eraFilter').value = '';
        const specFilter = document.getElementById('specializationFilter');
        if (specFilter) specFilter.value = '';

        const descCheckbox = document.getElementById('searchInDescription');
        if (descCheckbox) descCheckbox.checked = true;

        updateRegionFilterByCountry();
        updateCityFilterByRegion();
        applyFilters();

        if (state.map) {
            state.map.setView(CONFIG.map.defaultCenter, CONFIG.map.defaultZoom);
        }
    }

    // ============================================================
    // КАРТА
    // ============================================================

    function initMap() {
        if (typeof L === 'undefined') {
            console.warn('Leaflet не загружен');
            return;
        }

        const mapEl = document.getElementById('map');
        if (!mapEl) return;

        state.map = L.map('map').setView(CONFIG.map.defaultCenter, CONFIG.map.defaultZoom);
        state.map.attributionControl.remove();

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
        }).addTo(state.map);

        L.control.zoom({
            position: 'topright'
        }).addTo(state.map);
    }

    function buildCityPopupHtml(city, cityItems) {
        const config = state.config;

        const eras = new Set();
        cityItems.forEach(item => {
            if (item.eras) item.eras.forEach(era => { if (era) eras.add(era); });
        });
        const eraList = Array.from(eras).slice(0, 5).join(', ') + (eras.size > 5 ? '...' : '');

        const sampleItems = cityItems.slice(0, 3);
        let itemList = sampleItems.map(item =>
            '<div class="map-popup-item"><strong>' + esc(item.name) + '</strong>' +
            (item.specialization ? '<div><small>' + esc(formatSpecialization(item.specialization)) + '</small></div>' : '') +
            '</div>'
        ).join('');

        if (cityItems.length > 3) {
            const rest = cityItems.length - 3;
            itemList += '<div class="map-popup-more">... и ещё ' + rest + ' ' + plural(rest, config.itemForms) + '</div>';
        }

        return '<div class="map-popup">' +
            '<h3 class="map-popup-title">' + esc(city) + '</h3>' +
            '<div class="map-popup-region">' + esc(getItemRegion(city)) + '</div>' +
            '<p><strong>' + esc(config.itemName) + ' в городе:</strong> ' + cityItems.length + '</p>' +
            '<p><strong>Исторические эпохи:</strong> ' + esc(eraList) + '</p>' +
            (cityItems.length ? '<p><strong>Примеры:</strong></p>' + itemList : '') +
            '<button type="button" class="map-popup-btn" data-action="show-city" data-city="' + esc(city) + '">' +
                'Показать ' + plural(cityItems.length, config.itemForms) + ' (' + cityItems.length + ')' +
            '</button>' +
        '</div>';
    }

    function addCityMarkers(itemsToDisplay) {
        if (!state.map) return;

        const itemsByCity = {};
        itemsToDisplay.forEach(item => {
            if (!itemsByCity[item.city]) itemsByCity[item.city] = [];
            itemsByCity[item.city].push(item);
        });

        const cities = Object.keys(itemsByCity).sort();

        // Перестраиваем маркеры только если действительно изменился набор
        const key = cities.map(c => c + ':' + itemsByCity[c].length).join(';') +
            '|' + itemsToDisplay.map(i => i.id).join(',');
        if (key === state.markersKey) return;
        state.markersKey = key;

        Object.keys(state.cityMarkers).forEach(city => {
            const marker = state.cityMarkers[city];
            if (marker && state.map.hasLayer(marker)) {
                state.map.removeLayer(marker);
            }
        });
        state.cityMarkers = {};

        cities.forEach(city => {
            const cityCoord = getCityCoordinates(city);
            if (!cityCoord) return; // нет координат — маркер не ставим

            const cityItems = itemsByCity[city];
            const itemCount = cityItems.length;

            const flagIcon = L.divIcon({
                className: 'flag-marker-wrap',
                html: '<div class="flag-marker">' +
                    '<div class="flag-pole"></div>' +
                    '<div class="flag-body"><div class="flag-count">' + itemCount + '</div></div>' +
                '</div>',
                iconSize: [40, 50],
                iconAnchor: [20, 50],
                popupAnchor: [0, -50]
            });

            const marker = L.marker(cityCoord, { icon: flagIcon }).addTo(state.map);

            // Содержимое попапа собирается только в момент открытия
            marker.bindPopup(function() {
                return buildCityPopupHtml(city, cityItems);
            });

            marker.on('popupopen', function(e) {
                const popupEl = e.popup.getElement();
                if (!popupEl) return;
                const btn = popupEl.querySelector('[data-action="show-city"]');
                if (btn) {
                    btn.addEventListener('click', function() {
                        window.selectCity(btn.dataset.city);
                    });
                }
            });

            state.cityMarkers[city] = marker;
        });
    }

    function centerMapOnCity(city) {
        const cityCoord = getCityCoordinates(city);
        if (cityCoord && state.map) {
            state.map.setView(cityCoord, CONFIG.map.cityZoom);
            if (state.cityMarkers[city]) {
                setTimeout(() => {
                    state.cityMarkers[city].openPopup();
                }, 400);
            }
        }
    }

    function centerMapOnRegion(regionName) {
        if (!state.map || !regionName) return;

        const coords = [];
        state.allItems.forEach(item => {
            if (getItemRegion(item.city) === regionName) {
                const c = getCityCoordinates(item.city);
                if (c) coords.push(c);
            }
        });

        fitMapToCoords(coords);
    }

    function centerMapOnCountry(countryName) {
        if (!state.map || !countryName) return;

        const coords = [];
        state.allItems.forEach(item => {
            if (item.country === countryName) {
                const c = getCityCoordinates(item.city);
                if (c) coords.push(c);
            }
        });

        fitMapToCoords(coords);
    }

    function fitMapToCoords(coords) {
        if (!state.map || coords.length === 0) return;

        if (coords.length === 1) {
            state.map.setView(coords[0], CONFIG.map.cityZoom);
            return;
        }

        let sumLat = 0, sumLng = 0;
        let minLat = coords[0][0], maxLat = coords[0][0];
        let minLng = coords[0][1], maxLng = coords[0][1];

        coords.forEach(([lat, lng]) => {
            sumLat += lat;
            sumLng += lng;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
            if (lng < minLng) minLng = lng;
            if (lng > maxLng) maxLng = lng;
        });

        const center = [sumLat / coords.length, sumLng / coords.length];

        const latSpan = maxLat - minLat;
        const lngSpan = maxLng - minLng;
        const maxSpan = Math.max(latSpan, lngSpan);

        let zoom;
        if (maxSpan < 0.5)       zoom = 10;
        else if (maxSpan < 1.5)  zoom = 9;
        else if (maxSpan < 3)    zoom = 8;
        else if (maxSpan < 8)    zoom = 7;
        else if (maxSpan < 20)   zoom = 6;
        else                     zoom = 5;

        state.map.setView(center, zoom, { animate: true });
    }

    window.selectCity = function(city) {
        const cityFilter = document.getElementById('cityFilter');
        if (!cityFilter || !city) return;

        // Если города нет в текущем списке (включён фильтр страны/региона) —
        // сбрасываем страну и регион, чтобы фильтр по городу сработал
        const exists = Array.prototype.some.call(cityFilter.options, o => o.value === city);
        if (!exists) {
            const countryFilter = document.getElementById('countryFilter');
            const regionFilter = document.getElementById('regionFilter');
            if (countryFilter) countryFilter.value = '';
            if (regionFilter) regionFilter.value = '';
            updateRegionFilterByCountry();
            updateCityFilterByRegion();
        }

        cityFilter.value = city;
        applyFilters();
        centerMapOnCity(city);

        const mapEl = document.querySelector('.map-container');
        if (mapEl && mapEl.scrollIntoView) {
            mapEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    // ============================================================
    // ЛЕНИВАЯ ЗАГРУЗКА СПРАВОК (расшифровки эпох и специализаций)
    // ============================================================

    function loadScriptOnce(src) {
        if (state.scripts[src]) return state.scripts[src];

        state.scripts[src] = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('Не удалось загрузить ' + src));
            document.body.appendChild(script);
        });

        return state.scripts[src];
    }

    function initLazyHelpModals() {
        Object.keys(CONFIG.helpModals).forEach(btnId => {
            const btn = document.getElementById(btnId);
            if (!btn) return;

            const def = CONFIG.helpModals[btnId];

            const onFirstClick = function(e) {
                e.preventDefault();
                btn.removeEventListener('click', onFirstClick);

                loadScriptOnce(def.src).then(() => {
                    const api = window[def.api];
                    if (api && typeof api.open === 'function') {
                        api.open();
                    }
                }).catch(err => console.warn(err));
            };

            btn.addEventListener('click', onFirstClick);
        });
    }

    // ============================================================
    // НАВИГАЦИЯ
    // ============================================================

    function loadNavigationModule() {
        if (document.getElementById('mainNavigation')) {
            return Promise.resolve();
        }

        return fetch('navigation-module.html')
            .then(response => {
                if (!response.ok) throw new Error('Не удалось загрузить модуль навигации');
                return response.text();
            })
            .then(html => {
                document.body.insertAdjacentHTML('afterbegin', html);
                if (typeof window.initNavigation === 'function') {
                    window.initNavigation();
                }
            })
            .catch(error => {
                console.warn('Ошибка загрузки навигации:', error);
                createFallbackNavigation();
            });
    }

    function createFallbackNavigation() {
        if (document.getElementById('fallbackNav')) return;

        const fallbackNav = document.createElement('nav');
        fallbackNav.id = 'fallbackNav';
        fallbackNav.style.cssText = `
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: rgba(30, 20, 10, 0.95);
            border-bottom: 2px solid #d4a574;
            z-index: 999;
            padding: 8px 12px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            min-height: 50px;
        `;
        fallbackNav.innerHTML = `
            <a href="index.html" style="color: #e6a336; text-decoration: none; font-weight: bold; font-size: 0.95rem; padding: 4px 10px; border: 1px solid #d4a574; border-radius: 5px; background: rgba(139, 69, 19, 0.2);">
                🏠 РеконХаб
            </a>
            <div style="display: flex; gap: 5px; flex-wrap: wrap; align-items: center;">
                <a href="index.html" style="color: #f5ebd8; text-decoration: none; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 0.85rem;">Главная</a>
                <a href="clubs.html" style="color: #f5ebd8; text-decoration: none; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 0.85rem;">Клубы</a>
                <a href="festivals.html" style="color: #f5ebd8; text-decoration: none; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 0.85rem;">Мероприятия</a>
                <a href="shops.html" style="color: #f5ebd8; text-decoration: none; padding: 4px 10px; border-radius: 4px; font-weight: 600; font-size: 0.85rem;">Магазины</a>
                <a href="feedback.html" style="color: #333; text-decoration: none; padding: 4px 12px; background: linear-gradient(135deg, #e6a336, #d1891c); border-radius: 4px; font-weight: 700; font-size: 0.85rem; border: 1px solid #c17e1a;">💬 Обратная связь</a>
            </div>
        `;
        document.body.insertAdjacentElement('afterbegin', fallbackNav);
    }

    // ============================================================
    // ЗАГРУЗКА ДАННЫХ
    // ============================================================

    async function loadData() {
        const config = state.config;
        if (!config) return;

        try {
            const response = await fetch(config.dataFile);
            if (!response.ok) throw new Error(`HTTP error! Status: ${response.status}`);
            const data = await response.json();
            state.allItems = data[config.dataKey] || [];

            // Дата обновления базы берётся из JSON (поле "updated")
            if (typeof window.setCurrentDate === 'function') {
                window.setCurrentDate(data.updated);
            }

            state.countries = new Set();
            state.regions = new Set();
            state.cities = new Set();
            state.eras = new Set();
            state.specializations = new Set();
            state.itemsById = new Map();

            state.allItems.forEach(item => {
                state.itemsById.set(String(item.id), item);
                state.countries.add(item.country);
                state.cities.add(item.city);
                state.regions.add(getItemRegion(item.city));

                if (item.eras) {
                    item.eras.forEach(era => {
                        if (era && String(era).trim() !== '') {
                            state.eras.add(String(era).trim());
                        }
                    });
                }
                if (state.type === 'shops' && item.specialization) {
                    const specs = item.specialization.split(',').map(s => s.trim()).filter(s => s);
                    specs.forEach(spec => state.specializations.add(spec));
                }
            });

            initFilters();
            initMap();
            initLoadMore();
            bindListEvents();

            state.filteredItems = state.allItems.slice();
            renderList(true);
            updateStats();
            addCityMarkers(state.filteredItems);

            // Если в адресе уже есть #club-123 — открываем это окно
            syncFromLocation();

        } catch (error) {
            console.error('Ошибка загрузки данных:', error);
            const container = document.getElementById(state.config.containerId);
            if (container) {
                container.innerHTML = `
                    <div class="no-results">
                        <h3>Ошибка загрузки данных</h3>
                        <p>Не удалось загрузить данные. Проверьте наличие файла ${esc(state.config.dataFile)}</p>
                    </div>
                `;
            }
            if (state.loadMore) state.loadMore.wrap.hidden = true;
        }
    }

    // ============================================================
    // ИНИЦИАЛИЗАЦИЯ
    // ============================================================

    function init() {
        state.type = getCatalogType();
        state.config = getConfig();
        if (!state.type || !state.config) {
            console.warn('Не удалось определить тип каталога');
            return;
        }

        if (typeof window.setCurrentDate === 'function') {
            window.setCurrentDate();
        }

        initGlobalKeys();
        initLazyHelpModals();

        window.addEventListener('popstate', syncFromLocation);
        window.addEventListener('hashchange', syncFromLocation);

        // Меню и данные грузим параллельно, а не по очереди
        loadNavigationModule();
        loadData();
    }

    // ============================================================
    // ЗАПУСК
    // ============================================================

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    // ============================================================
    // ЭКСПОРТ
    // ============================================================

    window.loadNavigationModule = loadNavigationModule;
    window.catalogModule = {
        state: state,
        CONFIG: CONFIG,
        getCatalogType: getCatalogType,
        getConfig: getConfig,
        loadData: loadData,
        applyFilters: applyFilters,
        resetFilters: resetFilters,
        selectCity: window.selectCity,
        centerMapOnCity: centerMapOnCity,
        centerMapOnRegion: centerMapOnRegion,
        centerMapOnCountry: centerMapOnCountry,
        renderEraTags: renderEraTags,
        renderFooterLinks: renderFooterLinks,
        renderList: renderList,
        openItemModal: openItemModal,
        closeItemModal: closeItemModal,
        openLightbox: openLightbox,
        closeLightbox: closeLightbox,
        loadNavigationModule: loadNavigationModule,
        setCurrentDate: window.setCurrentDate,
        getItemRegion: getItemRegion,
        isSearchInDescriptionEnabled: isSearchInDescriptionEnabled
    };

})();
