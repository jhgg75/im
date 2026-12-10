const picture = document.querySelector('#picture');
const canvas = document.querySelector('#canvas');
const status = document.querySelector('#status');
const notice = document.querySelector('#notice');
const scaleLabel = document.querySelector('#scale');
const zoomButtons = ['zoom-out', 'zoom-in', 'actual', 'fit'].map(id => document.getElementById(id));
const padding = 16;
let selection, scale = 1, fitting = true, saving = false, ready = false;
let offsetX = 0, offsetY = 0, layoutFrame = 0, dragging;

function viewport() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    // Native maximize/minimize can pass through a zero-sized intermediate frame.
    return width > padding * 2 && height > padding * 2 ? { width, height } : null;
}

function fitScale(size) {
    return Math.min(1, (size.width - padding * 2) / picture.naturalWidth, (size.height - padding * 2) / picture.naturalHeight);
}

function render() {
    const size = viewport();
    if (!ready || !size) return;
    if (fitting) { scale = fitScale(size); offsetX = 0; offsetY = 0; }
    const width = picture.naturalWidth * scale, height = picture.naturalHeight * scale;
    const limitX = Math.max(0, (width - size.width) / 2 + padding);
    const limitY = Math.max(0, (height - size.height) / 2 + padding);
    offsetX = Math.max(-limitX, Math.min(limitX, offsetX));
    offsetY = Math.max(-limitY, Math.min(limitY, offsetY));
    // Image geometry never contributes to viewport size or native scroll offsets.
    // Keep the decoded image at its intrinsic size. Native window transitions
    // change only its transform, rather than repeatedly resizing the image layer.
    picture.style.width = `${picture.naturalWidth}px`;
    picture.style.height = `${picture.naturalHeight}px`;
    picture.style.transform = `translate3d(${(size.width - width) / 2 + offsetX}px, ${(size.height - height) / 2 + offsetY}px, 0) scale(${scale})`;
    canvas.classList.toggle('can-pan', limitX > 0 || limitY > 0);
    scaleLabel.textContent = `${Math.round(scale * 100)}%`;
}

function scheduleLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => { layoutFrame = 0; render(); });
}

function stopDragging() {
    const previous = dragging;
    dragging = null;
    canvas.classList.remove('is-dragging');
    if (previous && canvas.hasPointerCapture(previous.id)) canvas.releasePointerCapture(previous.id);
}

function resetView() {
    stopDragging(); fitting = true; offsetX = 0; offsetY = 0;
    scheduleLayout();
}

function setReady(value) {
    ready = value;
    for (const button of zoomButtons) button.disabled = !value;
    document.querySelector('#save').disabled = !value || saving;
    if (!value) { scaleLabel.textContent = '—'; canvas.classList.remove('can-pan'); }
}

function show(state) {
    if (!state?.urls?.length) return;
    selection = state;
    document.documentElement.classList.toggle('dark', state.dark);
    notice.textContent = ''; resetView();
    document.querySelector('#position').textContent = `${state.index + 1} / ${state.urls.length}`;
    document.querySelector('#previous').disabled = state.index === 0;
    document.querySelector('#next').disabled = state.index === state.urls.length - 1;
    const url = state.urls[state.index];
    if (picture.src === url && picture.complete && picture.naturalWidth > 0) {
        setReady(true); render(); picture.hidden = false; status.hidden = true;
        return;
    }
    setReady(false); picture.hidden = true; status.hidden = false; status.textContent = '图片加载中…';
    picture.src = url;
}

picture.addEventListener('load', () => {
    if (!picture.complete || !picture.naturalWidth) return;
    setReady(true); render(); picture.hidden = false; status.hidden = true;
});
picture.addEventListener('error', () => {
    setReady(false); stopDragging(); picture.hidden = true; status.hidden = false; status.textContent = '图片加载失败，请从原消息重新打开';
});

function zoom(factor, anchor) {
    const size = viewport();
    if (!ready || !size || !Number.isFinite(factor) || factor <= 0) return;
    stopDragging();
    const nextScale = Math.max(Math.min(.05, fitScale(size)), Math.min(8, scale * factor));
    const x = anchor ? anchor.x - size.width / 2 : 0, y = anchor ? anchor.y - size.height / 2 : 0;
    const ratio = nextScale / scale;
    offsetX = x + (offsetX - x) * ratio;
    offsetY = y + (offsetY - y) * ratio;
    fitting = false; scale = nextScale; scheduleLayout();
}

function navigate(delta) {
    if (!selection) return;
    const index = selection.index + delta;
    if (index >= 0 && index < selection.urls.length) show({ ...selection, index });
}
document.querySelector('#previous').onclick = () => navigate(-1);
document.querySelector('#next').onclick = () => navigate(1);
document.querySelector('#zoom-out').onclick = () => zoom(.8);
document.querySelector('#zoom-in').onclick = () => zoom(1.25);
document.querySelector('#actual').onclick = () => { if (ready) { stopDragging(); fitting = false; scale = 1; offsetX = 0; offsetY = 0; scheduleLayout(); } };
document.querySelector('#fit').onclick = resetView;
document.querySelector('#save').onclick = async () => {
    if (saving || !selection || picture.hidden) return;
    saving = true;
    const button = document.querySelector('#save'); button.disabled = true;
    try {
        const result = await window.imImageViewer.save(selection.index);
        notice.textContent = result.error || (result.saved ? '图片已保存' : '');
    } catch { notice.textContent = '保存失败，请重试'; }
    finally { saving = false; button.disabled = !ready; }
};
window.addEventListener('resize', scheduleLayout);
window.imImageViewer.onViewportChange?.(scheduleLayout);
new ResizeObserver(scheduleLayout).observe(canvas);
document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleLayout(); });
canvas.addEventListener('wheel', event => {
    if (!ready || !event.deltaY) return;
    event.preventDefault();
    const bounds = canvas.getBoundingClientRect();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
    const delta = Math.max(-240, Math.min(240, event.deltaY * unit));
    zoom(Math.exp(-delta * .0015), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
}, { passive: false });
canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !ready || !canvas.classList.contains('can-pan')) return;
    event.preventDefault();
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY, offsetX, offsetY };
    canvas.setPointerCapture(event.pointerId); canvas.classList.add('is-dragging');
});
canvas.addEventListener('pointermove', event => {
    if (!dragging || dragging.id !== event.pointerId) return;
    offsetX = dragging.offsetX + event.clientX - dragging.x;
    offsetY = dragging.offsetY + event.clientY - dragging.y;
    scheduleLayout();
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, stopDragging);
window.addEventListener('blur', stopDragging);
window.addEventListener('keydown', event => {
    if (event.key === 'Escape') window.imImageViewer.close();
    else if (event.key === 'ArrowLeft') navigate(-1);
    else if (event.key === 'ArrowRight') navigate(1);
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(1.25); }
    else if (event.key === '-') { event.preventDefault(); zoom(.8); }
});
setReady(false);
window.imImageViewer.onSelection(show);
window.imImageViewer.state().then(show).catch(() => { status.textContent = '无法打开图片'; });
