import { Collection, type Message, type Snowflake } from 'discord.js';

const BULK_DELETE_AGE = 14 * 24 * 60 * 60 * 1000;
type MessageCollection = Collection<Snowflake, Message>;

/** Delete up to count messages regardless of content, falling back to individual deletes when needed. */
export async function purgeMessages(
  count: number,
  fetchBatch: (limit: number, before?: Snowflake) => Promise<MessageCollection>,
  bulkDelete: (messages: MessageCollection, filterOld: boolean) => Promise<MessageCollection>,
  excludedMessageId?: Snowflake,
): Promise<number> {
  let deletedCount = 0;
  let before: Snowflake | undefined;
  while (deletedCount < count) {
    const batch = await fetchBatch(100, before);
    if (batch.size === 0) break;
    before = batch.lastKey();
    const eligible = batch.filter((message) => message.id !== excludedMessageId).first(count - deletedCount);
    if (eligible.length === 0) break;
    const cutoff = Date.now() - BULK_DELETE_AGE;
    const recent = new Collection<Snowflake, Message>();
    const old: Message[] = [];
    for (const message of eligible) {
      if (message.createdTimestamp > cutoff) recent.set(message.id, message);
      else old.push(message);
    }

    if (recent.size > 0) {
      try {
        deletedCount += (await bulkDelete(recent, false)).size;
      } catch (error) {
        console.warn('[purge] Bulk delete failed; trying individual deletion:', error);
        for (const message of recent.values()) {
          try { await message.delete(); deletedCount += 1; } catch (deleteError) {
            console.warn(`[purge] Could not delete message ${message.id}:`, deleteError);
          }
        }
      }
    }
    for (const message of old) {
      if (deletedCount >= count) break;
      try { await message.delete(); deletedCount += 1; } catch (error) {
        console.warn(`[purge] Could not delete old message ${message.id}:`, error);
      }
    }
    if (batch.size < 100) break;
  }
  return deletedCount;
}
