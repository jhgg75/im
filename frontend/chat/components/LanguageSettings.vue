<template>
    <view class="language-setting">
        <label for="im-language">{{ $ui('语言') }}</label>
        <select id="im-language" :aria-label="$ui('语言')" :value="language" @change="change($event.target.value)">
            <option v-for="choice in choices" :key="choice.value" :value="choice.value">{{ choice.label }}</option>
        </select>
    </view>
</template>
<script>
import { currentLanguage, languageChoices, setLanguage } from '@/utils/i18n.js';
export default {
    data() { return { choices: languageChoices }; },
    computed: { language() { return currentLanguage.value; } },
    methods: { change(value) { setLanguage(value); } }
};
</script>
<style scoped>
.language-setting { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 56px; border-bottom: 1px solid var(--wx-line-soft); color: var(--wx-text); font-size: 14px; }
.language-setting select { min-width: 130px; max-width: 60%; padding: 5px 10px; border: 1px solid var(--wx-line); border-radius: 4px; background: var(--wx-input); color: var(--wx-text); font: inherit; }
.language-setting select:focus-visible { outline: 1px solid var(--wx-brand); outline-offset: 2px; }
</style>
