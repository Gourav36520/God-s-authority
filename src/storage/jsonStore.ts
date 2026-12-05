import type { GuildRoleConfiguration, StoredWebhookCredential } from './jsonStore.js';
import type { GuildLoggingConfig, LogCategory } from '../logging/types.js';

export type AuthorityRoleName = 'whole' | 'manager' | 'admin' | 'mod' | 'staff';
export type AuthorityLevel = 'manager' | 'admin' | 'mod';

export interface StaffAppointment { appointedBy: string; appointedAt: string; roleId: string; }
export interface WarningRecord { issuedBy: string; issuedAt: string; reason: string; active: boolean; }
export interface GuildRoleConfigurationData {
  authorityRoles?: Partial<Record<AuthorityRoleName, string>>;
  authorityPermissions?: Partial<Record<AuthorityLevel, string[]>>;
  permissionRoles?: Record<string, string[]>;
  prefix?: string;
}
export interface BotData {
  staffRecords?: Record<string, unknown>;
  staffAppointments?: Record<string, Record<string, StaffAppointment[]>>;
  warnings?: Record<string, Record<string, WarningRecord[]>>;
  roleConfigurations?: Record<string, string[]>;
  guildConfigurations?: Record<string, GuildRoleConfigurationData>;
  /** Credentials are private runtime data stored only in ignored .data files. */
  webhooks?: Record<string, Record<string, StoredWebhookCredential>>;
  /** Dedicated per-category logging channel configuration. */
  logging?: Record<string, GuildLoggingConfig>;
  /** Dedicated logging webhooks; never used for slash or ordinary bot replies. */
  loggingWebhooks?: Record<string, Partial<Record<LogCategory, StoredWebhookCredential>>>;
}

const dataFile = new URL('../../.data/bot-data.json', import.meta.url);
const dataPath = fileURLToPath(dataFile);
let writeQueue: Promise<void> = Promise.resolve();

export async function loadBotData(): Promise<BotData> {
  try { return JSON.parse(await readFile(dataPath, 'utf8')) as BotData; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
}
export async function saveBotData(data: BotData): Promise<void> {
  await mkdir(dirname(dataPath), { recursive: true });
  const temporaryPath = `${dataPath}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8', { mode: 0o600 });
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, dataPath);
}
export function updateBotData(update: (data: BotData) => void): Promise<void> {
  const operation = writeQueue.then(async () => { const data = await loadBotData(); update(data); await saveBotData(data); });
  writeQueue = operation.catch(() => undefined);
  return operation;
}
