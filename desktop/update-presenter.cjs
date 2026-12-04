const { randomUUID } = require('node:crypto');

// The renderer only presents verified state. Package verification and installation stay in main.
function createUpdatePresenter({ ipcMain, getWindow, getUpdater, trusted, fallback, timeoutMs = 1800 }) {
    let readyContents, readyFrame, pending, disposed = false;
    const invalidate = () => {
        readyContents?.removeListener('did-start-loading', invalidate);
        readyContents = readyFrame = undefined;
        pending?.finish(false);
    };
    ipcMain.handle('chat:update-ui-ready', event => {
        if (!trusted(event)) throw Error('无效更新请求');
        invalidate();
        readyContents = event.sender;
        readyFrame = event.senderFrame;
        readyContents.once('did-start-loading', invalidate);
        return getUpdater().state();
    });
    const acknowledge = (event, ticket) => {
        if (trusted(event) && event.senderFrame === readyFrame && ticket === pending?.ticket) pending.finish(true);
    };
    ipcMain.on('chat:update-ui-shown', acknowledge);
    ipcMain.handle('chat:update-ui-action', (event, action) => {
        if (!trusted(event)) throw Error('无效更新请求');
        const manager = getUpdater();
        if (action === 'download') { void manager.download(); return; }
        if (action === 'cancel') return manager.cancel();
        if (action === 'install') return manager.install();
        if (action === 'check') { void manager.check({ manual: true }); return; }
        throw Error('无效更新操作');
    });
    return {
        ...fallback,
        async show(state) {
            const window = getWindow();
            if (!disposed && window && !window.isDestroyed() && readyContents === window.webContents && readyFrame === readyContents.mainFrame) {
                if (pending) { const request = pending; readyContents.send('chat:show-update', { ticket: request.ticket, state }); if (await request.promise) return; }
                else {
                    const ticket = randomUUID();
                    let timer, complete;
                    const promise = new Promise(resolve => { complete = resolve; });
                    const request = { ticket, promise, finish: result => {
                        clearTimeout(timer); if (pending === request) pending = undefined; complete(result);
                    } };
                    pending = request;
                    timer = setTimeout(() => request.finish(false), timeoutMs);
                    try { readyContents.send('chat:show-update', { ticket, state }); }
                    catch { request.finish(false); }
                    if (await promise) return;
                }
            }
            await fallback.show(state);
        },
        close() {
            disposed = true; invalidate();
            ipcMain.removeHandler('chat:update-ui-ready'); ipcMain.removeHandler('chat:update-ui-action');
            ipcMain.removeListener('chat:update-ui-shown', acknowledge);
            fallback.close();
        }
    };
}
module.exports = { createUpdatePresenter };
