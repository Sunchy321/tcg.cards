import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { TaskBoundarySignal } from '../../../task/registry';
import type { TaskStageDefinition } from '../../../task/registry';
import { readLocalDatabaseUrl } from '../../runtime-config';

/** Builds the shared SQLite package export stage used before search publication. */
export interface SearchSqliteExportStageOptions {
  directory:       string;
  locales:         readonly string[];
  readConnection?: () => string | null;
  loadDdl(): Promise<string>;
  exportTo(input: {
    connection:    string;
    temporary:     string;
    ddl:           string;
    onFileWritten: () => Promise<void>;
  }): Promise<void>;
}

/** Creates one resumable export stage that writes all packages and their input file. */
export function createSearchSqliteExportStage(options: SearchSqliteExportStageOptions): TaskStageDefinition {
  const total = options.locales.length + 1;
  return {
    key:          'export_search_sqlite',
    label:        '导出搜索数据',
    total,
    progressMode: 'bounded',
    async run(context) {
      const connection = (options.readConnection ?? readLocalDatabaseUrl)();
      if (!connection) throw new Error('请先在设置中填写本地数据库连接。');
      const output = join(options.directory, context.taskRunId);
      const manifest = join(output, 'search-publication-input.json');
      const complete = await readFile(manifest).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
      let done = 0;
      /** Reports progress after one package and its metadata have been saved. */
      async function onFileWritten() {
        await context.progress(++done);
      }
      if (!complete) {
        await mkdir(options.directory, { recursive: true });
        const temporary = await mkdtemp(join(options.directory, `.${context.taskRunId}-`));
        try {
          const ddl = await options.loadDdl();
          await options.exportTo({ connection, temporary, ddl, onFileWritten });
          await context.checkpoint({});
          await rename(temporary, output);
        } catch (error) {
          if (error instanceof TaskBoundarySignal) throw error;
          const sqliteError = error as { code?: string, errcode?: number };
          if (sqliteError?.code === 'ENOSPC' || sqliteError?.errcode === 13) {
            throw new Error('导出目录所在磁盘空间不足，请释放空间或更换导出目录后重试。', { cause: error });
          }
          console.error('[search-export]', error instanceof Error ? error.name : 'Error');
          throw new Error('无法导出搜索数据，请检查本地搜索数据和导出目录后重试。', { cause: error });
        } finally {
          await rm(temporary, { recursive: true, force: true });
        }
      }
      if (complete) await context.progress(total);
      await context.saveResult({ directory: output });
    },
  };
}
