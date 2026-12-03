<template>
    <view class="context-menu-layer" @tap="dismiss" @contextmenu.prevent="dismiss">
        <view class="context-menu-panel" :class="{ 'icon-grid': menu.grid, 'above-anchor': menu.aboveAnchor, 'keyboard-navigation': keyboardNavigation }"
            :style="menu.style" role="menu" :aria-label="label" @tap.stop>
            <button
                v-for="action in menu.actions"
                :key="action.id"
                class="context-menu-action"
                :class="{ 'is-danger': action.danger }"
                role="menuitem"
                :disabled="action.disabled"
                :aria-disabled="!!action.disabled"
                :tabindex="action.disabled ? -1 : 0"
                @tap="activate(action)"
                @keydown.enter.stop.prevent="activate(action)"
                @keydown.space.stop.prevent="activate(action)"
            >
                <UiIcon v-if="action.icon" :name="action.icon" />
                <text class="context-action-label">{{ $ui(action.label) }}</text>
            </button>
        </view>
    </view>
</template>

<script>
import UiIcon from './UiIcon.vue';

export default {
    components: { UiIcon },
    props: {
        menu: { type: Object, required: true },
        label: { type: String, required: true }
    },
    emits: ['close', 'select'],
    data() { return { keyboardNavigation: false }; },
    mounted() {
        // #ifdef H5
        window.addEventListener('keydown', this.handleKey);
        this.$el.addEventListener('pointermove', this.handlePointerMove);
        if (!this.menu.grid) this.$el.querySelector('.context-menu-action:not([disabled])')?.focus({ preventScroll: true });
        // #endif
    },
    beforeUnmount() {
        // #ifdef H5
        window.removeEventListener('keydown', this.handleKey);
        this.$el.removeEventListener('pointermove', this.handlePointerMove);
        // #endif
    },
    methods: {
        dismiss() {
            this.$emit('close');
        },
        activate(action) {
            if (!action.disabled) this.$emit('select', action.id);
        },
        handlePointerMove() {
            this.keyboardNavigation = false;
        },
        handleKey(event) {
            if (event.key === 'Tab') this.keyboardNavigation = true;
            if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
                const controls = [...this.$el.querySelectorAll('.context-menu-action:not([disabled])')];
                if (!controls.length) return;
                event.preventDefault(); this.keyboardNavigation = true;
                const index = controls.indexOf(document.activeElement);
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
                    : index < 0 ? (event.key === 'ArrowDown' ? 0 : controls.length - 1)
                    : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length;
                controls[next].focus({ preventScroll: true });
            }
            if (event.key === 'Escape') {
                event.preventDefault();
                this.dismiss();
            }
        }
    }
};
</script>

<style lang="scss" scoped>
.context-menu-layer {
    position: absolute;
    inset: 0;
    z-index: 24;
}

.context-menu-panel {
    position: absolute;
    display: grid;
    box-sizing: border-box;
    padding: 5px;
    border: 1px solid var(--wx-line);
    border-radius: 8px;
    background: var(--wx-card);
    box-shadow: 0 4px 16px rgba(15, 24, 41, .16);
}

.context-menu-action {
    --ui-icon-size: 16px;
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    min-width: 0;
    height: 36px;
    margin: 0;
    padding: 0 10px;
    border-radius: 6px;
    color: var(--wx-text);
    font-size: 13px;
    line-height: 1.15;
    text-align: left;
    cursor: pointer;

    &.is-danger { color: var(--wx-danger); }
    &[disabled] { opacity: .5; cursor: default; }

    &:focus { outline: none; }
    &:not([disabled]):active {
        background: var(--wx-conversation-selected);
        color: var(--wx-conversation-selected-title);

        :deep(.ui-icon) { filter: var(--wx-conversation-selected-icon-filter); }
    }
}

.context-action-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.icon-grid {
    isolation: isolate;
    grid-template-columns: repeat(var(--context-columns), minmax(0, 1fr));
    border-radius: 12px;

    &::after {
        position: absolute;
        z-index: -1;
        top: -5px;
        left: calc(var(--context-arrow-offset) - 5px);
        width: 9px;
        height: 9px;
        transform: rotate(45deg);
        border-top: 1px solid var(--wx-line);
        border-left: 1px solid var(--wx-line);
        background: var(--wx-card);
        content: '';
    }

    &.above-anchor::after {
        top: auto;
        bottom: -5px;
        transform: rotate(225deg);
    }

    .context-menu-action {
        --ui-icon-size: 22px;
        flex-direction: column;
        justify-content: center;
        gap: 6px;
        height: 60px;
        padding: 0 2px;
        font-size: 12px;
        text-align: center;
    }

    .context-action-label { max-width: 100%; }
}

@media (hover: hover) {
    .context-menu-panel:not(.keyboard-navigation) .context-menu-action:not([disabled]):hover {
        background: var(--wx-conversation-selected);
        color: var(--wx-conversation-selected-title);

        :deep(.ui-icon) { filter: var(--wx-conversation-selected-icon-filter); }
    }
}
.keyboard-navigation .context-menu-action:not([disabled]):focus {
    background: var(--wx-conversation-selected);
    color: var(--wx-conversation-selected-title);

    :deep(.ui-icon) { filter: var(--wx-conversation-selected-icon-filter); }
}
</style>
