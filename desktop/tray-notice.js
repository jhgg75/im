const list = document.getElementById('conversations');
let signature = '';
const avatarSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function initial(name) { return avatarSegmenter.segment(name || '?').containing(0).segment; }
function picture(parent, url, name) {
    parent.textContent = initial(name);
    if (!url) return;
    const image = document.createElement('img');
    image.alt = ''; image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => { image.remove(); parent.textContent = initial(name); }, { once: true });
    image.src = url; parent.replaceChildren(image);
}
function avatar(item) {
    const wrap = document.createElement('span'); wrap.className = 'avatar-wrap';
    const face = document.createElement('span'); face.className = 'avatar';
    if (item.kind === 'friends') {
        face.classList.add('friends');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.6');
        const shape = document.createElementNS(svg.namespaceURI, 'path');
        shape.setAttribute('d', 'M14 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6m-3-3h6');
        svg.append(shape); face.append(svg);
    } else if (item.group && item.members.length) {
        face.classList.add('group');
        const columns = item.members.length > 4 ? 3 : item.members.length > 1 ? 2 : 1;
        const first = item.members.length % columns || columns;
        for (let start = 0; start < item.members.length;) {
            const count = start === 0 ? first : columns;
            const row = document.createElement('span'); row.className = 'group-row';
            for (const person of item.members.slice(start, start + count)) {
                const cell = document.createElement('span'); cell.className = 'group-cell';
                cell.style.setProperty('--cell-size', `calc((100% - ${columns - 1}px) / ${columns})`);
                picture(cell, person.avatar, person.name); row.append(cell);
            }
            face.append(row); start += count;
        }
    } else picture(face, item.avatar, item.title);
    const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = item.unreadCount > 99 ? '99+' : String(item.unreadCount);
    wrap.append(face, badge); return wrap;
}
function render(state) {
    if (!state) return;
    document.documentElement.classList.toggle('dark', state.dark);
    document.getElementById('more').hidden = !state.hasMore;
    const next = JSON.stringify(state.items);
    if (next === signature) return;
    signature = next;
    const activeId = document.activeElement?.dataset.id;
    const nodes = state.items.map(item => {
        const button = document.createElement('button'); button.className = 'conversation'; button.dataset.id = item.id;
        button.setAttribute('role', 'listitem'); button.setAttribute('aria-label', `${item.title}，${item.unreadCount} 条未读`);
        const title = document.createElement('span'); title.className = 'title'; title.textContent = item.title;
        button.type = 'button';
        button.append(avatar(item), title);
        return button;
    });
    list.replaceChildren(...nodes);
    if (activeId) nodes.find(node => node.dataset.id === activeId)?.focus();
}
window.imTrayNotice.onUpdate(render);
window.imTrayNotice.read().then(render);

function openRow(event) {
    const row = event.target.closest('.conversation');
    if (!row || !list.contains(row)) return;
    event.preventDefault();
    window.imTrayNotice.open(row.dataset.id);
}
// Handle the entire row before native popup activation can interrupt the later click event.
list.addEventListener('pointerdown', event => { if (event.button === 0) openRow(event); });
list.addEventListener('keydown', event => { if (!event.repeat && ['Enter', ' '].includes(event.key)) openRow(event); });
document.getElementById('more').addEventListener('click', () => window.imTrayNotice.more());
document.getElementById('dismiss').addEventListener('click', () => window.imTrayNotice.dismiss());
document.addEventListener('keydown', event => { if (event.key === 'Escape') window.imTrayNotice.dismiss(); });
