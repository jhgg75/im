const EMAIL_PATTERN = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

export function emailValidationError(value) {
    const email = String(value || '').trim();
    return email && (email.length > 100 || !EMAIL_PATTERN.test(email)) ? '请输入正确的邮箱地址，例如 name@example.com' : '';
}

export function registrationErrors(form) {
    const username = String(form.username || '').trim();
    const password = String(form.password || '');
    const email = String(form.email || '').trim();
    return {
        username: !username ? '请输入用户名' : (username.length < 3 || username.length > 32 ? '用户名长度应为 3–32 位' : ''),
        password: !password ? '请输入密码' : (password.length < 6 || password.length > 64 ? '密码长度应为 6–64 位' : ''),
        email: emailValidationError(email)
    };
}
