<template>
    <image class="ui-icon" :src="`/static/icons/${name}.svg`" mode="aspectFit" aria-hidden="true" />
</template>

<script>
export default {
    props: {
        name: { type: String, required: true }
    }
};
</script>

<style lang="scss" scoped>
.ui-icon {
    display: block;
    flex: 0 0 auto;
    width: var(--ui-icon-size, 22px);
    height: var(--ui-icon-size, 22px);
}

.im-theme-dark .ui-icon {
    filter: invert(1);
}
</style>
