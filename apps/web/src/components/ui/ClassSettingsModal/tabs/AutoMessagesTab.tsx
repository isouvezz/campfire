'use client';

import { BotProfileCard } from './AutoMessagesTab/BotProfileCard';
import { WebhookBotsCard } from './AutoMessagesTab/WebhookBotsCard';
import { AutoMessageList } from './AutoMessagesTab/AutoMessageList';

export function AutoMessagesTab({ classId }: { classId: string }) {
  return (
    <div className="space-y-5">
      <BotProfileCard classId={classId} />
      <WebhookBotsCard classId={classId} />
      <AutoMessageList classId={classId} />
    </div>
  );
}
