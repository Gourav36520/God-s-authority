import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface BotData {
  staffRecords?: Record<string, unknown>;
  roleConfigurations?: Record<string, string[]>;
}

const dataFile = new URL('../../.data/bot-data.json', import.meta.url);
const dataPath = decodeURIComponent(dataFile.pathname);

/** Read the local JSON store; an absent file represents an empty store. */
export async function loadBotData(): Promise<BotData> {
  try {
    return JSON.parse(await readFile(dataPath, 'utf8')) as BotData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

/** Persist future staff and role configuration data without introducing a database. */
export async function saveBotData(data: BotData): Promise<void> {
  await mkdir(dirname(dataPath), { recursive: true });
  const temporaryPath = `${dataPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await rename(temporaryPath, dataPath);
}
