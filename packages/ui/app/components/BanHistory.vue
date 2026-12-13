<template>
  <div v-if="latest && selected" class="tabular-nums scheme-light dark:scheme-dark">
    <div ref="heading" class="pb-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div data-label class="text-xs text-muted">{{ format }}</div>
          <h2 data-label class="text-lg font-semibold">{{ title }}</h2>
        </div>
        <div class="flex flex-wrap items-baseline gap-2">
          <strong data-label class="text-2xl font-semibold">{{ latest.total }}</strong>
          <span data-label>{{ $t('banHistory.cards', latest.total) }}</span>
          <span v-if="rows.length > 1" data-label class="text-xs text-muted">
            {{ delta ? $t('banHistory.change', { delta: delta > 0 ? '+' + delta : delta }) : $t('banHistory.same') }}
          </span>
        </div>
      </div>
      <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span v-for="item in series" :key="item.id" class="flex items-center gap-2">
          <span data-swatch class="size-2.5 rounded-xs" :style="{ backgroundColor: item.color }" />
          <span data-label>{{ item.label }} {{ selected.counts[item.id] ?? 0 }}</span>
        </span>
      </div>
    </div>
    <svg
      ref="plot" class="block h-62 w-full touch-pan-y text-muted" :viewBox="`0 0 ${width} 248`"
      role="slider" tabindex="0" :aria-label="title" :aria-valuemin="1" :aria-valuemax="rows.length"
      :aria-valuenow="index + 1" :aria-valuetext="selected.date + ' · ' + selected.total"
      @pointermove="inspect" @pointerdown="inspect" @pointerleave="leave" @blur="cursor = null"
      @keydown.left.prevent="cursor = Math.max(0, index - 1)" @keydown.right.prevent="cursor = Math.min(rows.length - 1, index + 1)"
      @keydown.home.prevent="cursor = 0" @keydown.end.prevent="cursor = rows.length - 1" @keydown.esc="cursor = null"
    >
      <g font-size="12" font-family="system-ui, sans-serif" fill="currentColor" text-anchor="end">
        <g v-for="tick in ticks" :key="tick">
          <line :x1="left" :x2="right" :y1="y(tick)" :y2="y(tick)" stroke="currentColor" opacity=".18" />
          <text :x="left - 8" :y="y(tick) + 4">{{ tick }}</text>
        </g>
        <g v-for="band in bands" :key="band.id">
          <path :d="band.area" :fill="band.color" :opacity="series.length === 1 ? .16 : .28" />
          <path :d="band.line" fill="none" :stroke="band.color" :stroke-width="series.length === 1 ? 2 : 1.5" />
        </g>
        <text :x="left - 8" y="181">{{ $t('banHistory.tighter') }}</text>
        <text :x="left - 8" y="209">{{ $t('banHistory.easier') }}</text>
        <line :x1="left" :x2="right" y1="190" y2="190" stroke="currentColor" opacity=".3" />
        <g v-for="(row, i) in rows" :key="row.date" :transform="`translate(${positions[i]! - barWidth / 2},190)`">
          <rect :y="-row.tightened * scale" :width="barWidth" :height="row.tightened * scale" :fill="red" />
          <rect :width="barWidth" :height="row.eased * scale" :fill="green" />
        </g>
        <text v-for="tick in dates" :key="tick.x" :x="tick.x" y="238" text-anchor="middle">{{ tick.label }}</text>
        <line
          v-if="cursor != null" data-cursor :x1="positions[index]" :x2="positions[index]"
          y1="6" y2="216" stroke="currentColor" opacity=".7"
        />
      </g>
    </svg>
    <div ref="footer" class="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-default pt-2 text-sm">
      <time data-label class="mr-auto text-xs text-muted">{{ selected.date }}</time>
      <span data-label>{{ $t('banHistory.total', { count: selected.total }) }}</span>
      <template v-if="index">
        <span data-label>{{ $t('banHistory.tighter') }} {{ selected.tightened }}</span>
        <span data-label>{{ $t('banHistory.easier') }} {{ selected.eased }}</span>
      </template>
      <span v-else data-label>{{ $t('banHistory.first') }}</span>
      <UButton icon="lucide:save" :label="$t('banHistory.saveSvg')" size="sm" variant="outline" @click="download('svg')" />
      <UButton icon="lucide:save" :label="$t('banHistory.savePng')" size="sm" variant="outline" @click="download('png')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { statusColors } from '../utils/status-colors';

/** A snapshot after all changes on an effective date. */
interface Snapshot {
  date:      string;
  counts:    Record<string, number>;
  tightened: number;
  eased:     number;
}

/** Series metadata and the visible lifetime of a format. */
interface Props {
  title:    string;
  format:   string;
  formatId: string;
  cutoff?:  string | null;
  series:   { id: string, label: string, color: string }[];
  rows:     Snapshot[];
  end:      string;
}

const props: Props = defineProps<Props>();
const red = statusColors('banned').ink;
const green = statusColors('legal').ink;
const heading = useTemplateRef('heading');
const footer = useTemplateRef('footer');
const plot = useTemplateRef('plot');
const width = ref(720);
const cursor = ref<number | null>(null);
const { locale, t } = useI18n();
const toast = useToast();
const left = computed(() => locale.value === 'en' ? 60 : 42);
const right = computed(() => width.value - 22);
const rows = computed(() => props.rows.map(row => ({
  ...row,
  total: props.series.reduce((sum, item) => sum + (row.counts[item.id] ?? 0), 0),
})));
const latest = computed(() => rows.value.at(-1));
const delta = computed(() => (latest.value?.total ?? 0) - (rows.value.at(-2)?.total ?? 0));
const index = computed(() => cursor.value ?? rows.value.length - 1);
const selected = computed(() => rows.value[index.value]);

watch(() => props.rows, () => {
  cursor.value = null;
});

watch(plot, (svg, _, cleanup) => {
  if (!svg) {
    return;
  }

  const observer = new ResizeObserver(([entry]) => {
    if (entry?.contentRect.width) {
      width.value = entry.contentRect.width;
    }
  });
  observer.observe(svg);
  cleanup(() => observer.disconnect());
});

/** Convert approximate historical dates to the same UTC scale as exact dates. */
function time(date: string) {
  return Date.parse(date.replace(/\*$/, ''));
}

const start = computed(() => time(rows.value[0]!.date));
const end = computed(() => Math.max(start.value + 86400000, time(latest.value!.date), time(props.end)));

/** Map elapsed time, including unchanged periods, to the plot. */
function x(ms: number) {
  return left.value + (right.value - left.value) * (ms - start.value) / (end.value - start.value);
}

const positions = computed(() => rows.value.map(row => x(time(row.date))));
const barWidth = computed(() => Math.min(8, (right.value - left.value) / (rows.value.length * 1.6)));
const scale = computed(() => 25 / Math.max(1, ...rows.value.flatMap(row => [row.tightened, row.eased])));
const peak = computed(() => Math.max(1, ...rows.value.map(row => row.total)));
const ticks = computed(() => {
  const unit = Math.max(1, 10 ** Math.floor(Math.log10(peak.value / 4.5)));
  const step = Math.max(1, unit * [1, 1.5, 2, 2.5, 5, 10].find(n => n * unit >= peak.value / 4.5 && Number.isInteger(n * unit))!);
  return Array.from({ length: Math.floor(peak.value / step) + 1 }, (_, i) => i * step);
});

/** Keep a zero baseline and room for the highest step. */
function y(value: number) {
  return 151 - 137 * value / peak.value;
}

const dates = computed(() => {
  const first = new Date(start.value).getUTCFullYear();
  const last = new Date(end.value).getUTCFullYear();
  const span = last - first;
  const step = [1, 2, 5, 10, 20, 50].find(n => n * (right.value - left.value) >= span * 50) ?? 100;
  const labels = [{ x: left.value, label: String(first) }];
  for (let year = Math.ceil((first + 1) / step) * step; year < last; year += step) {
    const pos = x(Date.UTC(year, 0, 1));
    if (pos - labels.at(-1)!.x >= 48 && right.value - pos >= 48) {
      labels.push({ x: pos, label: String(year) });
    }
  }
  if (span > 0) {
    labels.push({ x: right.value, label: String(last) });
  } else {
    labels[0]!.label = rows.value[0]!.date.slice(0, 7);
    const month = new Date(end.value).toISOString().slice(0, 7);
    if (month !== labels[0]!.label) {
      labels.push({ x: right.value - 6, label: month });
    }
  }
  return labels;
});

// Trace each upper edge forward, then follow the previous edge back without overlapping fills.
const bands = computed(() => {
  const heights = rows.value.map(() => 0);
  return props.series.map(item => {
    const lower = heights.map(y);
    const upper = rows.value.map((row, i) => {
      heights[i] = heights[i]! + (row.counts[item.id] ?? 0);
      return y(heights[i]);
    });
    let area = '';
    let line = '';
    for (const [i, top] of upper.entries()) {
      const from = positions.value[i]!;
      const to = positions.value[i + 1] ?? right.value;
      area += (i ? 'V' + top : `M${from} ${top}`) + 'H' + to;

      // Close each nonempty run against its own base, leaving gaps unpainted.
      if (top !== lower[i]) {
        if (i === 0 || upper[i - 1] === lower[i - 1]) {
          line += `M${from} ${lower[i]}`;
        }
        line += `V${top}H${to}`;
        if (i === upper.length - 1 || upper[i + 1] === lower[i + 1]) {
          line += 'V' + lower[i];
        }
      }
    }

    area += lower.map((v, i) => 'V' + v + 'H' + positions.value[i]).reverse().join('') + 'Z';
    return { ...item, line, area };
  });
});

/** Snap to the nearest effective date in either track. */
function inspect(event: PointerEvent) {
  const px = event.clientX - plot.value!.getBoundingClientRect().left;
  cursor.value = positions.value.reduce((best, pos, i) =>
    Math.abs(pos - px) < Math.abs(positions.value[best]! - px) ? i : best, 0);
}

/** Keep the last tapped date visible after lifting a finger. */
function leave(event: PointerEvent) {
  if (event.pointerType !== 'touch') {
    cursor.value = null;
  }
}

/** Reproduce responsive labels and swatches with native SVG marks so it also renders on canvas. */
function appendLabels(target: SVGSVGElement, section: HTMLElement, offset = 0) {
  const bounds = section.getBoundingClientRect();
  for (const element of section.querySelectorAll('[data-label], [data-swatch]')) {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const x = String(box.left - bounds.left);
    const top = offset + box.top - bounds.top;
    if (element.hasAttribute('data-swatch')) {
      const swatch = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      swatch.setAttribute('x', x);
      swatch.setAttribute('y', String(top));
      swatch.setAttribute('width', String(box.width));
      swatch.setAttribute('height', String(box.height));
      swatch.setAttribute('rx', style.borderRadius);
      swatch.setAttribute('fill', style.backgroundColor);
      target.append(swatch);
      continue;
    }

    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', x);
    label.setAttribute('y', String(top + box.height / 2));
    label.setAttribute('dominant-baseline', 'central');
    label.setAttribute('font-family', style.fontFamily);
    label.setAttribute('font-size', style.fontSize);
    label.setAttribute('font-weight', style.fontWeight);
    label.setAttribute('fill', style.color);
    label.textContent = element.textContent;
    target.append(label);
  }
}

/** Measure the summary without reserving space for the interactive save buttons. */
function appendSummary(target: SVGSVGElement, footer: HTMLElement, offset: number) {
  const summary = footer.cloneNode(false) as HTMLElement;
  for (const label of footer.querySelectorAll('[data-label]')) {
    summary.append(label.cloneNode(true));
  }

  summary.style.cssText = `position: absolute; visibility: hidden; width: ${width.value}px`;
  footer.after(summary);
  try {
    const divider = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    divider.setAttribute('x2', String(width.value));
    divider.setAttribute('y1', String(offset));
    divider.setAttribute('y2', String(offset));
    divider.setAttribute('stroke', getComputedStyle(summary).borderTopColor);
    target.append(divider);
    appendLabels(target, summary, offset);
    return summary.offsetHeight;
  } finally {
    summary.remove();
  }
}

/** Freeze theme-dependent paints so the downloaded plot works without the site CSS. */
function serializePlot(svg: SVGSVGElement, header: HTMLElement, summary: HTMLElement) {
  const output = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const padding = 16;
  const offset = header.offsetHeight;
  const w = Math.ceil(width.value) + padding * 2;
  const bottom = offset + svg.viewBox.baseVal.height;
  appendLabels(output, header);
  const h = bottom + appendSummary(output, summary, bottom) + padding * 2;
  output.setAttribute('width', String(w));
  output.setAttribute('height', String(h));
  output.setAttribute('viewBox', `-${padding} -${padding} ${w} ${h}`);

  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('y', String(offset));
  copy.setAttribute('width', String(width.value));
  copy.setAttribute('height', String(svg.viewBox.baseVal.height));
  const originals = svg.querySelectorAll('path, rect, text, line');
  copy.querySelectorAll('path, rect, text, line').forEach((mark, i) => {
    const style = getComputedStyle(originals[i]!);
    mark.setAttribute('fill', style.fill);
    mark.setAttribute('stroke', style.stroke);
  });
  copy.querySelector('[data-cursor]')?.remove();
  output.append(copy);
  const source = new XMLSerializer().serializeToString(output);
  return new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
}

/** Rasterize the exported SVG locally, preserving its theme and aspect ratio. */
async function renderPng(svg: Blob, background: string) {
  const url = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth * 2;
    canvas.height = image.naturalHeight * 2;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas unavailable');
    }

    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('PNG encoding failed'));
        }
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Download a local file and release its temporary URL. */
function saveFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Match the nearest opaque surface behind the plot. */
function surfaceColor(svg: SVGSVGElement) {
  let surface = svg.parentElement;
  while (surface) {
    const color = getComputedStyle(surface).backgroundColor;
    if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') {
      return color;
    }

    surface = surface.parentElement;
  }

  return 'Canvas';
}

/** Save the plot as a standalone SVG or a double-resolution PNG with the current theme background. */
async function download(format: 'svg' | 'png') {
  // Let the legend reflow with the final snapshot before measuring it.
  cursor.value = null;
  await nextTick();
  if (!plot.value || !heading.value || !footer.value) {
    return;
  }

  const filename = `ban-history-${props.formatId}-${props.cutoff ?? 'latest'}`;
  try {
    const svg = serializePlot(plot.value, heading.value, footer.value);
    if (format === 'svg') {
      saveFile(svg, filename + '.svg');
      return;
    }

    const png = await renderPng(svg, surfaceColor(plot.value));
    saveFile(png, filename + '.png');
  } catch {
    toast.add({ title: t('banHistory.saveFailed'), color: 'error' });
  }
}
</script>
