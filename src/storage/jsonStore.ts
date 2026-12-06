import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GuildLoggingConfig, LogCategory, StoredLoggingWebhook } from '../logging/types.js';

export type AuthorityRoleName = 'whole' | 'manager' | 'admin' | 'mod' | 'staff';
export type AuthorityLevel = 'manager' | 'admin' | 'mod';

export interface StaffAppointment {
  appointedBy: string;
  appointedAt: string;
  roleId: string;
}

export interface WarningRecord {
  issuedBy: string;
  issuedAt: string;
  reason: string;
  active: boolean;
}

export interface GuildRoleConfiguration {
  authorityRoles?: Partial<Record<AuthorityRoleName, string>>;
  /** Explicit command permissions granted to each authority level. */
  authorityPermissions?: Partial<Record<AuthorityLevel, string[]>>;
  /** Roles granted access only to the named command. */
  permissionRoles?: Record<string, string[]>;
  /** Guild-specific dot-prefix command prefix. */
  prefix?: string;
}

export interface BotData {
  staffRecords?: Record<string, unknown>;
  /** Historical staff appointments partitioned by guild ID and user ID. */
  staffAppointments?: Record<string, Record<string, StaffAppointment[]>>;
  warnings?: Record<string, Record<string, WarningRecord[]>>;
  /** Retained for compatibility with the original foundation. */
  roleConfigurations?: Record<string, string[]>;
  /** All role configuration is isolated by Discord guild ID. */
  guildConfigurations?: Record<string, GuildRoleConfiguration>;
  /** Private credentials for separate logging webhooks. */
  loggingWebhooks?: Record<string, Partial<Record<LogCategory, StoredLoggingWebhook>>>;
  /** Dedicated per-category logging channel configuration. */
  logging?: Record<string, GuildLoggingConfig>;
}

const dataFile = new URL('../../.data/bot-data.json', import.meta.url);
const dataPath = fileURLToPath(dataFile);
let writeQueue: Promise<void> = Promise.resolve();

/** Read the local JSON store; an absent file represents an empty store. */
export async function loadBotData(): Promise<BotData> {
  try {
    return JSON.parse(await readFile(dataPath, 'utf8')) as BotData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

/** Persist bot data atomically, keeping webhook credentials private to the bot account. */
export async function saveBotData(data: BotData): Promise<void> {
  await mkdir(dirname(dataPath), { recursive: true });
  const temporaryPath = `${dataPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, dataPath);
}

/** Serialize read-modify-write updates so concurrent command changes are not lost. */
export function updateBotData(update: (data: BotData) => void): Promise<void> {
  const operation = writeQueue.then(async () => {
    const data = await loadBotData();
    update(data);
    await saveBotData(data);
  });
  writeQueue = operation.catch(() => undefined);
  return operation;
}
