const input = document.querySelector('#server');
const button = document.querySelector('#connect');
const error = document.querySelector('#error');
window.imConnection.read().then(config => {
    input.value = config.serverUrl;
    error.textContent = config.error;
    if (config.allowInsecureHttp) {
        document.querySelector('#hint').textContent = 'HTTP 试用版：请只使用测试账号，传输未经 TLS 保护。';
        input.placeholder = 'http://你的服务器地址';
    }
}).catch(() => { error.textContent = '无法读取配置，请重新启动客户端'; });
document.querySelector('#connection-form').addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    button.textContent = '正在连接…';
    error.textContent = '';
    try {
        const result = await window.imConnection.open(input.value);
        if (result.error) error.textContent = result.error;
    } catch { error.textContent = '连接未完成，请重试'; }
    finally { button.disabled = false; button.textContent = '连接'; }
});
