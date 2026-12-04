const button = document.querySelector('#connect');
const error = document.querySelector('#error');
window.imConnectionStatus.read().then(config => {
    error.textContent = config.error;
    button.disabled = !config.canRetry;
}).catch(() => { error.textContent = '无法读取配置，请重新启动客户端'; });
document.querySelector('#connection-form').addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    button.textContent = '正在连接…';
    error.textContent = '';
    try {
        const result = await window.imConnectionStatus.retry();
        if (result.error) error.textContent = result.error;
    } catch { error.textContent = '连接未完成，请重试'; }
    finally { button.disabled = false; button.textContent = '重新连接'; }
});
