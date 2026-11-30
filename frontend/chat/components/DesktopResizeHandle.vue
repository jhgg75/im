<template>
    <component :is="'div'" class="desktop-resize-handle" :class="axis === 'x' ? 'resize-x' : 'resize-y'" role="separator" tabindex="0"
        :aria-label="label" :aria-orientation="axis === 'x' ? 'vertical' : 'horizontal'"
        :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="value"
        @pointerdown="beginDrag" @keydown="resizeWithKeyboard" />
</template>
<script>
export default {
    props: {
        axis: { type: String, default: 'x' }, value: { type: Number, required: true },
        min: { type: Number, required: true }, max: { type: Number, required: true },
        reverse: Boolean, label: { type: String, required: true }
    },
    emits: ['update:value', 'change'],
    beforeUnmount() { this.stopDrag?.(); },
    methods: {
        update(value) { this.$emit('update:value', Math.round(Math.min(this.max, Math.max(this.min, value)))); },
        beginDrag(event) {
            if (event.button !== 0) return;
            event.preventDefault();
            this.stopDrag?.();
            const start = this.axis === 'x' ? event.clientX : event.clientY;
            const original = this.value;
            const cursor = document.body.style.cursor;
            const selection = document.body.style.userSelect;
            document.body.style.cursor = this.axis === 'x' ? 'col-resize' : 'row-resize';
            document.body.style.userSelect = 'none';
            const move = next => {
                if (next.pointerId !== event.pointerId) return;
                const position = this.axis === 'x' ? next.clientX : next.clientY;
                this.update(original + (position - start) * (this.reverse ? -1 : 1));
            };
            const finish = () => { this.stopDrag(); this.$emit('change'); };
            this.stopDrag = () => {
                document.removeEventListener('pointermove', move);
                document.removeEventListener('pointerup', finish);
                document.removeEventListener('pointercancel', finish);
                window.removeEventListener('blur', finish);
                document.body.style.cursor = cursor;
                document.body.style.userSelect = selection;
                this.stopDrag = null;
            };
            document.addEventListener('pointermove', move);
            document.addEventListener('pointerup', finish);
            document.addEventListener('pointercancel', finish);
            window.addEventListener('blur', finish);
        },
        resizeWithKeyboard(event) {
            const step = event.shiftKey ? 40 : 10;
            const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0;
            if (!direction) return;
            event.preventDefault();
            this.update(this.value + direction * step * (this.reverse ? -1 : 1));
            this.$emit('change');
        }
    }
};
</script>
<style scoped>
.desktop-resize-handle { position: absolute; z-index: 20; touch-action: none; background: transparent; }
.resize-x { top: 0; bottom: 0; right: -3px; width: 6px; cursor: col-resize; }
.resize-y { top: -3px; left: 0; right: 0; height: 6px; cursor: row-resize; }
.desktop-resize-handle:focus-visible { outline: 1px dotted var(--wx-text-3); outline-offset: -1px; }
</style>
