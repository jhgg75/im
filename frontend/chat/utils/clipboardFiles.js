const partSize = 4 * 1024 * 1024;

export function copiedDesktopFile({ id, name, type = '', size }) {
    const bridge = window.imDesktop;
    const readPart = bridge.copiedFilePart || bridge.copiedVideoPart;
    const release = bridge.releaseCopiedFile || bridge.releaseCopiedVideo;
    const slice = (start, end) => ({
        arrayBuffer: async () => new Uint8Array(await readPart(id, start, Math.min(end, size))).buffer
    });
    return {
        name, type, size, slice,
        async toFile() {
            const chunks = [];
            for (let start = 0; start < size; start += partSize) {
                chunks.push(await slice(start, start + partSize).arrayBuffer());
            }
            return new File(chunks, name, { type });
        },
        release: () => release(id)
    };
}
