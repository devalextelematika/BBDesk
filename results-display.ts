import type { ProgressContent, StagesContent } from "./results-contract";

// Plans up to this size render as a stage scale; larger plans become a bar.
export const stageScaleLimit = 20;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
// Floor so an unfinished range never reads as 100%.
const percentOf = (fraction: number) => fraction >= 1 ? 100 : Math.floor(fraction * 100);

export function progressModel(content: ProgressContent) {
  const fraction = clamp((content.current - content.start) / (content.target - content.start));
  return { fraction, percent: percentOf(fraction) };
}

export function stagesModel(content: StagesContent) {
  const total = content.stages.length;
  const done = content.stages.filter(stage => stage.state === "done").length;
  const index = content.stages.findIndex(stage => stage.state === "current");
  const fraction = done / total;
  return {
    mode: total <= stageScaleLimit ? "scale" as const : "bar" as const,
    total, done, fraction, percent: percentOf(fraction),
    current: index < 0 ? null : { index, title: content.stages[index]!.title },
  };
}
