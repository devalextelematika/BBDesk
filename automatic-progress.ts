import { z } from "zod";
import { resolveLanguage } from "./i18n";
import { en } from "./locales/en";
import { ru } from "./locales/ru";

export const automaticProgressSetting = {
  type: "boolean" as const,
  label: "Automatic progress in project results",
  default: false,
};

export const progressInstructionLimit = 32_768;
export const progressInstructionSchema = z.string().max(progressInstructionLimit).refine(
  text => text === "" || text.trim().length > 0,
  "Use a nonblank instruction or clear the field to restore the default",
);
export const progressInstructionSetting = {
  type: "string" as const,
  label: "Custom progress instructions",
  description: "Replaces BBDesk's progress instructions when automatic progress is enabled. Leave empty to use the default for the interface language.",
  experimental_multiline: true,
  experimental_schema: progressInstructionSchema,
  default: "",
};

// Contributed only when the server-wide setting is enabled. Keep the standing
// tool descriptions neutral so disabling does not leave an automatic directive.
export function defaultProgressInstructions(language: unknown) {
  return (resolveLanguage(language) === "ru" ? ru : en).progressInstructionsDefault;
}
