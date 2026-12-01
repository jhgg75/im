const picture = document.querySelector('#picture');
const canvas = document.querySelector('#canvas');
const status = document.querySelector('#status');
const notice = document.querySelector('#notice');
let selection, scale = 1, fitting = true, saving = false;

function resize() {
    if (!picture.naturalWidth) return;
    if (fitting) scale = Math.min(1, (canvas.clientWidth - 32) / picture.naturalWidth, (canvas.clientHeight - 32) / picture.naturalHeight);
    picture.style.width = `${picture.naturalWidth * scale}px`;
    picture.style.height = `${picture.naturalHeight * scale}px`;
    document.querySelector('#scale').textContent = `${Math.round(scale * 100)}%`;
}

function show(state) {
    if (!state?.urls?.length) return;
    selection = state;
    document.documentElement.classList.toggle('dark', state.dark);
    picture.hidden = true; status.hidden = false; status.textContent = '图片加载中…'; notice.textContent = '';
    fitting = true;
    document.querySelector('#position').textContent = `${state.index + 1} / ${state.urls.length}`;
    document.querySelector('#previous').disabled = state.index === 0;
    document.querySelector('#next').disabled = state.index === state.urls.length - 1;
    picture.src = state.urls[state.index];
}

picture.addEventListener('load', () => { picture.hidden = false; status.hidden = true; resize(); });
picture.addEventListener('error', () => { picture.hidden = true; status.hidden = false; status.textContent = '图片加载失败，请从原消息重新打开'; });
function zoom(factor) { fitting = false; scale = Math.max(.05, Math.min(8, scale * factor)); resize(); }
function navigate(delta) {
    if (!selection) return;
    const index = selection.index + delta;
    if (index >= 0 && index < selection.urls.length) show({ ...selection, index });
}
document.querySelector('#previous').onclick = () => navigate(-1);
document.querySelector('#next').onclick = () => navigate(1);
document.querySelector('#zoom-out').onclick = () => zoom(.8);
document.querySelector('#zoom-in').onclick = () => zoom(1.25);
document.querySelector('#actual').onclick = () => { fitting = false; scale = 1; resize(); };
document.querySelector('#fit').onclick = () => { fitting = true; resize(); };
document.querySelector('#close').onclick = () => window.imImageViewer.close();
document.querySelector('#save').onclick = async () => {
    if (saving || !selection || picture.hidden) return;
    saving = true;
    const button = document.querySelector('#save'); button.disabled = true;
    try {
        const result = await window.imImageViewer.save(selection.index);
        notice.textContent = result.error || (result.saved ? '图片已保存' : '');
    } catch { notice.textContent = '保存失败，请重试'; }
    finally { saving = false; button.disabled = false; }
};
window.addEventListener('resize', resize);
canvas.addEventListener('wheel', event => { if (event.ctrlKey || event.metaKey) { event.preventDefault(); zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1); } }, { passive: false });
window.addEventListener('keydown', event => {
    if (event.key === 'Escape') window.imImageViewer.close();
    else if (event.key === 'ArrowLeft') navigate(-1);
    else if (event.key === 'ArrowRight') navigate(1);
    else if (event.key === '+' || event.key === '=') zoom(1.25);
    else if (event.key === '-') zoom(.8);
});
window.imImageViewer.onSelection(show);
window.imImageViewer.state().then(show).catch(() => { status.textContent = '无法打开图片'; });
