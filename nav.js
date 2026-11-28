(function () {
    'use strict';

    var root = document.getElementById('nav-root');
    if (!root) return;

    var DATA_URL = './data/nav.json';
    var baseTitle = document.title;

    var homeView = null;
    var folderViews = Object.create(null);
    var folderLinks = Object.create(null);
    var folderTitles = Object.create(null);
    var usedIds = Object.create(null);

    function make(tag, className, text) {
        var el = document.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }

    function pad2(number) {
        return number < 10 ? '0' + number : String(number);
    }

    function focusWithoutJump(el) {
        if (!el) return;
        try { el.focus({ preventScroll: true }); }
        catch (e) { el.focus(); }
    }

    function safeId(value, fallback) {
        var id = String(value || '').trim();
        if (!/^[A-Za-z0-9_-]+$/.test(id)) id = fallback;

        var unique = id;
        var n = 2;
        while (usedIds[unique]) {
            unique = id + '-' + n;
            n += 1;
        }
        usedIds[unique] = true;
        return unique;
    }

    function createFolderIcon() {
        var mark = make('span', 'entry-mark');
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML =
            '<svg class="folder-icon" viewBox="0 0 20 16" fill="none" stroke="currentColor" ' +
            'stroke-width="1.4" stroke-linejoin="round">' +
            '<path d="M2 3.4h5.4l1.5 1.8h9.1v8.4H2z"></path>' +
            '<path d="M2 3.4V2.1h5.2l1.4 1.3"></path>' +
            '</svg>';
        return mark;
    }

    function createRow(item, number, isFolder) {
        var li = make('li');
        var a = make('a');

        if (isFolder) {
            a.href = '#' + item.id;
            a.id = 'folder-' + item.id;
            a.setAttribute('aria-label', '打开' + item.title + '文件夹');
        } else {
            a.href = item.href || '#';
            if (item.external) {
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
            }
        }

        a.appendChild(isFolder ? createFolderIcon() : make('span', 'num', pad2(number)));
        a.appendChild(make('span', 'name', item.title || '未命名'));
        a.appendChild(make('span', 'desc', item.description || ''));

        var arrow = make('span', 'arrow', isFolder ? '→' : '↗');
        arrow.setAttribute('aria-hidden', 'true');
        a.appendChild(arrow);

        li.appendChild(a);
        return { li: li, link: a };
    }

    function createView(id, title, rows, isHome) {
        var section = make('section', 'view');
        section.id = id;
        section.setAttribute('aria-labelledby', id + '-title');
        if (!isHome) section.hidden = true;

        var head = make('div', 'directory-head');
        var heading = make('h2', '', title);
        heading.id = id + '-title';
        head.appendChild(heading);
        section.appendChild(head);

        var list = make('ul', 'links');
        rows.forEach(function (row) { list.appendChild(row); });
        section.appendChild(list);

        return section;
    }

    function render(data) {
        var folders = Array.isArray(data.folders) ? data.folders : [];
        var links = Array.isArray(data.links) ? data.links : [];
        var folderRows = [];
        var linkRows = [];
        var number = 0;

        root.textContent = '';
        usedIds = Object.create(null);
        folderViews = Object.create(null);
        folderLinks = Object.create(null);
        folderTitles = Object.create(null);

        folders.forEach(function (folder, index) {
            var id = safeId(folder.id, 'folder-' + (index + 1));
            var item = {
                id: id,
                title: folder.title || '未命名文件夹',
                description: folder.description || ''
            };
            var row = createRow(item, 0, true);
            folderRows.push(row.li);
            folderLinks[id] = row.link;
            folderTitles[id] = item.title;

            var children = (folder.items || []).map(function (child, childIndex) {
                return createRow(child, childIndex + 1, false).li;
            });
            var view = createView('view-' + id, item.title, children, false);

            var back = make('button', 'back-button');
            back.type = 'button';
            var backArrow = make('span', '', '←');
            backArrow.setAttribute('aria-hidden', 'true');
            back.appendChild(backArrow);
            back.appendChild(document.createTextNode(' 返回'));
            back.addEventListener('click', function () {
                showHome(true, id);
            });
            view.insertBefore(back, view.firstChild);

            folderViews[id] = view;
            root.appendChild(view);
        });

        links.forEach(function (link) {
            number += 1;
            linkRows.push(createRow(link, number, false).li);
        });

        homeView = createView(
            'home-view',
            data.title || '目录',
            folderRows.concat(linkRows),
            true
        );
        root.insertBefore(homeView, root.firstChild);

        Object.keys(folderLinks).forEach(function (id) {
            folderLinks[id].addEventListener('click', function (event) {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
                    return;
                }
                event.preventDefault();
                showFolder(id, true);
            });
        });

        root.removeAttribute('aria-busy');
        route();
    }

    function showHome(push, focusId) {
        if (!homeView) return;

        homeView.hidden = false;
        Object.keys(folderViews).forEach(function (id) {
            folderViews[id].hidden = true;
        });

        document.title = baseTitle;

        if (push) {
            history.pushState(
                { view: 'home' },
                '',
                location.pathname + location.search
            );
        }

        if (focusId) focusWithoutJump(folderLinks[focusId]);
    }

    function showFolder(id, push) {
        var view = folderViews[id];
        if (!view) {
            showHome(false);
            return;
        }

        homeView.hidden = true;
        Object.keys(folderViews).forEach(function (key) {
            folderViews[key].hidden = key !== id;
        });

        document.title = folderTitles[id] + ' · ' + baseTitle;

        if (push) {
            history.pushState({ view: id }, '', '#' + encodeURIComponent(id));
        }

        focusWithoutJump(view.querySelector('.back-button'));
    }

    function route() {
        var hash = location.hash.replace(/^#/, '');
        var id = '';

        if (hash) {
            try { id = decodeURIComponent(hash); }
            catch (e) { id = hash; }
        }

        if (id && folderViews[id]) showFolder(id, false);
        else showHome(false);
    }

    function showError(message) {
        root.textContent = '';
        root.appendChild(make('p', 'nav-status is-error', message));
        root.setAttribute('aria-busy', 'false');
    }

    window.addEventListener('popstate', route);
    window.addEventListener('hashchange', route);

    fetch(DATA_URL, { cache: 'no-cache' })
        .then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
        })
        .then(function (data) {
            if (!data || typeof data !== 'object') throw new Error('Invalid navigation data');
            render(data);
        })
        .catch(function () {
            showError(
                location.protocol === 'file:'
                    ? '目录数据无法在 file:// 下读取，请通过 HTTP 打开页面。'
                    : '目录数据加载失败，请检查 data/nav.json 后重试。'
            );
        });
})();
