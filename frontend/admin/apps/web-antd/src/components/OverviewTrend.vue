<script lang="ts">
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

use([BarChart, LineChart, GridComponent, TooltipComponent, SVGRenderer]);
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { usePreferences } from '@vben/preferences';
import type { OverviewActivityDay } from '../api';

const props = defineProps<{
  days: OverviewActivityDay[];
  metric: 'groups' | 'messages' | 'users';
  label: string;
}>();
const container = ref<HTMLDivElement>();
const { isDark } = usePreferences();
const values = computed(() => props.days.map(day => day[props.metric]));
const accessibleLabel = computed(() => props.label + '（北京时间） ' +
  props.days.map(day => day.date + ' ' + day[props.metric]).join('，'));
const compactNumber = new Intl.NumberFormat('zh-CN', { notation: 'compact' });
let chart: ReturnType<typeof init> | undefined;
let observer: ResizeObserver | undefined;

function render() {
  if (!chart || !container.value) return;
  const styles = getComputedStyle(container.value);
  const color = (token: string) => 'hsl(' + styles.getPropertyValue(token).trim().replace(/\s+/g, ', ') + ')';
  const muted = color('--muted-foreground');
  const border = color('--border');
  const series = { name: props.label, data: values.value };
  const lastDay = props.days.length - 1;
  chart.setOption({
    animation: false,
    color: [color('--primary')],
    textStyle: { fontFamily: styles.fontFamily },
    grid: { top: 9, left: 42, right: 14, bottom: 24 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      renderMode: 'richText',
      backgroundColor: color('--card'),
      borderColor: border,
      textStyle: { color: color('--foreground'), fontSize: 12 },
    },
    xAxis: {
      type: 'category',
      data: props.days.map(day => day.date),
      axisLine: { lineStyle: { color: border } },
      axisTick: { show: false },
      axisLabel: {
        color: muted,
        fontSize: 11,
        interval: (index: number) => index === lastDay || (index % 3 === 0 && index < lastDay - 1),
        hideOverlap: true,
        formatter: (date: string) => date.slice(5).replace('-', '/'),
      },
    },
    yAxis: {
      type: 'value',
      min: 0,
      minInterval: 1,
      splitNumber: 3,
      axisLabel: { color: muted, fontSize: 11, formatter: (value: number) => compactNumber.format(value) },
      splitLine: { lineStyle: { color: border } },
    },
    series: props.metric === 'messages'
      ? [{ ...series, type: 'line', symbolSize: 5, areaStyle: { opacity: 0.08 } }]
      : [{ ...series, type: 'bar', barMaxWidth: 15, itemStyle: { borderRadius: [3, 3, 0, 0] } }],
  });
}

onMounted(() => {
  const element = container.value;
  if (!element) return;
  observer = new ResizeObserver(([entry]) => {
    if (!entry || !entry.contentRect.width || !entry.contentRect.height) return;
    if (chart) {
      chart.resize();
    } else {
      chart = init(element, undefined, { renderer: 'svg' });
      render();
    }
  });
  observer.observe(element);
});
watch([values, isDark], render, { flush: 'post' });
onBeforeUnmount(() => {
  observer?.disconnect();
  chart?.dispose();
});
</script>

<template>
  <div ref="container" class="overview-trend" role="img" :aria-label="accessibleLabel" />
</template>

<style scoped>
.overview-trend { width: 100%; height: 172px; }
</style>
