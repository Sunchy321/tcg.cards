import { publishSteps, type PublishStep, type ReportProgress } from '../runtime/lib/yugioh/publish-progress';
import { publicationTask as createPublicationTask } from './publication';
import type { TaskDefinition, TaskStageContext, TaskStageResumeMode } from './registry';

/** Builds one Yu-Gi-Oh! publication task whose stages mirror the publisher's visible steps. */
export function publicationTask(
  plan: (params: Record<string, unknown>) => PublishStep[],
  publish: (context: TaskStageContext, report: ReportProgress) => Promise<Record<string, unknown>>,
  resumeMode: TaskStageResumeMode = 'none',
): TaskDefinition {
  return createPublicationTask(plan, publishSteps, publish, resumeMode);
}
