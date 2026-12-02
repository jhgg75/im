import { createApp } from 'vue';
import DesktopUpdateDialog from '@/components/DesktopUpdateDialog.vue';

export function initializeDesktopUpdates() {
    if (!window.imDesktop?.updateUI) return;
    const host = document.createElement('div');
    host.id = 'im-desktop-updates';
    document.body.appendChild(host);
    const application = createApp(DesktopUpdateDialog);
    application.mount(host);
    return () => { application.unmount(); host.remove(); };
}
